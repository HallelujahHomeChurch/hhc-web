import {render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {describe, expect, it, vi} from 'vitest';
import {PageNavigation} from './PageNavigation';

const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({useRouter: () => ({push})}));

const labels = {pageLabel: 'Page {page}', jumpToPage: 'Go to page',navigation: 'Pagination', previous: 'Previous', next: 'Next'};

describe('PageNavigation', () => {
  function renderPage(page: number, total: number) {
    return render(<PageNavigation page={page} totalPages={total} labels={labels}
      href={n => '?page=' + n} onNavigate={vi.fn()} onJump={vi.fn()}/>);
  }

  it.each([0, 1])('skips paging for %i pages', total => {
    renderPage(1, total);
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it.each([
    [1, 2, '12'], [1, 40, '12345…40'], [4, 40, '12345…40'], [5, 40, '1…456…40'],
    [20, 40, '1…192021…40'], [37, 40, '1…3637383940'], [100, 100, '1…96979899100']
  ] as const)('limits the wide pager to seven slots on page %i of %i', (page, total, sequence) => {
    const {container} = renderPage(page, total);
    const current = container.querySelector('[aria-current="page"]')!;
    expect(current).toHaveTextContent(String(page));
    expect(current.parentElement?.textContent).toBe(sequence);
    expect(screen.getByRole('button', {name: /Go to page/})).toHaveTextContent(page + ' / ' + total);
    if (page === 1) expect(screen.getByRole('button', {name: 'Previous'})).toBeDisabled();
    if (page === total) expect(screen.getByRole('button', {name: 'Next'})).toBeDisabled();
    expect(screen.queryByRole('link', {name: '…'})).toBeNull();
  });

  it('jumps to the canonical first page from the compact selector', async () => {
    render(<PageNavigation basePath="/en/news" page={3} totalPages={10} labels={labels}/>);
    await userEvent.click(screen.getByRole('button', {name: /Go to page/}));
    await userEvent.click(screen.getByRole('option', {name: '1 / 10'}));
    expect(push).toHaveBeenCalledWith('/en/news');
  });

  it('links adjacent pages and omits the query for page one', () => {
    render(<PageNavigation basePath="/en/news" page={2} totalPages={3} labels={labels} />);
    expect(screen.getByRole('link', {name: 'Previous'})).toHaveAttribute('href', '/en/news');
    expect(screen.getByRole('link', {name: 'Next'})).toHaveAttribute('href', '/en/news?page=3');
    expect(screen.getByRole('link', {name: 'Page 2'})).toHaveAttribute('aria-current', 'page');
  });

  it('does not render for a single page', () => {
    const {container} = render(<PageNavigation basePath="/en/news" page={1} totalPages={1} labels={labels} />);
    expect(container).toBeEmptyDOMElement();
  });
});

it('provides pending feedback for both adjacent pages without changing their labels',()=>{
 render(<PageNavigation basePath="/en/news" page={2} totalPages={3} labels={labels}/>);
 for(const name of ['Previous','Next'])expect(screen.getByRole('link',{name}).querySelector('[data-navigation-pending]')).not.toBeNull();
});
