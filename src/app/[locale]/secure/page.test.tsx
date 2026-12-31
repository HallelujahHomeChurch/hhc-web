import {afterEach, expect, it, vi} from 'vitest';
import SecurePage from './page';

vi.mock('next-intl/server', () => ({setRequestLocale:vi.fn()}));
vi.mock('@/components/layout/SiteHeaderServer', () => ({SiteHeaderServer:vi.fn()}));
vi.mock('@/components/layout/SiteFooterServer', () => ({SiteFooterServer:vi.fn()}));
vi.mock('@/features/secure-transfer/MemberTransfer', () => ({MemberTransfer:vi.fn()}));
afterEach(() => vi.unstubAllEnvs());

it('keeps the secure transfer route unavailable when the signer is not configured', async () => {
  vi.stubEnv('NEXT_PUBLIC_SECURE_TRANSFER_SIGNER_JWK','  ');
  await expect(SecurePage({params:Promise.resolve({locale:'en'})})).rejects.toMatchObject({digest:'NEXT_HTTP_ERROR_FALLBACK;404'});
});
