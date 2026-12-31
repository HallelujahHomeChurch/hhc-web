import type {TransferPost} from '@hallelujahhomechurch/operations-client/secure-transfer';

export class SendNotStarted extends Error {}

export function transferPost(token: () => string | null | Promise<string | null>): TransferPost {
  return async (path, body, signal) => {
    if (!/^\/api\/operations\/me\/secure-transfer\/(?:prepare|send|status|revoke|sent)$/.test(path)) throw Error();
    let access;
    try {
      access = await token();
      if (!access) throw Error();
    } catch {
      if (path.endsWith('/send')) throw new SendNotStarted();
      throw Error();
    }
    signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(15000);
    const response = await fetch(path, {
      method: 'POST', mode: 'same-origin', cache: 'no-store', redirect: 'error',
      credentials: 'omit', referrerPolicy: 'strict-origin',
      headers: {'Content-Type':'application/json', Authorization:'Bearer '+access},
      // Only new drafts opt in. The signed ticket fixes the policy for send.
      body: JSON.stringify(path.endsWith('/prepare') ? {...body as object, reusable:true} : body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout
    });
    if (!response.ok) {
      const reason = response.status === 429 ? (await response.json().catch(() => null))?.error : undefined;
      throw Object.assign(new Error('Transfer failed'), {status:response.status, reason});
    }
    return response.status === 204 ? undefined : response.json();
  };
}
