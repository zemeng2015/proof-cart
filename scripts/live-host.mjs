import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';

const assetTypes = {js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml'};

function reject(response, status) {
  response.writeHead(status, {'Cache-Control': 'no-store', Connection: 'close'});
  response.end();
}

/** The configured buyer uses the local browser on this machine. */
export async function startLiveHost({app, services, port = 4195}) {
  const server = createServer({headersTimeout: 10000, requestTimeout: 15000}, async (incoming, outgoing) => {
    const host = '127.0.0.1:' + server.address().port;
    const target = incoming.url;
    if (incoming.headers.host !== host || !target?.startsWith('/') || /^\/\/|[\\#\s]/.test(target)) {
      reject(outgoing, 400);
      return;
    }
    try {
      const url = new URL(target, 'http://' + host);
      if (url.origin !== 'http://' + host) {reject(outgoing, 400); return;}
      const method = incoming.method;
      const hasBody = incoming.headers['transfer-encoding'] !== undefined || Number(incoming.headers['content-length'] ?? 0) !== 0;
      if ((method === 'GET' || method === 'HEAD') && hasBody) {reject(outgoing, 400); return;}
      if (url.pathname.startsWith('/assets/') || url.pathname === '/favicon.svg') {
        if (method !== 'GET' && method !== 'HEAD') {reject(outgoing, 405); return;}
        const match = /^\/assets\/[\w.-]+\.(js|css|svg)$/.exec(url.pathname);
        if (!match && url.pathname !== '/favicon.svg') {reject(outgoing, 404); return;}
        let bytes;
        try {bytes = await readFile(new URL('../dist/client' + url.pathname, import.meta.url));}
        catch {reject(outgoing, 404); return;}
        outgoing.writeHead(200, {'Content-Type': assetTypes[match?.[1] ?? 'svg'], 'X-Content-Type-Options': 'nosniff'});
        outgoing.end(method === 'HEAD' ? undefined : bytes);
        return;
      }
      const controller = new globalThis.AbortController();
      outgoing.once('close', () => {if (!outgoing.writableFinished) controller.abort();});
      const headers = new globalThis.Headers();
      for (const key of ['accept','content-length','content-type','cookie','origin','sec-fetch-site']) {
        const value = incoming.headers[key];
        if (typeof value === 'string') headers.set(key, value);
      }
      const request = new globalThis.Request(url, {
        method, headers, signal: controller.signal,
        ...(hasBody ? {body: Readable.toWeb(incoming), duplex: 'half'} : {}),
      });
      const result = await app.fetchWithCommerce(request, services);
      const responseHeaders = Object.fromEntries(result.headers);
      const cookies = result.headers.getSetCookie();
      if (cookies.length) responseHeaders['set-cookie'] = cookies;
      if (!incoming.complete) responseHeaders.connection = 'close';
      outgoing.writeHead(result.status, responseHeaders);
      if (method === 'HEAD' || !result.body) outgoing.end();
      else await pipeline(Readable.fromWeb(result.body), outgoing);
    } catch {
      if (!outgoing.headersSent && !outgoing.destroyed) reject(outgoing, 500);
      else outgoing.destroy();
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return server;
}
