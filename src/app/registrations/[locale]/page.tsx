import type {Metadata} from 'next';
import {notFound} from 'next/navigation';
import {isLocale} from '@/i18n/locales';
import {getMessages} from '@/i18n/messages';
import {RegistrationPages} from '@/features/registrations/RegistrationPages';

// Outside [locale] so direct links never mount session, analytics or reader providers.
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {robots: {index: false, follow: false, noarchive: true}, referrer: 'no-referrer'};

export default async function Events({params}: {params: Promise<{locale: string}>}) {
  const {locale} = await params;
  if (process.env.NODE_ENV !== 'development' || process.env.NEXT_PUBLIC_REGISTRATION_PILOT !== '1' || !isLocale(locale)) notFound();
  return <main className="min-h-screen bg-[image:var(--hhc-page-gradient)] py-10">
    <RegistrationPages locale={locale} labels={getMessages(locale).registrations} />
  </main>;
}
