import {render, screen} from '@testing-library/react';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {describe, expect, it, vi} from 'vitest';
import {AboutHero} from './about/AboutHero';
import {HomeHero} from './home/HomeHero';
import {getMessages} from '@/i18n/messages';

vi.mock('@/app/fonts', () => ({
  bannerFontByLocale: {
    'zh-Hant': {className: 'font-chenyuluoyan-banner'},
    'zh-Hans': {className: 'font-ma-shan-zheng'},
    en: {className: 'font-chenyuluoyan-banner'},
    ja: {className: 'font-klee-one-banner'},
    ko: {className: 'font-hhc-pen-hangul-banner'}
  }
}));

describe.each([
  ['zh-Hant','src/assets/fonts/chenyuluoyan/ChenYuluoyan-HHC-Banners.woff2','font-chenyuluoyan-banner'],
  ['en','src/assets/fonts/chenyuluoyan/ChenYuluoyan-HHC-Banners.woff2','font-chenyuluoyan-banner'],
  ['zh-Hans','src/assets/fonts/ma-shan-zheng/MaShanZheng-HHC-Banners.woff2','font-ma-shan-zheng'],
  ['ja','src/assets/fonts/klee-one/KleeOne-HHC-Banners.woff2','font-klee-one-banner'],
  ['ko','src/assets/fonts/hhc-pen-hangul/HHC-Pen-Hangul-Banners.woff2','font-hhc-pen-hangul-banner']
] as const)('%s page banners', (locale,fontPath,className)=>{
  it('includes every section and member-video banner character in its locale subset',()=>{
    const messages=getMessages(locale).memberVideos;
    const {organizations, about, literatureMinistry, news}=getMessages(locale);
    const characters=[messages, organizations, about, literatureMinistry]
      .map(section => section.heroTitle + section.heroSubtitle).join('') + news.title + news.heroSubtitle;
    const missing=JSON.parse(execFileSync('python3',['-c',
      'import json,sys; from fontTools.ttLib import TTFont; cmap=TTFont(sys.argv[1]).getBestCmap(); print(json.dumps(sorted({c for c in sys.argv[2] if not c.isspace() and ord(c) not in cmap})))',
      fontPath,characters],{encoding:'utf8'})) as string[];
    expect(missing).toEqual([]);
  });
  it('uses the existing hero font for the actual title and subtitle',()=>{
    const messages=getMessages(locale).memberVideos;
    render(<AboutHero locale={locale} title={messages.heroTitle} subtitle={messages.heroSubtitle}/>);
    expect(screen.getByRole('heading',{name:messages.heroTitle})).toHaveClass(className);
    expect(screen.getByText(messages.heroSubtitle)).toHaveClass(className);
  });
});

describe.each([
  ['HomeHero', HomeHero],
  ['AboutHero', AboutHero]
] as const)('%s display font', (_name, Hero) => {
  it.each([
    ['zh-Hant', 'font-chenyuluoyan-banner'],
    ['zh-Hans', 'font-ma-shan-zheng'],
    ['en', 'font-chenyuluoyan-banner'],
    ['ja', 'font-klee-one-banner'],
    ['ko', 'font-hhc-pen-hangul-banner']
  ] as const)('uses the reviewed banner font for %s', (locale, expectedClass) => {
    render(<Hero locale={locale} title="Title" subtitle="Subtitle" />);

    expect(screen.getByRole('heading', {name: 'Title'})).toHaveClass(expectedClass);
    expect(screen.getByText('Subtitle')).toHaveClass(expectedClass);
  });
});

describe('AboutHero responsive sizing', () => {
  const css = readFileSync('src/components/about/AboutHero.module.css', 'utf8');
  it.each([
    [180, '3rem', '1.5rem'],
    [260, '4rem', '1.75rem'],
    [320, '5rem', '2rem']
  ] as const)('allows the %ipx section banner to grow with text', (height, title, subtitle) => {
    const rules = css.split('@media').find(block => block.includes(`min-height: ${height}px`));
    expect(rules).toContain(`font-size: ${title};`);
    expect(rules).toContain(`font-size: ${subtitle};`);
    expect(rules).not.toMatch(/white-space:\s*nowrap|(?:^|\s)height:/);
  });
});

describe('HomeHero sizing', () => {
  it.each([
    ['ja', 'text-[clamp(44px,5.8vw,76px)]', 'tracking-[0.03em]', 'max-[620px]:text-[clamp(34px,10vw,46px)]', 'text-[clamp(24px,3.5vw,36px)]', 'max-[620px]:text-[clamp(21px,7vw,29px)]'],
    ['ko', 'text-[clamp(46px,6vw,80px)]', 'tracking-[0.01em]', 'max-[620px]:text-[clamp(34px,10vw,46px)]', 'text-[clamp(24px,3.5vw,36px)]', 'max-[620px]:text-[clamp(21px,7vw,29px)]']
  ] as const)('uses locale-tuned banner sizing for %s', (locale, desktopSize, tracking, mobileSize, subtitleSize, subtitleMobileSize) => {
    render(<HomeHero locale={locale} title="Title" subtitle="Subtitle" />);

    expect(screen.getByRole('heading', {name: 'Title'})).toHaveClass(desktopSize, tracking, mobileSize);
    expect(screen.getByText('Subtitle')).toHaveClass(subtitleSize, subtitleMobileSize, tracking);
  });

  it('uses the larger Traditional Chinese and English banner scale', () => {
    render(<HomeHero locale="en" title="Title" subtitle="Subtitle" />);

    expect(screen.getByRole('heading', {name: 'Title'})).toHaveClass('text-[clamp(58px,8.5vw,104px)]');
    expect(screen.getByText('Subtitle')).toHaveClass('text-[clamp(26px,3.5vw,40px)]', 'max-[620px]:text-[clamp(22px,7vw,30px)]');
  });
});

describe.each([
  [
    'Klee One',
    'src/assets/fonts/klee-one/SOURCE.md',
    'src/assets/fonts/klee-one/OFL.txt',
    'bf4063f030cc2ae6adf0a11424a1888e5c0eb4438f1f6d02f52294af868e9b3a',
    'src/assets/fonts/klee-one/KleeOne-HHC-Banners.woff2',
    '38eaae873b9769f4e478c967c3fb30dde39ad6ca79fd2c64c5c541dde1b6e9fb'
  ],
  [
    'HHC Pen Hangul',
    'src/assets/fonts/hhc-pen-hangul/SOURCE.md',
    'src/assets/fonts/hhc-pen-hangul/OFL.txt',
    '6f0d1ab29c7894010dc88831fb7a0a51edb79136e450344183de5b1a8b52bd43',
    'src/assets/fonts/hhc-pen-hangul/HHC-Pen-Hangul-Banners.woff2',
    '4d4530723ac01fce10db657eedc5077a5b8d8d04538ecdf569d80199eba3a506'
  ]
] as const)('%s source', (_name, sourcePath, licensePath, sourceHash, derivedPath, derivedHash) => {
  it('records the pinned official revision, source hash, copyright, and OFL', () => {
    const source = readFileSync(sourcePath, 'utf8');
    const license = readFileSync(licensePath, 'utf8');

    expect(source).toContain('google/fonts');
    expect(source).toContain('038b637da7b3fd956a4ed93ffc607c3d5e4ce172');
    expect(source).toContain(sourceHash);
    expect(source).toContain(derivedHash);
    expect(createHash('sha256').update(readFileSync(derivedPath)).digest('hex')).toBe(derivedHash);
    expect(license).toMatch(/^Copyright /);
    expect(license).toContain('SIL OPEN FONT LICENSE Version 1.1');
  });
});
