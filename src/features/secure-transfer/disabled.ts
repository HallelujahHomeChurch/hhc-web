// Draft compatibility only. Remove when the SDK is published.
// Named exports from @hallelujahhomechurch/operations-client/secure-transfer
export type TransferPost = (path:string, body:unknown, signal?:AbortSignal)=>Promise<unknown>
export type TransferState = 'pending'|'claimed'|'expired'|'revoked'|'unavailable'
export const memberTransfers: (post:TransferPost, signerJwk:string)=>{
  ready(signal?:AbortSignal):Promise<boolean>
  // onPrepared supplies id BEFORE send, so if send throws, check status only, no retry
  send(draft:{text:string;seconds:number;password?:string},onPrepared:(id:string,expiresAt:number)=>void,signal?:AbortSignal):Promise<TransferState>
  status(id:string,signal?:AbortSignal):Promise<TransferState>
  revoke(id:string,signal?:AbortSignal):Promise<TransferState>
} = () => { throw new Error('Secure transfer disabled') }
