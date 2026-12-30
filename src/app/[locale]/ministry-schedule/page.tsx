import {notFound} from 'next/navigation';
import {setRequestLocale} from 'next-intl/server';
import {SiteHeaderServer} from '@/components/layout/SiteHeaderServer';
import {SiteFooterServer} from '@/components/layout/SiteFooterServer';
import {MinistrySchedule} from '@/features/ministry-schedule/MinistrySchedule';
import {taipeiTime} from '@/features/ministry-schedule/mock';

export const metadata = {title: '服事表', robots: {index: false, follow: false}};

export default async function MinistryPage({params}: {params: Promise<{locale: string}>}) {
  const {locale} = await params;
  if (process.env.NODE_ENV !== 'development' || locale !== 'zh-Hant') notFound();
  setRequestLocale(locale);
  const pathname = '/zh-Hant/ministry-schedule';
  return (
    <>
      <SiteHeaderServer locale={locale} pathname={pathname} />
      <MinistrySchedule initialTime={taipeiTime()} />
      <SiteFooterServer locale={locale} pathname={pathname} />
    </>
  );
}
