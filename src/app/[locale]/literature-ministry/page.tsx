import type {Metadata} from 'next';
import {Suspense} from 'react';
import {setRequestLocale} from 'next-intl/server';
import {notFound} from 'next/navigation';
import {AboutHero} from '@/components/about/AboutHero';
import {SiteFooterServer} from '@/components/layout/SiteFooterServer';
import {SiteHeaderServer} from '@/components/layout/SiteHeaderServer';
import {BulletinAccessGate} from '@/components/layout/AccountControl';
import {WeeklyLandingSkeleton} from '@/components/literature-ministry/WeeklyLoading';
import {WeeklyArchive} from '@/components/literature-ministry/WeeklyArchive';
import {getSiteLayout} from '@/features/site-layout/api';
import {isLocale, type Locale} from '@/i18n/locales';
import {getMessages} from '@/i18n/messages';
import {getAlternates, getLocalizedPath, getOpenGraphLocale} from '@/lib/seo';
import {siteConfig} from '@/lib/site';
import {onDemandLocaleParams} from '@/lib/on-demand-locale-params';

type LiteratureMinistryPageProps = {
  params: Promise<{locale: string}>;
};

export const generateStaticParams = onDemandLocaleParams;

async function getLocale(params: Promise<{locale: string}>): Promise<Locale> {
  const {locale} = await params;
  if (!isLocale(locale)) {
    notFound();
  }
  return locale;
}

export async function generateMetadata({params}: LiteratureMinistryPageProps): Promise<Metadata> {
  const locale = await getLocale(params);
  setRequestLocale(locale);
  const messages = getMessages(locale);
  const layout = await getSiteLayout(locale);

  return {
    title: `${messages.literatureMinistry.heroTitle} | ${layout.seoTitleSuffix}`,
    description: messages.literatureMinistry.heroSubtitle,
    alternates: {
      canonical: getLocalizedPath(locale, '/literature-ministry'),
      languages: getAlternates('/literature-ministry')
    },
    openGraph: {
      title: `${messages.literatureMinistry.heroTitle} | ${layout.seoTitleSuffix}`,
      description: messages.literatureMinistry.heroSubtitle,
      locale: getOpenGraphLocale(locale),
      url: `${siteConfig.url}${getLocalizedPath(locale, '/literature-ministry')}`,
      siteName: layout.siteName,
      images: [siteConfig.defaultOgImage]
    },
    robots: {index: false, follow: false},
    twitter: {
      card: 'summary_large_image',
      title: `${messages.literatureMinistry.heroTitle} | ${layout.seoTitleSuffix}`,
      description: messages.literatureMinistry.heroSubtitle,
      images: [siteConfig.defaultOgImage]
    }
  };
}

export default async function LiteratureMinistryPage({params}: LiteratureMinistryPageProps) {
  const locale = await getLocale(params);
  setRequestLocale(locale);
  const messages = getMessages(locale);
  const layout = await getSiteLayout(locale);

  return (
    <>
      <SiteHeaderServer locale={locale} pathname={`/${locale}/literature-ministry`} />
      <main data-weekly-landing>
        <AboutHero compact imageUrl={layout.bannerImageUrl} locale={locale} title={messages.literatureMinistry.heroTitle} subtitle={messages.literatureMinistry.heroSubtitle} />
        <div className="bg-[image:var(--hhc-page-gradient)] pt-2.5 pb-14 sm:pt-4 md:pt-6">
          <BulletinAccessGate embedded messages={messages.weeklyReader} loadingFallback={<WeeklyLandingSkeleton label={messages.literatureMinistry.loading}/>}><Suspense fallback={<WeeklyLandingSkeleton label={messages.literatureMinistry.loading}/>}>
            <WeeklyArchive locale={locale} messages={messages.literatureMinistry} />
          </Suspense></BulletinAccessGate>
        </div>
      </main>
      <SiteFooterServer locale={locale} pathname={`/${locale}/literature-ministry`} />
    </>
  );
}
