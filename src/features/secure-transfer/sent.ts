import type {TransferPost} from '@hallelujahhomechurch/operations-client/secure-transfer';

export type SentRow = {id:string;sentAt:number;expiresAt:number;firstOpenedAt?:number;reusable?:boolean};
export type ReadSent = (signal:AbortSignal)=>Promise<SentRow[]>;

export function readSent(post:TransferPost):ReadSent {
  return async signal => {
    const response = await post('/api/operations/me/secure-transfer/sent',{version:2},signal);
    if (!response || typeof response !== 'object' || !('rows' in response) || !Array.isArray(response.rows)
      || response.rows.length > 10) throw Error('Invalid sent messages');
    return response.rows.map(row => {
      if (typeof row?.id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(row.id)
        || !Number.isSafeInteger(row.sentAt) || !Number.isSafeInteger(row.expiresAt)
        || (row.firstOpenedAt !== undefined && !Number.isSafeInteger(row.firstOpenedAt))) throw Error('Invalid sent message');
      return {id:row.id,sentAt:row.sentAt,expiresAt:row.expiresAt,firstOpenedAt:row.firstOpenedAt,reusable:row.reusable===true};
    });
  };
}
