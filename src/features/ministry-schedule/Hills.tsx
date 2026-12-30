export function Hills() {
  return (
    <svg viewBox="0 0 680 200" width="680" height="200" aria-hidden="true" fill="none">
      <circle cx="466" cy="92" r="62" fill="#ffdc91"/>
      <path d="M243 76q7-13 23-10 12-25 31-9 8 5 9 13 16-2 21 6zm302-26q8-10 19-7 9-22 27-8 6 3 8 10 12-2 20 5z" fill="#fffefa"/>
      <path d="M111 200Q246 74 367 109T577 92T693 74V200" fill="#e3e5cc"/>
      <path d="M183 200q77-64 170-64t181-18q98-28 163-7v89" fill="#bacfbc"/>
      <path d="M94 200q112-92 234-56t221 8q82-26 150-9v57" fill="#8eb3a0"/>
      <g stroke="#745746" strokeWidth="3" strokeLinecap="round">
        <path d="M440 43v25m-8-17h16"/>
        <path d="M335 50q6-1 10 5 3-7 9-8m12-12q5-1 8 3 2-6 7-6m-114 61q5-2 9 3 1-6 7-7" strokeWidth="2"/>
      </g>
      <path d="M421 114v-28l19-21 19 21v28" fill="#fff9e9"/>
      <path d="M416 92l24-30 24 30" stroke="#a55438" strokeWidth="6" strokeLinejoin="round"/>
      <path d="M435 101v-9a5 5 0 0 1 10 0v9" fill="#65786a"/>
      <path d="M392 163v-40l48-27 39 26v41" fill="#fff9e7"/>
      <path d="M475 123h62v40h-62" fill="#f0d7ae"/>
      <path d="M440 96h62l42 32h-66z" fill="#cc7851"/>
      <path d="M385 131l55-36 43 34" stroke="#a65439" strokeWidth="7" strokeLinejoin="round"/>
      <path d="M423 164v-21a11 11 0 0 1 22 0v21" fill="#8f573e"/>
      <path d="M491 151v-13m16 13v-13m16 13v-13" stroke="#8d8266" strokeWidth="6" strokeLinecap="round"/>
      {[356,379,554,580,613,251].map((x,i) => (
        <g key={x} transform={`translate(${x},${i===5?177:164}) scale(${[1.1,.74,.8,1.3,.95,.7][i]})`}>
          <path d="M0-69C-11-68-27-8 0-8S10-69 0-69" fill={i%2 ? '#528579' : '#719477'}/>
          <path d="M0 0v-39m0 21-7-9" stroke="#456a59" strokeWidth="2"/>
        </g>
      ))}
      <path d="M31 200q113-50 240-35t275-12q65-17 140 2v45" fill="#a9be87"/>
      <path d="M429 160q-65 8-99 40h94q-30-21 20-40" fill="#fce7ba"/>
      <path d="M0 200q146-76 350 0m57 0q119-48 285-26v26" fill="#588777"/>
      <path d="M495 200q65-33 139-29t56 29" fill="#3f7067"/>
      {[163,190,204,275,520,546,557,580,649,620].map((x,i) =>
        <circle key={x} cx={x} cy={181+i%3*6} r="2.5" fill={i%2 ? '#f8d476':'#fff6db'}/>)}
    </svg>
  );
}
