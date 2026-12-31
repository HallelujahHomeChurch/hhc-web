import {renderHook} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import {useDiscussionViewport} from './use-discussion-viewport';

it('tracks a panned keyboard and returns to the original VOD scroll position',()=>{
 const viewport=Object.assign(new EventTarget(),{height:780,offsetTop:0});
 const scrollTo=vi.fn();
 vi.stubGlobal('visualViewport',viewport);
 vi.stubGlobal('scrollTo',scrollTo);
 vi.stubGlobal('scrollY',92);
 vi.stubGlobal('requestAnimationFrame',(fn:FrameRequestCallback)=>{fn(0);return 0;});
 const watch=document.createElement('div');
 watch.dataset.videoWatch='';
 watch.innerHTML='<div></div><dialog open data-comments-panel><textarea></textarea></dialog>';
 document.body.append(watch);
 const anchor={current:watch.querySelector('dialog')};
 const hook=renderHook(()=>useDiscussionViewport(anchor,true,vi.fn()));
 try {
  watch.querySelector('textarea')!.focus();
  viewport.height=349;
  viewport.offsetTop=47;
  viewport.dispatchEvent(new Event('resize'));
  expect(watch).toHaveAttribute('data-writing');
  expect(watch.style.getPropertyValue('--discussion-top')).toBe('47px');
  expect(watch.style.getPropertyValue('--discussion-height')).toBe('349px');
  viewport.height=780;
  viewport.offsetTop=0;
  viewport.dispatchEvent(new Event('resize'));
  expect(watch).not.toHaveAttribute('data-writing');
  vi.stubGlobal('scrollY',315);
  hook.unmount();
  expect(scrollTo).toHaveBeenCalledWith({top:92,behavior:'instant'});
 } finally {watch.remove();vi.unstubAllGlobals();}
});
