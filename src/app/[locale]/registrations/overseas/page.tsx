import {SiteHeaderServer} from '@/components/layout/SiteHeaderServer';
import {SiteFooterServer} from '@/components/layout/SiteFooterServer';
import {onDemandLocaleParams} from '@/lib/on-demand-locale-params';
import {setRequestLocale} from 'next-intl/server';
import {notFound} from 'next/navigation';
import {isLocale} from '@/i18n/locales';
import {getMessages} from '@/i18n/messages';
import {OverseasPortal} from '@/features/registrations/OverseasPortal';

export const generateStaticParams = onDemandLocaleParams;
export const metadata = {robots: {index:false,follow:false}, referrer: 'no-referrer' as const};

export default async function Registrations({params}: {params: Promise<{locale: string}>}) {
  const {locale} = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const pathname = '/' + locale + '/registrations/overseas';
  return <>
    <SiteHeaderServer locale={locale} pathname={pathname} />
    <OverseasPortal locale={locale} labels={getMessages(locale).registrations}/>
    <SiteFooterServer locale={locale} pathname={pathname} />
  </>;
}
