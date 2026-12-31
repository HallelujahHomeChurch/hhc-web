import {afterEach, expect, it, vi} from 'vitest';
import {transferPost} from './post';

afterEach(() => { vi.unstubAllGlobals(); });

it('restricts transfer requests to exact routes, without caching, redirects, cookies or retries', async () => {
  const fetcher = vi.fn(async () => new Response(null,{status:503}));
  vi.stubGlobal('fetch', fetcher);
  const post = transferPost(() => 'synthetic');
  const path = '/api/operations/me/secure-transfer/revoke';
  for (const invalid of [path.replace('revoke','ready'), path+'?q=1',path+'/../claim','https://example.org'+path]) {
    await expect(post(invalid,{})).rejects.toThrow();
  }
  await expect(post(path,{})).rejects.toMatchObject({status:503});
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(path,expect.objectContaining({
    method:'POST', cache:'no-store', mode:'same-origin', credentials:'omit', redirect:'error',
    headers: {'Content-Type':'application/json', Authorization:'Bearer synthetic'}
  }));
});

it('opts in only when preparing a new message', async () => {
  const fetcher = vi.fn(async () => Response.json({}));
  vi.stubGlobal('fetch', fetcher);
  const post = transferPost(() => 'synthetic');
  for (const action of ['prepare','send','status','revoke']) {
    await post('/api/operations/me/secure-transfer/'+action,{version:2});
    expect(fetcher).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({
      body: JSON.stringify(action === 'prepare' ? {version:2,reusable:true} : {version:2})
    }));
  }
});
