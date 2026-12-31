import {render} from '@testing-library/react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import {AboutHero} from './about/AboutHero';
import {HomeHero} from './home/HomeHero';

describe.each([
  ['HomeHero', HomeHero],
  ['AboutHero', AboutHero]
] as const)('%s artwork', (_name, Hero) => {
  it('uses the published banner while preserving centered cover cropping', () => {
    const {container} = render(<Hero locale="zh-Hant" title="標題" subtitle="副標題" imageUrl="/assets/published-banner" />);
    expect(container.querySelector('img')?.getAttribute('src')).toContain('published-banner');
    expect(container.querySelector('img')).toHaveClass('object-cover', 'object-center');
  });

  it('loads the responsive decorative image eagerly without emitting a preload resource', () => {
    const {container} = render(<Hero locale="zh-Hant" title="標題" subtitle="副標題" />);
    const markup = renderToStaticMarkup(<Hero locale="zh-Hant" title="標題" subtitle="副標題" />);
    const section = container.querySelector('section');
    const image = container.querySelector('img');
    const picture = container.querySelector('picture');

    expect(section).toHaveClass('relative');
    expect(section?.style.backgroundImage).toBe('');
    expect(picture).toHaveClass('absolute', 'inset-0');
    expect(image?.style.position).toBe('absolute');
    expect(image?.closest('section')).toBe(section);
    expect(image).toHaveAttribute('alt', '');
    expect(markup).not.toContain('rel="preload"');
    expect(image).toHaveAttribute('loading', 'eager');
    expect(image).toHaveAttribute('sizes', '100vw');
    expect(image).toHaveAttribute('fetchpriority', 'high');
    expect(image?.getAttribute('src')).toContain('hero.jpg');
  });
});

describe('HomeHero mobile bounds', () => {
  it('allows a long Japanese title to wrap inside the mobile shell', () => {
    const {container} = render(<HomeHero locale="ja" title="ハレルヤ・ホームチャーチ" subtitle="愛の中で家庭を築く" />);
    const title = container.querySelector('h1');

    expect(title?.parentElement).toHaveClass('min-w-0');
    expect(title).toHaveClass('max-[620px]:whitespace-normal');
  });
});

describe('AboutHero section banners', () => {
  it('keeps the display font on both lines without forcing the subtitle onto one line', () => {
    const {container} = render(<AboutHero locale="zh-Hant" title="最新消息" subtitle="教會最新消息與活動資訊" />);
    expect(container.querySelector('h1')).toHaveClass('mock-font-class');
    expect(container.querySelector('p')).toHaveClass('mock-font-class');
    expect(container.querySelector('p')?.style.whiteSpace).toBe('');
    expect(container.querySelector('section')).toHaveAttribute('data-task-hero');
  });
});
