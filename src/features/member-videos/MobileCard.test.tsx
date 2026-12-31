import {it, expect, vi} from 'vitest';
import {render, screen, fireEvent, waitFor} from '@testing-library/react';
import {CardActions, CardStats} from './MobileCard';
it('keeps zero distinct from unavailable', () => {
  const view = render(<CardStats item={{totalViews: 0}} locale="zh-Hant" />);
  expect(screen.getByText('0 次觀看')).toBeTruthy();
  view.rerender(<CardStats item={{}} locale="zh-Hant" />);
  expect(view.container.textContent).toBe('');
});
it('only the home item can like, and commits the server state', async () => {
  const save = vi.fn().mockResolvedValue({liked: true});
  const props = {item: {id: 'a', title: 'A', liked: false}, locale: 'zh-Hant', save};
  const view = render(<CardActions {...props} home />);
  fireEvent.click(screen.getByRole('button', {name: '按讚'}));
  await waitFor(() => expect(screen.getByRole('button', {name: '按讚'})).toHaveAttribute('aria-pressed', 'true'));
  expect(save).toHaveBeenCalledWith('a', {liked: true});
  view.rerender(<CardActions {...props} home={false} />);
  expect(screen.queryByRole('button', {name: '按讚'})).toBeNull();
  expect(screen.getByRole('button', {name: /分享/})).toBeTruthy();
});

it('keeps the last confirmed state on failure and permits retry', async () => {
  const save = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({liked: false});
  const item = {id: 'r', title: 'A', liked: true};
  render(<CardActions item={item} locale="en" home save={save} />);
  const like = screen.getByRole('button', {pressed: true});
  fireEvent.click(like);
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(like).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(like);
  await waitFor(() => expect(like).toHaveAttribute('aria-pressed', 'false'));
  expect(save).toHaveBeenLastCalledWith('r', {liked: false});
});
