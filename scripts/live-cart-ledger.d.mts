export type LedgerOwner = {session:string;cart:string};
export type LedgerBinding = LedgerOwner & {version:number;action:'apply'|'handoff';operation:string;digest:string;expiresAt:number};
type Result = {status:string};
export interface LiveCartLedger {
  bind(input:LedgerOwner): Result & {version?:number;applied?:boolean};
  issue(input:LedgerBinding): Result & {token?:string};
  reserve(input:LedgerBinding & {token:string;currentDigest:string}): Result & {receipt?:string;version?:number};
  settle(input:{receipt:string;outcome:'applied'|'failed'|'uncertain'|'handoff';resultDigest?:string;providerCartId?:string}): Result;
  inspect(input:LedgerOwner & {operation:string}): Result;
  providerIdentity(input:LedgerOwner): Result & {providerCartId?:string|null};
  close():void;
}
export function openLiveCartLedger(options:{directory:string;now?:()=>number}):LiveCartLedger;
