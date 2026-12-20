import {newsPageNumber} from '@/features/news/pagination';
import type {Metadata} from 'next';
import {setRequestLocale} from 'next-intl/server';
import {notFound} from 'next/navigation';
import {NewsSection} from '@/components/home/NewsSection';
import {AboutHero} from '@/components/about/AboutHero';
import {SiteFooterServer} from '@/components/layout/SiteFooterServer';
import {SiteHeaderServer} from '@/components/layout/SiteHeaderServer';
import {PageNavigation} from '@/components/ui/PageNavigation';
import {getNewsPage} from '@/features/news/api';
import {getSiteLayout} from '@/features/site-layout/api';
import {isLocale, type Locale} from '@/i18n/locales';
import {getMessages} from '@/i18n/messages';
import {getAlternates, getLocalizedPath, getOpenGraphLocale} from '@/lib/seo';
import {siteConfig} from '@/lib/site';
import {captureHandledError} from '@/lib/observability';

type NewsPageProps = {params: Promise<{locale: string}>; searchParams: Promise<{page?: string | string[]}>};

async function resolveLocale(params: NewsPageProps['params']): Promise<Locale> {
  const {locale} = await params;
  if (!isLocale(locale)) notFound();
  return locale;
}

export async function generateMetadata({params, searchParams}: NewsPageProps): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const messages = getMessages(locale);
  const layout = await getSiteLayout(locale);
  const page = newsPageNumber((await searchParams).page);
  const path = page === 1 ? '/news' : `/news?page=${page}`;
  return {
    title: `${messages.news.title} | ${layout.seoTitleSuffix}`,
    description: messages.news.description,
    alternates: {canonical: getLocalizedPath(locale, path), languages: getAlternates(path)},
    openGraph: {
      title: `${messages.news.title} | ${layout.seoTitleSuffix}`,
      description: messages.news.description,
      locale: getOpenGraphLocale(locale),
      url: `${siteConfig.url}${getLocalizedPath(locale, path)}`,
      siteName: layout.siteName,
      images: [siteConfig.defaultOgImage]
    },
    twitter: {
      card: 'summary_large_image',
      title: `${messages.news.title} | ${layout.seoTitleSuffix}`,
      description: messages.news.description,
      images: [siteConfig.defaultOgImage]
    }
  };
}

export default async function NewsPage({params, searchParams}: NewsPageProps) {
  const locale = await resolveLocale(params);
  setRequestLocale(locale);
  const messages = getMessages(locale);
  const page = newsPageNumber((await searchParams).page);
  const [result, layout] = await Promise.all([getNewsPage(locale, page, 12).then((value) => ({...value, failed: false})).catch((error) => {
    captureHandledError(error, {operation: 'news.list', tags: {locale, page}});
    return {items: [], meta: {page, pageSize: 12, total: 0}, failed: true};
  }), getSiteLayout(locale)]);
  const totalPages = Math.max(1, Math.ceil(result.meta.total / result.meta.pageSize));
  const pathname = `/${locale}/news`;

  return (
    <>
      <SiteHeaderServer locale={locale} pathname={pathname} />
      <main className="min-h-[calc(100vh-76px)] bg-[image:var(--hhc-page-gradient)]">
        <AboutHero compact imageUrl={layout.bannerImageUrl} locale={locale} title={messages.news.title} subtitle={messages.news.heroSubtitle} />
        <section className="shell py-10 max-[620px]:py-6" aria-label={messages.news.allNews}>
          <NewsSection
            listPage={page}
            title={messages.news.allNews}
            items={result.items}
            errorMessage={result.failed ? messages.news.loadError : result.items.length === 0 ? messages.news.empty : undefined}
          />
          {page > totalPages && !result.failed && <a className="inline-flex min-h-11 items-center text-primary underline" href={pathname}>{messages.news.back}</a>}
          <PageNavigation basePath={pathname} page={page} totalPages={totalPages} labels={messages.site.pagination} />
        </section>
      </main>
      <SiteFooterServer locale={locale} pathname={pathname} />
    </>
  );
}
