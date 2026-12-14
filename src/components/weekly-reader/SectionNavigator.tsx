import {useMemo} from 'react';
import type {BulletinChapterId, BulletinRenderableDocument} from '@hallelujahhomechurch/ui';
import {bulletinChapterLinks, bulletinSectionIndex, type SectionAnchor} from '@/features/weekly-reader/section-index';
import type {ReaderMessages} from './ReaderToolbar';

type Props = {
  document: BulletinRenderableDocument;
  messages: ReaderMessages;
  onSection: (anchor: SectionAnchor) => void;
  continuous?: {
    chapters: {id: BulletinChapterId}[];
    labels: Record<BulletinChapterId, string>;
    current: BulletinChapterId;
    onChapter: (index: number) => void;
  };
};

export function SectionNavigator({document, onSection, messages: m, continuous}: Props) {
  const {sections, speakers} = useMemo(() => bulletinSectionIndex(document), [document]);
  const links = useMemo(() => bulletinChapterLinks(document, m), [document, m]);
  const articles = sections.map(section => {
    const label = `${section.title}${section.names.length ? ` ～ ${section.names.join('、')}` : ''}`;
    return section.anchor ? <button key={section.id} type="button" onClick={() => onSection(section.anchor!)}>{label}</button> : <p key={section.id}>{label} · {m.speakerStartUnknown}</p>;
  });
  return <>
    {continuous ? <nav className="reader-chapter-list" aria-label={m.chapters}>
      {continuous.chapters.map(({id}, index) => <div key={id}>
        <button type="button" aria-current={continuous.current === id ? 'location' : undefined}
          onClick={() => continuous.onChapter(index)}>{continuous.labels[id]}</button>
        {id === 'body' ? articles : links[id].map(({label, anchor}) =>
          <button key={anchor.id} type="button" onClick={() => onSection(anchor)}>{label}</button>)}
      </div>)}
    </nav> : <details className="reader-sections"><summary>{m.sections}</summary><nav aria-label={m.sections}>{articles}</nav></details>}
    <details className="reader-sections"><summary>{m.speakers}</summary><nav aria-label={m.speakers}>{speakers.length ? speakers.map(speaker => speaker.anchor ? <button key={speaker.name} type="button" onClick={() => onSection(speaker.anchor!)}>{speaker.name}</button> : <p key={speaker.name}>{speaker.name} · {m.speakerStartUnknown}</p>) : <p>{m.noSpeakers}</p>}</nav></details>
  </>;
}
