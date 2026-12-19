import {notFound} from 'next/navigation';
import {setRequestLocale} from 'next-intl/server';
import {SiteHeaderServer} from '@/components/layout/SiteHeaderServer';
import {SiteFooterServer} from '@/components/layout/SiteFooterServer';
import {isLocale} from '@/i18n/locales';
import {MemberTransfer} from '@/features/secure-transfer/MemberTransfer';

export const dynamic = 'force-dynamic';

export default async function SecurePage({params}: {params: Promise<{locale:string}>}) {
  const {locale} = await params;
  if (!isLocale(locale) || !process.env.NEXT_PUBLIC_SECURE_TRANSFER_SIGNER_JWK?.trim()) notFound();
  setRequestLocale(locale);
  const pathname = `/${locale}/secure`;
  return <>
    <SiteHeaderServer locale={locale} pathname={pathname}/>
    <main className="shell py-8"><MemberTransfer locale={locale}/></main>
    <SiteFooterServer locale={locale} pathname={pathname}/>
  </>;
}
