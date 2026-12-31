import {expect, it} from 'vitest';
import {videoCountLabel} from './video-labels';
import {formatVideoViews} from './video-format';

it.each([
  [0, '0 views', '0 likes'], [1, '1 view', '1 like'], [2, '2 views', '2 likes'],
  [10000, '10K views', '10,000 likes']
] as const)('chooses the English form before formatting %i', (count, views, likes) => {
  expect(videoCountLabel('en', 'viewsCount', count).replace('{count}', formatVideoViews(count, 'en'))).toBe(views);
  expect(videoCountLabel('en', 'likesCount', count).replace('{count}', count.toLocaleString('en'))).toBe(likes);
});
