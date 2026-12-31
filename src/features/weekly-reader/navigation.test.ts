import {renderedAnchorElement} from './navigation';
import {describe, expect, it} from 'vitest';
import {fittedPageScale, clampPaperZoom, swipeDirection, keyboardPageDelta, sourcePageStart, sourcePageForSentence} from './navigation';
import {readerFixture} from './test-fixture';
describe('reader navigation', () => {
  it('keeps reflow canonical headings anchored to the cover despite repeated paper art', () => {
    const doc = readerFixture().document.content;
    const slot = {id: 'title', element: 'title' as const, box: {x: 0, y: 0, width: 1, height: .1}, style: {fontSize: 16, lineHeight: 24, indent: 0, firstLineIndent: 0, spaceBefore: 0, spaceAfter: 0}};
    doc.layoutManifest.pages[0].fixedSlots = [slot];
    doc.layoutManifest.pages[1].fixedSlots = [{...slot, id: 'repeated-title'}];
    expect(sourcePageForSentence(document.createElement('div'), doc, 'canonical-title', 100, 800)).toBe(0);
  });
  it('tracks the visible source fragment rather than the first page containing its sentence', () => {
    const doc = readerFixture().document.content;
    doc.layoutManifest.pages[0].slots[0].fragments = [{sentenceId: 's0', start: 0, end: 2}];
    doc.layoutManifest.pages[1].slots[0].fragments = [{sentenceId: 's0', start: 2, end: 4}];
    const root = document.createElement('div');
    root.innerHTML = '<span data-sentence-id="s0" data-fragment-start="0" data-fragment-end="4">內容0。</span>';
    const original = Range.prototype.getClientRects;
    Range.prototype.getClientRects = function () {return [{top: this.startOffset === 0 ? -100 : 100, bottom: this.startOffset === 0 ? -20 : 130}] as unknown as DOMRectList;};
    try {expect(sourcePageForSentence(root, doc, 's0', 72, 600)).toBe(1);} finally {Range.prototype.getClientRects = original;}
  });
  it('uses the exact first source fragment, including a sentence continuing on the next page', () => {
    const doc = readerFixture().document.content;
    doc.layoutManifest.pages[2].slots[0].fragments = [{sentenceId: 's1', start: 8, end: 12}];
    expect(sourcePageStart(doc, 2)).toEqual({sentenceId: 's1', start: 8, end: 9});
    expect(sourcePageStart(doc, 90)).toBeUndefined();
    doc.layoutManifest.pages[2].slots[0].fragments.unshift({sentenceId: 'hidden-credit', start: 0, end: 3});
    expect(sourcePageStart(doc, 2, new Set(['hidden-credit']))).toEqual({sentenceId: 's1', start: 8, end: 9});
  });
  it('fits the available viewport and bounds explicit zoom', () => {
    expect(fittedPageScale({width: 600, height: 800}, {width: 900, height: 600})).toBe(.75);
    expect(fittedPageScale({width: 600, height: 800}, {width: 300, height: 900})).toBe(.5);
    expect(clampPaperZoom(8)).toBe(4);
    expect(clampPaperZoom(.5)).toBe(1);
    expect(clampPaperZoom(NaN)).toBe(1);
  });
  it('leaves pinch, zoomed pan, vertical scroll and native selection alone', () => {
    const swipe = {dx: -100, dy: 5, multiplePointers: false, zoomed: false, hasSelection: false};
    expect(swipeDirection(swipe)).toBe(1);
    expect(swipeDirection({...swipe, dx: 100})).toBe(-1);
    for (const change of [{multiplePointers: true}, {zoomed: true}, {hasSelection: true}, {dy: 80}, {dx: 8}]) expect(swipeDirection({...swipe,...change})).toBe(0);
  });
  it('never steals input/editable arrows or selected text keys', () => {
    const event = {key: 'ArrowRight', target: document.createElement('div'), ctrlKey: false, metaKey: false, altKey: false};
    expect(keyboardPageDelta(event, false)).toBe(1);
    expect(keyboardPageDelta({...event, target: document.createElement('input')}, false)).toBe(0);
    const editable = document.createElement('div'); editable.setAttribute('contenteditable', 'true');
    expect(keyboardPageDelta({...event, target: editable}, false)).toBe(0);
    const clause = document.createElement('span'); clause.setAttribute('role', 'button');
    expect(keyboardPageDelta({...event, target: clause}, false)).toBe(0);
    expect(keyboardPageDelta(event, true)).toBe(0);
  });
});

it('keeps scalar/source-page anchors and falls back without changing canonical content', async () => {
  const {resolveReadingAnchor} = await import('./navigation');
  const document = readerFixture().document.content;
  const before = JSON.stringify(document);
  expect(resolveReadingAnchor(document, {kind:'sentence',id:'s1',start:1,page:1})).toEqual({anchor:{kind:'sentence',id:'s1',start:1,page:1},fallback:false});
  expect(resolveReadingAnchor(document, {kind:'sentence',id:'missing',page:1})).toMatchObject({anchor:{id:'s1',page:1},fallback:true});
  expect(resolveReadingAnchor(document, {kind:'sentence',id:'s1',page:1},new Set(['s0','s1','s2','s3']))).toBeNull();
  expect(JSON.stringify(document)).toBe(before);
});

it('resolves the next visible chapter fragment when the original source page is hidden', async () => {
  const {resolveReadingAnchor} = await import('./navigation');
  expect(resolveReadingAnchor(readerFixture().document.content,{kind:'sentence',id:'s1',page:1},new Set(['s1']))).toMatchObject({fallback:true,anchor:{id:'s0',page:0}});
});

it('ignores offscreen sentences and retains the current source component on blank paper', async()=>{
 const {visibleReadingAnchor}=await import('./navigation');
 const root=document.createElement('div'),viewport=document.createElement('div'),sentence=document.createElement('span');
 viewport.className='reader-viewport';viewport.append(root);root.append(sentence);sentence.dataset.sentenceId='s2';sentence.dataset.fragmentStart='0';sentence.dataset.fragmentEnd='4';
 viewport.getBoundingClientRect=()=>new DOMRect(0,0,400,300);sentence.getBoundingClientRect=()=>new DOMRect(0,500,300,20);
 const content=readerFixture().document.content;
 expect(visibleReadingAnchor(root,content,50,1)).toEqual({kind:'component',id:content.layoutManifest.pages[1].slots[0].componentId,page:1});
});

it('targets the visible physical line containing the bookmarked scalar offset', () => {
  const root = document.createElement('section');
  root.innerHTML = '<span data-sentence-id="poem" data-fragment-start="0" data-fragment-end="4">再唱一次</span><span hidden data-sentence-id="poem" data-fragment-start="4" data-fragment-end="8">再唱一次</span><span data-sentence-id="poem" data-fragment-start="4" data-fragment-end="8">再唱一次</span>';
  expect(renderedAnchorElement(root, {kind: 'sentence', id: 'poem', start: 4})).toBe(root.lastElementChild);
});
