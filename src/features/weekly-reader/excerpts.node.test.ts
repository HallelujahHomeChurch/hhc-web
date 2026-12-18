import {createHash} from 'node:crypto';
import {expect, it} from 'vitest';
import {readerFixture} from './test-fixture';
import {matchExcerpts} from './excerpts';

const hash = (a: unknown) => createHash('sha256').update(JSON.stringify(a)).digest('hex');

it.each(['zh-Hant', 'zh-Hans'] as const)('binds the retained body and Word independently in %s', async locale => {
  const doc = readerFixture(locale).document;
  const {components} = doc.content;
  const first = components[0];
  if (first.type !== 'backSummary') throw new Error('fixture');
  const block = (i: number) => ({...first.items[0].blocks[0], id: 'b' + i,
    sentences: [{id: 's' + i, spans: [{text: 'x', fontRole: 'body' as const}]}]});
  const section = {kind: 'sermon' as const, title: block(5), blocks: [block(1), block(2)]};
  const cover = {weeklyVerses: [], welcome: [], work: [], worship: [], wordQuestions: [{id: 'q', blocks: [block(0)]}]};
  components[0] = {id: 'c0', type: 'cover', cover};
  components[1] = {id: 'c1', type: 'bodySection', bodySection: section};
  const key = [doc.issueId, 'general', 1739, '2026-09-20', locale];
  const signature = (i: number) => ['b' + i, [['s' + i, 'x']]];
  const rule = {
    body: {before: [1], digest: hash([...key, [['c1', [signature(1), signature(2)]]]])},
    word: {numbers: ['3'], digest: hash([...key, 'word', 'c0', [['q', null, [signature(0)]]]])}
  };
  const both = await matchExcerpts(doc, rule);
  expect(both?.before).toEqual(['b2']);
  expect(both?.word?.numbers).toEqual(['3']);
  expect(both?.pages.get('p2')).toEqual({paragraphs: 1, word: false});
  expect(both?.pages.get('p0')).toEqual({paragraphs: 0, word: true});
  expect(await matchExcerpts({...doc, issueId: 'different'}, rule)).toBeUndefined();
  section.blocks.reverse();
  expect((await matchExcerpts(doc, rule))?.before).toEqual([]);
  section.blocks.reverse();
  section.blocks[0].sentences[0].spans[0].text += 'y';
  expect((await matchExcerpts(doc, rule))?.before).toEqual([]);
  cover.wordQuestions.push({id: 'q2', blocks: [block(6)]});
  expect(await matchExcerpts(doc, rule)).toBeUndefined();
});

it.each([969, 962, 960, 958])('does not infer an excerpt from issue %i alone', async issueNumber => {
  const doc = readerFixture().document;
  doc.canonicalMetadata.issueNumber = issueNumber;
  expect(await matchExcerpts(doc)).toBeUndefined();
});
