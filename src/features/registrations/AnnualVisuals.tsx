import {useId} from 'react';

// Use a grapheme, never a guessed given name. The full name and position remain
// beside the decorative marker, including for people with identical names.
export function MemberMark({name}: {name: string}) {
  const text = name.trim();
  const index = /^\p{Script=Han}+$/u.test(text) ? Math.max(0,text.length - 1) : 0;
  const initial = typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter().segment(text).containing(index)?.segment
    : Array.from(text).at(index ? -1 : 0);
  const palette = ['bg-primary-soft text-primary', 'bg-emerald-700/10 text-ink',
    'bg-amber-500/15 text-ink', 'bg-violet-500/10 text-ink'];
  const color = Array.from(text).reduce((n, letter) => (n + letter.codePointAt(0)!) % palette.length, 0);
  return <span aria-hidden="true" className={'grid size-9 shrink-0 place-items-center overflow-hidden rounded-full font-bold sm:size-10 ' + palette[color]}>{initial}</span>;
}

export function AnnualSkyline() {
  const tower = useId();
  return <svg viewBox="0 0 440 162" aria-hidden="true" focusable="false"
    className="pointer-events-none absolute end-0 bottom-0 w-[29%] sm:w-[35%] lg:w-[39%] dark:opacity-75">
    <circle cx="330" cy="87" r="59" fill="#f5d7ae" />
    <path d="M8 162Q98 61 173 112T309 109Q400 60 440 103V162" fill="#e8d9c6" />
    <path d="M90 162Q163 86 237 127T367 127Q407 103 440 117V162" fill="#b8cac0" />
    <g stroke="#aa5842" strokeWidth="2.2" strokeLinejoin="round" fill="#fbefe0">
      <path id={tower} d="M264 146V83h4V65h4V51h3V37h3V18v19h3v14h3v14h4v18h4v63M265 90h26m-26 7h26m-26 7h26m-26 7h26m-26 7h26m-26 7h26m-26 7h26m-22-55h18m-18-7h18m-14-12h10" />
      <use href={'#' + tower} x="50" />
      <path d="M292 95h22v5h-22zm0 22 11-17 11 17M386 138V74l-7-11h22l-7 11v64m-4-75V34m-8 24h16" />
    </g>
    <path d="M130 162Q168 127 250 139T366 140Q399 114 440 129V162" fill="#7da397" />
    <path d="M205 162Q309 124 355 144T440 145V162" fill="#497a6b" />
    <g className="hidden sm:block" fill="none" stroke="#ae553a" strokeWidth="1.6">
      <path d="M15 114Q100 93 99 52C98 29 65 52 94 68Q123 85 180 46" strokeDasharray="4 5" />
      <path d="m181 40 38-16-16 34-5-13zM198 45l21-21" />
    </g>
  </svg>;
}
