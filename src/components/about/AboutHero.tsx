import Image from 'next/image';
import styles from './AboutHero.module.css';
import {bannerFontByLocale} from '@/app/fonts';
import type {Locale} from '@/i18n/locales';

type AboutHeroProps = {
  locale: Locale;
  title: string;
  subtitle: string;
  imageUrl?: string;
};

export function AboutHero({locale, title, subtitle, imageUrl = '/assets/banners/hero.jpg'}: AboutHeroProps) {
  const displayFont = bannerFontByLocale[locale].className;

  return (
    <section
      className="relative overflow-hidden bg-paper"
      data-task-hero
      aria-labelledby="page-title"
    >
      <picture className="absolute inset-0">
        <Image
          src={imageUrl}
          alt=""
          fill
          loading="eager"
          fetchPriority="high"
          sizes="100vw"
          className="object-cover object-center"
        />
      </picture>
      <div className="absolute inset-0 z-[1]" aria-hidden="true" style={{backgroundImage: 'var(--hhc-hero-overlay)'}} />
      <div className={`shell relative z-[2] flex items-center ${styles.hero}`}>
        <div className="w-full min-w-0 max-w-[680px]">
          <h1 id="page-title" className={`${displayFont} font-normal text-[var(--hhc-brand-strong)]`}>{title}</h1>
          <p className={`${displayFont} font-normal text-[var(--hhc-brand-copy)]`}>{subtitle}</p>
        </div>
      </div>
    </section>
  );
}
