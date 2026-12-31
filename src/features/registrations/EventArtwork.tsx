import {CalendarDays} from 'lucide-react';

export function EventArtwork({location}: {location?: string}) {
  if (!location?.includes('吉隆坡') && !location?.toLowerCase().includes('kuala lumpur'))
    return <CalendarDays className="size-6 sm:size-8" strokeWidth={1.6} />;
  return (
    <svg viewBox="0 0 96 80" preserveAspectRatio="xMidYMid slice" className="size-full" aria-hidden="true">
      <path fill="#ffe1bc" d="M0 0h96v80H0z" />
      <circle cx="60" cy="36" r="22" fill="#f5976d" />
      <path fill="#fdf2dd" d="M6 27h25l-8-4-6 1-3-3zM65 14h27l-9-3-4 1-6-3z" />
      <path fill="#c76450" d="M0 80V54h8V40h5v12h6V32h3v-8h2v8h3v30h39V42h6v11h5V34h5v13h7v8h7v25" />
      {[31, 50].map((x) => (
        <g key={x} transform={'translate(' + x + ' 0)'}>
          <path fill="#344955" d="M0 71V40h2V30h2v-9h2L8 5l2 16h2v9h2v10h2v31z" />
          {[26, 32, 36, 42, 46, 50, 54, 58, 62].map((y) => (
            <path key={y} stroke="#fcd7ac" d={'M6 ' + y + 'h5'} />
          ))}
        </g>
      ))}
      <path fill="#344955" d="M44 44h10v4H44zM0 80V65l20-4 14 7 11-3 13 3 17-9 21 7v14" />
      <path fill="#213740" d="M0 80v-8l17-5 23 8 26-5 30-2v12" />
    </svg>
  );
}
