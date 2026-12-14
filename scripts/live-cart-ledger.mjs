import {createHash, randomBytes} from 'node:crypto';
import {closeSync, constants, lstatSync, mkdirSync, openSync, realpathSync} from 'node:fs';
import {isAbsolute, join, resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';

const TTL = 60_000;
const digestPattern = /^[0-9a-f]{64}$/;
const secret = () => randomBytes(32).toString('hex');
const hash = (domain, value) => createHash('sha256').update(domain + '\0' + value).digest('hex');
const result = (status, fields = {}) => Object.freeze({status, ...fields});
const validId = value => typeof value === 'string' && value.length >= 16 && value.length <= 512;
const validDigest = value => typeof value === 'string' && digestPattern.test(value);
const validVersion = value => Number.isSafeInteger(value) && value >= 0;
const actionAllowed = action => action === 'apply' || action === 'handoff';
const sameBinding = (row, input) => row.cart === hash('cart', input.cart) &&
  row.session === hash('session', input.session) && row.action === input.action &&
  row.version === input.version && row.digest === input.digest && row.op === input.operation;

function openPrivateDatabase(directory) {
  if (!isAbsolute(directory)) throw new Error('Absolute ledger directory required');
  mkdirSync(directory, {mode: 0o700, recursive: true});
  const absolute = resolve(directory);
  const real = realpathSync.native(directory);
  const comparable = path => process.platform === 'win32' ? path.toLowerCase() : path;
  if (comparable(absolute) !== comparable(real)) throw new Error('Ledger path traverses a link');
  const root = lstatSync(real);
  const privateMode = stat => process.platform === 'win32' || ((stat.mode & 0o077) === 0 && stat.uid === process.getuid());
  if (!root.isDirectory() || !privateMode(root)) throw new Error('Private ledger directory required');
  const filename = join(real, 'cart-ledger.sqlite');
  const fd = openSync(filename, constants.O_RDWR | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0), 0o600);
  closeSync(fd);
  const file = lstatSync(filename);
  if (!file.isFile() || file.nlink !== 1 || !privateMode(file)) throw new Error('Private ledger file required');
  return new DatabaseSync(filename, {enableForeignKeyConstraints: true, allowExtension: false});
}

/** Local, single-host SQLite authority. The caller handles HTTP, credentials and provider I/O. */
export function openLiveCartLedger({directory, now = Date.now}) {
  const db = openPrivateDatabase(directory);
  try {
    db.exec(`
      PRAGMA busy_timeout=5000;
      PRAGMA journal_mode=DELETE;
      PRAGMA synchronous=FULL;
      PRAGMA trusted_schema=OFF;
      CREATE TABLE IF NOT EXISTS clock (id INTEGER PRIMARY KEY CHECK(id=1), seen INTEGER NOT NULL);
      INSERT OR IGNORE INTO clock VALUES(1,0);
      CREATE TABLE IF NOT EXISTS carts (
        cart TEXT PRIMARY KEY, session TEXT NOT NULL UNIQUE, version INTEGER NOT NULL,
        applied INTEGER NOT NULL DEFAULT 0, active TEXT, provider_id TEXT, digest TEXT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS cart_provider_identity ON carts(provider_id) WHERE provider_id IS NOT NULL;
      CREATE TABLE IF NOT EXISTS approvals (
        token TEXT PRIMARY KEY, cart TEXT NOT NULL REFERENCES carts(cart),
        session TEXT NOT NULL, version INTEGER NOT NULL, action TEXT NOT NULL,
        op TEXT NOT NULL, digest TEXT NOT NULL, expiry INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS approval_expiry ON approvals(expiry);
      CREATE TABLE IF NOT EXISTS operations (
        op TEXT PRIMARY KEY, receipt TEXT NOT NULL UNIQUE, cart TEXT NOT NULL REFERENCES carts(cart),
        version INTEGER NOT NULL, action TEXT NOT NULL, digest TEXT NOT NULL,
        expiry INTEGER NOT NULL, state TEXT NOT NULL, result_digest TEXT
      );
    `);
  } catch (error) {
    db.close();
    throw error;
  }

  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  function transact(callback) {
    try {
      db.exec('BEGIN IMMEDIATE');
      try {
        const time = now();
        const {seen} = get('SELECT seen FROM clock WHERE id=1');
        if (!validVersion(time) || time < seen) throw new Error('Clock unavailable');
        run('UPDATE clock SET seen=? WHERE id=1', time);
        const response = callback(time);
        db.exec('COMMIT');
        return response;
      } catch {
        db.exec('ROLLBACK');
      }
    } catch { /* No quoted SQL inputs, database paths or raw provider errors in results. */ }
    return result('unavailable');
  }
  function cartFor(input) {
    return get('SELECT * FROM carts WHERE cart=? AND session=?', hash('cart',input.cart), hash('session',input.session));
  }
  function bind(input) {
    if (!validId(input?.cart) || !validId(input.session)) return result('invalid');
    return transact(() => {
      run('INSERT OR IGNORE INTO carts(cart,session,version) VALUES(?,?,0)', hash('cart',input.cart),hash('session',input.session));
      const row = cartFor(input);
      return row ? result('ready',{version:row.version,applied:Boolean(row.applied)}) : result('invalid');
    });
  }
  const bindingsValid = input => validId(input?.cart) && validId(input.session) && validVersion(input.version) &&
    actionAllowed(input.action) && validDigest(input.operation) && validDigest(input.digest);

  function issue(input) {
    if (!bindingsValid(input) || !validVersion(input.expiresAt)) return result('invalid');
    return transact(time => {
      const row = cartFor(input);
      if (!row) return result('invalid');
      if (row.active) return result('busy');
      if (row.version !== input.version) return result('stale');
      if (input.action === 'handoff' && !row.applied) return result('invalid');
      if (input.expiresAt <= time || input.expiresAt - time > TTL) return result('expired');
      if (get('SELECT op FROM operations WHERE op=?',input.operation)) return result('invalid');
      run('DELETE FROM approvals WHERE expiry<=?',time);
      if (get('SELECT count(*) AS count FROM approvals WHERE cart=?',row.cart).count >= 64) return result('busy');
      const token = secret();
      run('INSERT INTO approvals VALUES(?,?,?,?,?,?,?,?)',hash('token',token),row.cart,row.session,input.version,
        input.action,input.operation,input.digest,input.expiresAt);
      return result('issued',{token});
    });
  }

  function reserve(input) {
    if (!bindingsValid(input) || !validDigest(input.token) || !validDigest(input.currentDigest)) return result('invalid');
    return transact(time => {
      const permit = get('SELECT * FROM approvals WHERE token=?',hash('token',input.token));
      if (!permit || !sameBinding(permit,input)) return result('invalid');
      if (permit.expiry <= time) return result('expired');
      const existing = get('SELECT * FROM operations WHERE op=?',permit.op);
      if (existing) {
        if (existing.cart !== permit.cart || existing.version !== permit.version ||
            existing.digest !== permit.digest || existing.action !== permit.action) return result('invalid');
        if (existing.state === 'reserved') return result('pending');
        if (existing.state === 'uncertain') return result('uncertain');
        return result('recorded',{outcome:existing.state, resultDigest:existing.result_digest});
      }
      const row = cartFor(input);
      if (row.active || row.version !== permit.version) return result('stale');
      if (permit.digest !== input.currentDigest) {
        run('UPDATE carts SET version=version+1 WHERE cart=?',row.cart);
        return result('stale');
      }
      const receipt = secret();
      run('INSERT INTO operations VALUES(?,?,?,?,?,?,?,?,NULL)',permit.op,hash('receipt',receipt),row.cart,
        permit.version,permit.action,permit.digest,permit.expiry,'reserved');
      run('UPDATE carts SET version=version+1, active=? WHERE cart=?',permit.op,row.cart);
      return result('reserved',{receipt,version:row.version+1});
    });
  }

  function settle(input) {
    if (!validDigest(input?.receipt) || !['applied','handoff','uncertain','failed'].includes(input.outcome)) return result('invalid');
    if (input.providerCartId !== undefined && (typeof input.providerCartId !== 'string' ||
        input.providerCartId.length > 2048 || !/^gid:\/\/shopify\/Cart\/(?:[A-Za-z0-9._~-]|%[0-9A-Fa-f]{2})+\?key=(?:[A-Za-z0-9._~=-]|%[0-9A-Fa-f]{2})+$/.test(input.providerCartId))) return result('invalid');
    return transact(time => {
      const op = get('SELECT * FROM operations WHERE receipt=?',hash('receipt',input.receipt));
      if (!op || op.state !== 'reserved') return result('invalid');
      const row = get('SELECT * FROM carts WHERE cart=?',op.cart);
      if (row.active !== op.op) return result('invalid');
      let state = input.outcome;
      if (state === 'applied' || state === 'handoff') {
        if (!validDigest(input.resultDigest) || (state === 'applied') !== (op.action === 'apply')) return result('invalid');
        if (state === 'handoff' && (time >= op.expiry || input.resultDigest !== op.digest)) state = 'stale';
      }
      if (input.providerCartId !== undefined && (state !== 'applied' ||
          (row.provider_id !== null && row.provider_id !== input.providerCartId))) return result('invalid');
      if (state === 'applied' && row.provider_id === null) {
        // A dispatched create with missing or conflicting identity cannot be recorded
        // as success. Fence this cart, even if the provider confirmed a mutation.
        const identity = input.providerCartId;
        if (identity === undefined || get('SELECT cart FROM carts WHERE provider_id=?',identity)) state = 'uncertain';
      }
      const known = state === 'applied' || state === 'handoff';
      run('UPDATE operations SET state=?,result_digest=? WHERE op=?',state,known ? input.resultDigest : null,op.op);
      if (state !== 'uncertain') {
        run('UPDATE carts SET active=NULL, applied=?, provider_id=coalesce(?,provider_id), digest=? WHERE cart=?',
          state === 'applied' ? 1 : row.applied,input.providerCartId ?? null,known ? input.resultDigest : row.digest,row.cart);
      }
      return result(state);
    });
  }

  // Read a durable operation after a restart. Expired reservations stay fenced.
  // Trade availability for safety when a provider may have accepted the write.
  function inspect(input) {
    if (!validId(input?.cart) || !validId(input.session) || !validDigest(input.operation)) return result('invalid');
    return transact(time => {
      const row = cartFor(input);
      if (!row) return result('invalid');
      const op = get('SELECT * FROM operations WHERE op=? AND cart=?',input.operation,row.cart);
      if (!op) return result('unknown');
      if (op.state === 'reserved') {
        if (time < op.expiry) return result('pending');
        run("UPDATE operations SET state='uncertain' WHERE op=?",op.op);
        return result('uncertain');
      }
      return result(op.state,{resultDigest:op.result_digest});
    });
  }

  function providerIdentity(input) {
    if (!validId(input?.cart) || !validId(input.session)) return result('invalid');
    return transact(() => {
      const row = cartFor(input);
      return row ? result('bound',{providerCartId:row.provider_id}) : result('invalid');
    });
  }

  return Object.freeze({bind,issue,reserve,settle,inspect,providerIdentity,close:()=>db.close()});
}
