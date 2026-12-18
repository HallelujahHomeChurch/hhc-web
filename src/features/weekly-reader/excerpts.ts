import type {MemberOnlineDocument} from '@hallelujahhomechurch/hhc-web-client';

type Component = MemberOnlineDocument['content']['components'][number];
type Block = Extract<Component, {type: 'bodySection'}>['bodySection']['blocks'][number];
type Locale = 'zh-Hant' | 'zh-Hans';
export type ExcerptRule = {
  body?: {digest: string; before: readonly number[]};
  word?: {digest: string; numbers?: readonly string[]};
};

// Reviewed member projections only. "before" indexes retained paragraphs across
// ordered body sections (zero based). Recompute both locales after any edit.
// Never include removed text, author names or the source document in this table.
const rules: Record<number, Record<Locale, ExcerptRule>> = {
  969: {
    'zh-Hant': {body: {before: [28], digest: '521bb3619b207af694dc3783cb8f37f43d69ba48e98fba90768594e31f9ae32d'}},
    'zh-Hans': {body: {before: [28], digest: 'd706d65d83ef17b72b3bb8e7b981722d96822cc8fbe924917735ec35858a05f0'}}
  },
  962: {
    'zh-Hant': {body: {before: [5, 10], digest: 'bed96d519e5941999bf16953e7d52b26dc2d56ac3674beee107323ea3ea04b14'}},
    'zh-Hans': {body: {before: [5, 10], digest: 'c71d07dc0a190e492e22ba404ae1e3ef14a08dd855943120dd96b2ead00c8f8b'}}
  },
  960: {
    'zh-Hant': {body: {before: [7], digest: 'c2820bc72d8855cff1ef718d4858f82d0f1c91970c417f409ffc837c4cb1dcb8'}},
    'zh-Hans': {body: {before: [7], digest: '295d0e96b4f442fb091a21de8d022b4016668665d1fe8512709c3d9d3f4e983e'}}
  },
  958: {
    'zh-Hant': {body: {before: [60], digest: '4b8feff974837a24e46c0763546c7456e5a698231a5119ae9dd1f48c6f82c260'}},
    'zh-Hans': {body: {before: [60], digest: '44f149b03ebaa71bfa94fbfd9d5a70f9d4b05bc0906caf97b71210a33b9c23fc'}}
  }
};

export type ReaderExcerpts = {
  locale: Locale;
  before: string[];
  word?: {numbers?: readonly string[]};
  pages: Map<string, {paragraphs: number; word: boolean}>;
};

function blockKey(block: Block) {
  return [block.id, block.sentences.map(sentence =>
    [sentence.id, sentence.spans.map(span => span.text).join('')])];
}

async function digest(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}

export async function matchExcerpts(doc: MemberOnlineDocument, override?: ExcerptRule): Promise<ReaderExcerpts | undefined> {
  const {issueId, series, canonicalMetadata: {issueNumber, date}, contentLocale: locale, content} = doc;
  if (series !== 'general' || (locale !== 'zh-Hant' && locale !== 'zh-Hans')) return;
  const rule = override ?? rules[issueNumber]?.[locale];
  if (!rule || !globalThis.crypto?.subtle) return;
  const key = [issueId, series, issueNumber, date, locale];
  const result: ReaderExcerpts = {locale, before: [], pages: new Map()};
  function mark(block: Block, word: boolean) {
    // Follow the first rendered fragment even if pagination changes.
    const page = content.layoutManifest.pages.find(p => p.slots.some(slot =>
      slot.blockId === block.id && slot.fragments.some(f => f.sentenceId === block.sentences[0]?.id)));
    if (!page) return;
    const notice = result.pages.get(page.pageId) ?? {paragraphs: 0, word: false};
    if (word) notice.word = true;
    else notice.paragraphs++;
    result.pages.set(page.pageId, notice);
  }
  if (rule.body) {
    const sections = content.components.filter(c => c.type === 'bodySection');
    const signature = sections.map(c => [c.id, c.bodySection.blocks.map(blockKey)]);
    if (await digest([...key, signature]) === rule.body.digest) {
      const blocks = sections.flatMap(c => c.bodySection.blocks);
      for (const index of rule.body.before) {
        const block = blocks[index];
        if (!block) return;
        result.before.push(block.id);
        mark(block, false);
      }
    }
  }
  if (rule.word) {
    const cover = content.components.find(c => c.type === 'cover');
    const items = cover?.cover.wordQuestions;
    if (cover && items?.length) {
      const questions = items.map(q => [q.id, q.title && blockKey(q.title), q.blocks.map(blockKey)]);
      if (await digest([...key, 'word', cover.id, questions]) === rule.word.digest) {
        const numbers = rule.word.numbers;
        result.word = {numbers: numbers?.length === items.length ? numbers : undefined};
        mark(items[0].title ?? items[0].blocks[0], true);
      }
    }
  }
  return result.before.length || result.word ? result : undefined;
}

export function excerptNotice(locale: Locale, part: 'body' | 'word', paragraphs?: number) {
  const simplified = locale === 'zh-Hans';
  if (part === 'word') return simplified
    ? 'Word 节录。部分讨论题已略去，完整内容请参阅原版 PDF。'
    : 'Word 節錄。部分討論題已略去，完整內容請參閱原版 PDF。';
  const location = paragraphs ? (simplified ? '本页' : '本頁') : '';
  const quantity = paragraphs === 2 ? (simplified ? '两' : '兩') : paragraphs && paragraphs > 2 ? String(paragraphs) : '一';
  return simplified
    ? location + '信息节录。略去' + quantity + '段，完整内容请参阅原版 PDF。'
    : location + '信息節錄。略去' + quantity + '段，完整內容請參閱原版 PDF。';
}
