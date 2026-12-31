import type {BulletinRenderableDocument} from '@hallelujahhomechurch/ui';
import type {components} from '@hallelujahhomechurch/hhc-web-client';

type Block = components['schemas']['OnlineBulletinBlock'];
export type SectionAnchor = {kind: 'sentence' | 'component'; id: string};
const text = (block: Block) => block.sentences.flatMap(sentence => sentence.spans.map(span => span.text)).join('').trim();
const nameKey = (name: string) => name.trim().replace(/\s+/gu, ' ');

export function bulletinSectionIndex(document: BulletinRenderableDocument & {topicBlockIds?: readonly string[]}) {
  const speakers = new Map<string, {name: string; anchor?: SectionAnchor}>();
  const sections: {id: string; title: string; names: string[]; anchor?: SectionAnchor}[] = [];
  const topics = new Set(document.topicBlockIds);
  const placed = new Set(document.layoutManifest.pages.flatMap(page => page.slots.flatMap(slot => slot.fragments.map(fragment => fragment.sentenceId))));
  function startOf(block: Block): SectionAnchor | undefined {
    const sentence = block.sentences.find(entry => entry.spans.some(span => span.text.trim()));
    return sentence && placed.has(sentence.id) ? {kind: 'sentence', id: sentence.id} : undefined;
  }
  for (const component of document.components) {
    if (component.type !== 'bodySection') continue;
    const body = component.bodySection;
    const anchor = startOf(body.title);
    const inline = (body.contributors ?? []).filter(person => person.role === 'speaker').map(person => text(person.name)).filter(Boolean);
    // A production roster has no reliable per-person article mapping.
    const header = (body.header?.contributors ?? []).filter(person =>
      person.role === 'speaker' && !/[、，,／/；;]/u.test(text(person.name)));
    // Member payloads intentionally omit PDF coordinates. The producer verifies
    // the original mapping and supplies only the reliable semantic start.
    const headerStartsHere = sections.length === 0 && !inline.length && 'headerSpeakerStartComponentId' in document && document.headerSpeakerStartComponentId === component.id;
    const names = [...new Map((inline.length ? inline : headerStartsHere ? header.map(person => text(person.name)).filter(Boolean) : []).map(name => [nameKey(name), name])).values()];
    for (const name of header.map(person => text(person.name)).filter(Boolean)) {
      const key = nameKey(name);
      if (!speakers.has(key)) speakers.set(key, {name, anchor: headerStartsHere ? anchor : undefined});
    }
    for (const name of names) {
      const key = nameKey(name), previous = speakers.get(key);
      if (!previous) speakers.set(key, {name, anchor});
      else if (!previous.anchor && anchor) previous.anchor = anchor;
    }
    sections.push({id: component.id, title: text(body.title), names, anchor});
    for (const block of body.blocks) {
      if (topics.has(block.id)) sections.push({id: block.id, title: text(block), names: [], anchor: startOf(block)});
    }
  }
  return {sections, speakers: [...speakers.values()]};
}

type ChapterLink = {label: string; anchor: SectionAnchor};
type BackLabels = Record<'backSummary' | 'announcements' | 'victoriesAndPrayers', string>;

// Only link to the actual start of a section. Never substitute a later lyric,
// a neighbouring question or a page number when the source mapping is missing.
export function bulletinChapterLinks(document: BulletinRenderableDocument, labels: BackLabels) {
  const links: Record<'cover' | 'worship' | 'back', ChapterLink[]> = {cover: [], worship: [], back: []};
  const pages = new Set(document.pages.map(page => page.id));
  const slots = document.layoutManifest.pages.filter(page => pages.has(page.pageId)).flatMap(page => page.slots);
  type Item = Extract<BulletinRenderableDocument['components'][number], {type: 'backSummary' | 'announcements' | 'victoriesAndPrayers'}>['items'][number];
  const firstItem = (items: Item[]) => items[0]?.title ?? items[0]?.blocks[0];
  for (const component of document.components) {
    const placed = slots.filter(slot => slot.componentId === component.id);
    function add(group: 'cover' | 'worship', label: string, block?: Block) {
      const sentence = block?.sentences.find(entry => entry.spans.some(span => span.text.trim()));
      if (label && sentence && placed.some(slot => slot.blockId === block?.id &&
        slot.fragments.some(fragment => fragment.sentenceId === sentence.id && fragment.start === 0 && fragment.end > 0))) {
        links[group].push({label, anchor: {kind: 'sentence', id: sentence.id}});
      }
    }
    switch (component.type) {
      case 'cover': {
        const {welcome, worship, work, wordQuestions, weeklyVerses} = component.cover;
        add('cover', 'Welcome', welcome[0]);
        add('cover', 'Worship', firstItem(worship));
        add('cover', 'Work', firstItem(work));
        add('cover', 'Word', firstItem(wordQuestions));
        add('cover', document.contentLocale === 'zh-Hans' ? '本周金句' : '本週金句', weeklyVerses[0]);
        break;
      }
      case 'hymnLyrics':
        for (const hymn of component.hymnLyrics.hymns) add('worship', text(hymn.title), hymn.title);
        break;
      case 'announcements':
      case 'backSummary':
      case 'victoriesAndPrayers':
        if (component.items.length && placed.some(slot => slot.fragments.length)) {
          links.back.push({label: labels[component.type], anchor: {kind: 'component', id: component.id}});
        }
    }
  }
  return links;
}
