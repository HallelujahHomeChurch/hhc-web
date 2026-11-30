import {useMemo, type ComponentProps} from 'react';
import {BulletinDocumentRenderer, ReaderWatermark, bulletinPaperPresentation, getBulletinRendererCapabilities} from '@hallelujahhomechurch/ui';
import {pageScale, type ReaderZoom} from '@/features/weekly-reader/navigation';

export type ReadingDirection = 'vertical' | 'horizontal';
type RendererProps = ComponentProps<typeof BulletinDocumentRenderer>;
type Props = {selectable?: boolean; document: RendererProps['document']; metadata: RendererProps['canonicalMetadata']; sentenceState?: RendererProps['sentenceState']; traceCode: string; theme?: 'light' | 'dark'; page: number; direction: ReadingDirection; zoom: ReaderZoom; viewport: {width: number; height: number}};

/** Display-only normalization; canonical data remains unchanged. */
export function paperPresentation(document: RendererProps['document']): RendererProps['document'] {
  const layoutManifest = bulletinPaperPresentation(document);
  const capabilities = getBulletinRendererCapabilities(layoutManifest.rendererVersion);
  if ('ownsPaperGeometry' in capabilities && capabilities.ownsPaperGeometry) return document;
  return {...document, layoutManifest, components: document.components.map(component => component.type !== 'cover' ? component : {...component, cover: {...component.cover, weeklyVerses: component.cover.weeklyVerses.map(block => ({...block, sentences: block.sentences.map(sentence => ({...sentence, spans: sentence.spans.map(span => span.fontRole === 'body' || span.fontRole === 'reference' ? {...span, fontRole: 'scripture' as const} : span)}))}))}})};
}

// The host selection hook owns activation; this callback exposes renderer keyboard semantics.
const delegatedActivation = () => {};

/** Paper-only presentation. The outer reader owns selection, access and scrolling. */
export function PaperViewport({selectable = false, document, metadata, sentenceState, traceCode, theme = 'light', page, direction, zoom, viewport}: Props) {
  const presentation = useMemo(() => paperPresentation(document), [document]);
  const capabilities = getBulletinRendererCapabilities(document.layoutManifest.rendererVersion);
  const ownsPaperGeometry = 'ownsPaperGeometry' in capabilities && capabilities.ownsPaperGeometry;
  return document.pages.map((entry, index) => {
    if (direction === 'horizontal' && index !== page) return null;
    const size = {width: entry.width * 4 / 3, height: entry.height * 4 / 3};
    const scale = pageScale(zoom, size, viewport);
    return <div key={entry.id} className="reader-scaled-page" data-paper-index={index} data-reader-renderer={document.layoutManifest.rendererVersion} data-paper-geometry={ownsPaperGeometry ? "source" : undefined} style={{width: size.width * scale, height: size.height * scale}}>
      <div className="reader-watermarked" style={{transform: `scale(${scale})`, transformOrigin: 'top left', width: size.width, height: size.height}}>
        <BulletinDocumentRenderer document={presentation} mode="paper" activePage={entry.id} canonicalMetadata={metadata} sentenceState={sentenceState} onSentenceActivate={selectable ? delegatedActivation : undefined}/>
        <ReaderWatermark traceCode={traceCode} tone={theme}/>
      </div>
    </div>;
  });
}
