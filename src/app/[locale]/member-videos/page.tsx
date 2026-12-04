import type {Metadata} from 'next';
import {setRequestLocale} from 'next-intl/server';
import {notFound,redirect} from 'next/navigation';
import {SiteFooterServer} from '@/components/layout/SiteFooterServer';
import {SiteHeaderServer} from '@/components/layout/SiteHeaderServer';
import {parseVideoQuery} from '@/features/member-videos/search';
import {MemberVideoZone} from '@/features/member-videos/MemberVideoZone';
import {isLocale} from '@/i18n/locales';
import {getMessages} from '@/i18n/messages';
import {getAlternates, getLocalizedPath} from '@/lib/seo';

type PageProps = {params: Promise<{locale: string}>; searchParams:Promise<{q?:string|string[];upcoming?:string}>};

export async function generateMetadata({params}: PageProps): Promise<Metadata> {
  const {locale} = await params;
  if (!isLocale(locale)) notFound();
  const messages = getMessages(locale).memberVideos;
  return {
    title: messages.heroTitle,
    description: messages.heroSubtitle,
    alternates: {canonical: getLocalizedPath(locale, '/member-videos'), languages: getAlternates('/member-videos')},
    robots: {index: false, follow: false}
  };
}

export default async function MemberVideosPage({params,searchParams}: PageProps) {
  const {locale} = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const allMessages = getMessages(locale);
  const messages = {...allMessages.memberVideos, channelName: allMessages.site.name, search: allMessages.site.search.video};
  const search=await searchParams;
  const {query,invalid}=parseVideoQuery(search.q);
  if(search.upcoming!==undefined)redirect(`/${locale}/member-videos${query&&!invalid?`?q=${encodeURIComponent(query)}`:""}`);
  const pathname = `/${locale}/member-videos`;
  return (
    <>
      <SiteHeaderServer locale={locale} pathname={pathname} searchQuery={query} />
      <MemberVideoZone view="list" query={query} invalidQuery={invalid} locale={locale} messages={messages} hero={<h1 className="sr-only">{messages.heroTitle}</h1>} />
      <SiteFooterServer locale={locale} pathname={pathname} />
    </>
  );
}
