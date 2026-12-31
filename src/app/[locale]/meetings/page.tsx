import {notFound} from 'next/navigation';
import {setRequestLocale} from 'next-intl/server';
import {SiteFooterServer} from '@/components/layout/SiteFooterServer';
import {SiteHeaderServer} from '@/components/layout/SiteHeaderServer';
import {UpcomingMeetings} from '@/features/meetings/UpcomingMeetings';
import {isLocale} from '@/i18n/locales';
import {getMessages} from '@/i18n/messages';
import {onDemandLocaleParams} from '@/lib/on-demand-locale-params';

type Props = {params: Promise<{locale: string}>};
export const generateStaticParams = onDemandLocaleParams;

export async function generateMetadata({params}: Props) {
  const {locale} = await params;
  if (!isLocale(locale)) notFound();
  return {title: getMessages(locale).meetings.title};
}

export default async function MeetingsPage({params}: Props) {
  const {locale} = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const labels = getMessages(locale).meetings;
  const pathname = '/' + locale + '/meetings';
  return (
    <>
      <SiteHeaderServer locale={locale} pathname={pathname} />
      <main className="shell py-10">
        <h1 className="mb-4 text-3xl font-bold">{labels.title}</h1>
        <UpcomingMeetings locale={locale} labels={labels} />
        <a className="mt-6 inline-flex min-h-11 items-center text-primary underline" href={`/${locale}#locations-title`}>
          {getMessages(locale).home.locationsTitle} →
        </a>
      </main>
      <SiteFooterServer locale={locale} pathname={pathname} />
    </>
  );
}
