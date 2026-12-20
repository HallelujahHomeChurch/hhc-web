import {render, screen} from '@testing-library/react';
import {describe, expect, it} from 'vitest';
import {NewsSection} from './NewsSection';

const items = Array.from({length: 4}, (_, index) => ({
  id: `news-${index + 1}`,
  title: index === 0 ? '十年養成計畫｜滿心怡姊妹分享會' : `消息 ${index + 1}`,
  summary: '活動摘要',
  date: '2026 / 07 / 13',
  imageAlt: '活動封面',
  imageSrc: index === 0 ? 'https://www.alive.org.tw/assets/public/news-cover' : undefined,
  requestedLocale: 'zh-Hant' as const,
  resolvedLocale: 'zh-Hant' as const,
  availableLocales: ['zh-Hant' as const],
  href: `/zh-Hant/news/news-${index + 1}`
}));

describe('NewsSection', () => {
  it('distributes the same three stories across the available space when weekly is absent', () => {
    const {container} = render(<NewsSection items={items.slice(0, 3)} title="News" fillSpace />);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(container.firstElementChild).toHaveClass('flex', 'flex-col');
    expect(screen.getByRole('list')).toHaveClass('flex-1');
  });
  it('renders news item links', () => {
    const {container} = render(<NewsSection items={items} moreHref="/zh-Hant/news" moreLabel="查看更多" title="最新消息" />);

    expect(screen.getByRole('heading', {name: '最新消息'})).toBeInTheDocument();
    expect(screen.getByRole('link', {name: '查看更多'})).toHaveAttribute('href', '/zh-Hant/news');
    expect(screen.getAllByRole('link').length).toBeGreaterThan(1);
    expect(screen.getByText('十年養成計畫｜滿心怡姊妹分享會')).toBeInTheDocument();
    expect(screen.getAllByText('2026 / 07 / 13')).toHaveLength(4);
    expect(screen.getByText('消息 4')).toBeInTheDocument();
    expect(screen.queryByText('活動摘要')).not.toBeInTheDocument();
    const image = screen.getByRole('img', {name: '活動封面'});
    expect(image).toHaveAttribute('sizes', '(width < 360px) 72px, (width < 620px) 80px, 132px');
    expect(container.innerHTML).not.toContain('background-image');
  });

  it('keeps Japanese chrome and href while marking fallback card content as Traditional Chinese', () => {
    render(<NewsSection items={[{...items[0], requestedLocale: 'ja', href: '/ja/news/news-1'}]} moreHref="/ja/news" moreLabel="もっと見る" title="最新のお知らせ" />);

    expect(screen.getByRole('heading', {name: '最新のお知らせ'})).not.toHaveAttribute('lang', 'zh-Hant');
    expect(screen.getByRole('link', {name: /十年養成計畫/})).toHaveAttribute('href', '/ja/news/news-1');
    expect(screen.getByText('十年養成計畫｜滿心怡姊妹分享會').closest('li')).toHaveAttribute('lang', 'zh-Hant');
    expect(screen.getByText('2026 / 07 / 13')).toHaveAttribute('lang', 'zh-Hant');
  });
});

it('decorates internal list and more links without intercepting external news links',()=>{
 render(<NewsSection title="News" moreHref="/en/news" moreLabel="More" items={[items[0],{...items[1],href:'https://example.com'}]}/>);
 expect(screen.getByRole('link',{name:'More'}).querySelector('[data-navigation-pending]')).not.toBeNull();
 expect(screen.getByRole('link',{name:/十年養成計畫/}).querySelector('[data-navigation-pending]')).not.toBeNull();
 expect(screen.getByRole('link',{name:/消息 2/}).querySelector('[data-navigation-pending]')).toBeNull();
});

it('links a paged story to its list and focuses the heading if the original row has gone', () => {
  window.history.replaceState(null, '', '/zh-Hant/news?page=2#news-removed');
  try {
    render(<NewsSection title="News" listPage={2} items={[items[0], {...items[1], href:'#'}]}/>);
    expect(screen.getByRole('heading', {name:'News'})).toHaveFocus();
    expect(screen.getByRole('link')).toHaveAttribute('href','/zh-Hant/news/news-1?fromPage=2');
    expect(screen.getByText('消息 2').closest('a')).toBeNull();
  } finally {window.history.replaceState(null, '', '/');}
});
