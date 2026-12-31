import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';
import {LocationSection} from './LocationSection';

const navigation = vi.hoisted(() => ({ready: true}));
vi.mock('@/components/layout/AccountControl', () => ({useNavigationPresentation: () => navigation}));

describe('LocationSection', () => {
  it('does not pull the user back if they scroll before navigation is ready', async () => {
    window.history.replaceState(null, '', '/zh-Hant#locations-title');
    navigation.ready = false;
    try {
      const section = () => <LocationSection title="服務據點" mapLabel="地圖" items={[]}/>;
      const view = render(section());
      fireEvent.wheel(window);
      navigation.ready = true;
      view.rerender(section());
      await new Promise(resolve => requestAnimationFrame(resolve));
      expect(screen.getByRole('heading', {name: '服務據點'})).not.toHaveFocus();
    } finally {
      navigation.ready = true;
      window.history.replaceState(null, '', '/');
    }
  });

  it('places focus at the location heading when arriving from meetings', async () => {
    window.history.replaceState(null, '', '/zh-Hant#locations-title');
    const disconnect = vi.fn();
    const observe = vi.fn();
    vi.stubGlobal('ResizeObserver', class {
      observe = observe;
      disconnect = disconnect;
    });
    try {
      render(<main><LocationSection title="服務據點" mapLabel="地圖" items={[]}/></main>);
      const heading = screen.getByRole('heading', {name: '服務據點'});
      await waitFor(() => expect(heading).toHaveFocus());
      expect(observe).toHaveBeenCalledWith(screen.getByRole('main'));
      fireEvent.keyDown(heading, {key: 'Tab'});
      expect(disconnect).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
      window.history.replaceState(null, '', '/');
    }
  });

  it('renders the locations and their map links', () => {
    render(<LocationSection
      title="聚會地點"
      mapLabel="Google 地圖"
      items={[
        {id: 'taipei', name: '台北哈利路亞家教會', address: '台北地址', mapHref: 'https://maps.example/taipei'},
        {id: 'zhongli', name: '中壢哈利路亞家教會', address: '中壢地址', mapHref: 'https://maps.example/zhongli'}
      ]}
    />);

    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.getAllByRole('link', {name: /Google 地圖/})[0]).toHaveAttribute('href', 'https://maps.example/taipei');
    expect(screen.getByRole('heading', {name: '中壢哈利路亞家教會'})).toBeInTheDocument();
  });
});
