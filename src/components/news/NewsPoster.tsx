'use client';

import {useState} from 'react';
import Image from 'next/image';

export function NewsPoster({src, alt, lang}: {src: string; alt: string; lang: string}) {
  const [failed, setFailed] = useState('');
  if (failed === src) return null;
  // CMS posters may be portrait or landscape and have no intrinsic size metadata.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} lang={lang} onError={() => setFailed(src)}
    ref={image => {
      // A server-rendered image may already have failed before hydration.
      if (image?.complete && image.naturalWidth === 0) setFailed(src);
    }}
    className="mx-auto mb-8 block h-auto max-h-[72vh] max-w-full rounded-xl bg-panel object-contain ring-1 ring-panel-border"/>;
}

export function NewsThumbnail({src, alt}: {src: string; alt: string}) {
  const [failed, setFailed] = useState('');
  if (failed === src) return null;
  return (
    <span className="relative block aspect-video w-[132px] shrink-0 overflow-hidden rounded-[10px] ring-1 ring-panel-border max-[620px]:w-[80px] max-[360px]:w-[72px]">
      <Image src={src} alt={alt} onError={() => setFailed(src)}
        fill sizes="(width < 360px) 72px, (width < 620px) 80px, 132px" quality={70} className="object-cover"/>
    </span>
  );
}
