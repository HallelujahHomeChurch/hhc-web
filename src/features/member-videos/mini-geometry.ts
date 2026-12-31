export type MediaRect = {left:number;top:number;width:number;height:number};
export type MiniArea = {left:number;top:number;right:number;bottom:number};
export type SafeInsets = {top:number;right:number;bottom:number;left:number};

export function availableMiniRect(viewport:MediaRect,safe:SafeInsets,nav:MediaRect|null,header:MediaRect|null=null):MiniArea {
 const left=viewport.left+Math.max(16,safe.left);
 let top=viewport.top+Math.max(16,safe.top);
 const right=Math.max(left,viewport.left+viewport.width-Math.max(16,safe.right));
 let bottom=viewport.top+viewport.height-Math.max(16,safe.bottom);
 if(header&&header.width>0&&header.height>0&&header.left<right&&header.left+header.width>left&&header.top<bottom&&header.top+header.height>viewport.top)top=Math.max(top,header.top+header.height+16);
 if(nav&&nav.width>0&&nav.height>0&&nav.left<right&&nav.left+nav.width>left&&nav.top<viewport.top+viewport.height&&nav.top+nav.height>top)bottom=Math.min(bottom,nav.top-16);
 return {left,top,right,bottom:Math.max(top,bottom)};
}

export function miniRect(area:MiniArea,preferredWidth:number,captionHeight:number,left:boolean,top:boolean):MediaRect {
 const caption=Math.min(captionHeight,area.bottom-area.top);
 const width=Math.max(0,Math.min(preferredWidth,area.right-area.left,(area.bottom-area.top-caption)*16/9));
 const height=width*9/16+caption;
 return {left:left?area.left:area.right-width,top:top?area.top:area.bottom-height,width,height};
}

export function pullRect(start:MediaRect,end:MediaRect,dy:number,dyLock:number):MediaRect {
 const progress=Math.min(1,Math.max(0,(dy-dyLock)/Math.max(120,Math.abs(end.top-start.top))));
 return {left:start.left+(end.left-start.left)*progress,top:start.top+(end.top-start.top)*progress,width:start.width+(end.width-start.width)*progress,height:start.height+(end.height-start.height)*progress};
}

// Keep the same small set of elements for measurement and change notifications.
export function miniChrome() {
 return Array.from(document.querySelectorAll<HTMLElement>('.site-top-chrome, .site-mobile-tab-bar, .reader-tabbar, .reader-topbar, .reader-session-notice'));
}

export function readMiniArea(bars = miniChrome()):MiniArea {
 const viewport=window.visualViewport;
 const probe=document.createElement('span');
 probe.style.cssText='position:fixed;visibility:hidden;pointer-events:none;width:0;height:0;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
 document.documentElement.append(probe);
 const style=getComputedStyle(probe);
 const safe={top:parseFloat(style.paddingTop)||0,right:parseFloat(style.paddingRight)||0,bottom:parseFloat(style.paddingBottom)||0,left:parseFloat(style.paddingLeft)||0};
 probe.remove();
 const view = {left:viewport?.offsetLeft??0,top:viewport?.offsetTop??0,width:viewport?.width??window.innerWidth,height:viewport?.height??window.innerHeight};
 let area = availableMiniRect(view,safe,null);
 for (const bar of bars) {
   const style = getComputedStyle(bar);
   const bottom = bar.classList.contains('site-mobile-tab-bar');
   if (style.display === 'none' || style.visibility === 'hidden' || bar.closest('[hidden]')) continue;
   if (bottom && style.position !== 'fixed') continue;
   if (bar.classList.contains('site-top-chrome') && !['sticky','fixed'].includes(style.position)) continue;
   const rect = bar.getBoundingClientRect();
   // Reserve the untransformed bar until its hide/reveal transition settles.
   const moving = style.transform && style.transform !== 'none' && bar.getAnimations?.().some(animation =>
     'transitionProperty' in animation && animation.transitionProperty === 'transform');
   const bounds = moving ? {left:rect.left,top:rect.top-new DOMMatrixReadOnly(style.transform).m42,width:rect.width,height:rect.height} : rect;
   const limits = availableMiniRect(view,safe,bottom ? bounds : null,bottom ? null : bounds);
   area = {...area, top:Math.max(area.top,limits.top), bottom:Math.min(area.bottom,limits.bottom)};
 }
 return {...area,bottom:Math.max(area.top,area.bottom)};
}

export type DockEdge = 'left' | 'right';

export function releaseDockEdge({left, width, dx, dy, pointerX, velocity, viewportLeft, viewportRight}: {
  left: number; width: number; dx: number; dy: number; pointerX: number; velocity: number;
  viewportLeft: number; viewportRight: number;
}): DockEdge | null {
  const horizontalFlick = Math.abs(dx) > 18 && Math.abs(dx) > Math.abs(dy) * 1.25;
  if (dx < -12 && (left < viewportLeft - 16 || pointerX < viewportLeft + 14 ||
    (horizontalFlick && velocity < -0.4 && left + velocity * 150 < viewportLeft + 10))) return 'left';
  const right = left + width;
  if (dx > 12 && (right > viewportRight + 16 || pointerX > viewportRight - 14 ||
    (horizontalFlick && velocity > 0.4 && right + velocity * 150 > viewportRight - 10))) return 'right';
  return null;
}
