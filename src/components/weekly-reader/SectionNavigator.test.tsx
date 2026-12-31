import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {SectionNavigator} from './SectionNavigator';
import {readerFixture} from '@/features/weekly-reader/test-fixture';
import {getMessages} from '@/i18n/messages';
afterEach(cleanup);
it('places the speaker section after chapters and jumps to the visible heading', () => {
  const document = {...readerFixture().document.content, contentLocale:'zh-Hant' as const, sourcePageCount:4}, onSection = vi.fn(), m = getMessages('en').weeklyReader;
  const first = document.components[1];
  if (first.type !== 'backSummary') throw new Error('fixture');
  const title = first.items[0].blocks[0];
  document.components[1] = {id: first.id, type: 'bodySection', bodySection: {kind: 'unknown', title, contributors: [{role: 'speaker', name: {...structuredClone(title), id: 'name', sentences: [{id: 'name-sentence', spans: [{text: 'Speaker A', fontRole: 'body'}]}]}}], blocks: []}};
  render(<SectionNavigator document={document} onSection={onSection} messages={m}/>);
  expect(screen.getAllByText(/Speakers|Sections/, {selector: 'summary'}).map(element => element.textContent)).toEqual([m.sections, m.speakers]);
  fireEvent.click(screen.getByText(m.speakers, {selector: 'summary'}));
  fireEvent.click(screen.getByRole('button', {name: 'Speaker A'}));
  expect(onSection).toHaveBeenCalledWith({kind: 'sentence', id: 's1'});
  fireEvent.click(screen.getByText(m.sections, {selector: 'summary'}));
  expect(screen.getByRole('button', {name: '內容1。 ～ Speaker A'})).toBeVisible();
  expect(screen.queryByRole('button', {name: m.backSummary})).toBeNull();
});

it.each(['zh-Hant', 'zh-Hans'] as const)('links only mapped cover entries, songs and back matter in %s', locale => {
  const document = {...readerFixture(locale).document.content, contentLocale: locale, sourcePageCount: 4};
  const blocks = document.components.map(component => component.type === 'backSummary' ? component.items[0].blocks[0] : null!);
  const item = {id: 'question', blocks: [blocks[0]]};
  document.components[0] = {id: 'c0', type: 'cover', cover: {
    welcome: [], worship: [], work: [], wordQuestions: [item], weeklyVerses: [blocks[1]]
  }};
  document.layoutManifest.pages[1].slots[0].componentId = 'c0';
  document.components[1] = {id: 'c2', type: 'hymnLyrics', hymnLyrics: {hymns: [
    {id: 'missing', title: blocks[0], sections: []},
    {id: 'song', title: blocks[2], sections: []}
  ]}};
  document.components.splice(2, 1);
  const m = getMessages(locale).weeklyReader, onSection = vi.fn();
  const labels = {cover: m.chapterCover, body: m.chapterBody, worship: m.chapterWorship, back: m.chapterBack};
  render(<SectionNavigator document={document} messages={m} onSection={onSection}
    continuous={{chapters: [{id: 'cover'}, {id: 'worship'}, {id: 'back'}], labels, current: 'worship', onChapter: vi.fn()}}/>);
  expect(screen.queryByRole('button', {name: 'Welcome'})).toBeNull();
  expect(screen.queryByRole('button', {name: '內容0。'})).toBeNull();
  const toggle = (name: string) => screen.getByRole('button', {name: m.toggleChapter.replace('{chapter}', name)});
  expect(toggle(m.chapterCover)).toHaveAttribute('aria-expanded', 'false');
  expect(toggle(m.chapterWorship)).toHaveAttribute('aria-expanded', 'true');
  expect(screen.queryByRole('button', {name: 'Word'})).toBeNull();
  fireEvent.click(toggle(m.chapterCover));
  fireEvent.click(toggle(m.chapterBack));
  expect(toggle(m.chapterWorship)).toHaveAttribute('aria-expanded', 'true');
  expect(onSection).not.toHaveBeenCalled();
  for (const name of ['Word', locale === 'zh-Hans' ? '本周金句' : '本週金句', '內容2。', m.backSummary]) {
    fireEvent.click(screen.getByRole('button', {name}));
  }
  expect(onSection.mock.calls).toEqual([
    [{kind: 'sentence', id: 's0'}], [{kind: 'sentence', id: 's1'}],
    [{kind: 'sentence', id: 's2'}], [{kind: 'component', id: 'c3'}],
  ]);
});
