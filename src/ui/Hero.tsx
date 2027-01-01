import type { ReactNode } from 'react'

/** A chessboard running off towards the horizon. */
const FLOOR =
  'M180 91L195 91L42 104L18 104zM210 91L225 91L90 104L66 104zM240 91L255 91L138 104L114 104zM270 91L285 91L186 104L162 104zM300 91L315 91L234 104L210 104zM330 91L345 91L282 104L258 104zM360 91L375 91L330 104L306 104zM390 91L405 91L378 104L354 104zM420 91L435 91L426 104L402 104zM450 91L465 91L474 104L450 104zM480 91L495 91L522 104L498 104zM510 91L525 91L570 104L546 104zM540 91L555 91L618 104L594 104zM570 91L585 91L666 104L642 104zM600 91L615 91L714 104L690 104zM630 91L645 91L762 104L738 104zM42 104L66 104L-114 119L-149 119zM90 104L114 104L-44 119L-79 119zM138 104L162 104L27 119L-8 119zM186 104L210 104L98 119L62 119zM234 104L258 104L168 119L133 119zM282 104L306 104L238 119L203 119zM330 104L354 104L309 119L274 119zM378 104L402 104L380 119L344 119zM426 104L450 104L450 119L415 119zM474 104L498 104L520 119L485 119zM522 104L546 104L591 119L556 119zM570 104L594 104L662 119L626 119zM618 104L642 104L732 119L697 119zM27 119L62 119L-111 141L-162 141zM98 119L133 119L-9 141L-60 141zM168 119L203 119L93 141L42 141zM238 119L274 119L195 141L144 141zM309 119L344 119L297 141L246 141zM380 119L415 119L399 141L348 141zM450 119L485 119L501 141L450 141zM520 119L556 119L603 141L552 141zM591 119L626 119L705 141L654 141zM-9 141L42 141L-138 173L-212 173zM93 141L144 141L9 173L-64 173zM195 141L246 141L156 173L82 173zM297 141L348 141L303 173L230 173zM399 141L450 141L450 173L376 173zM501 141L552 141L597 173L524 173zM603 141L654 141L744 173L670 173zM9 173L82 173L-75 217L-180 217zM156 173L230 173L135 217L30 217zM303 173L376 173L345 217L240 217zM450 173L524 173L555 217L450 217zM597 173L670 173L765 217L660 217zM-75 217L30 217L-150 280L-300 280zM135 217L240 217L150 280L0 280zM345 217L450 217L450 280L300 280zM555 217L660 217L750 280L600 280z'
const BASE = 'M-52-26h104a8 8 0 0 1 8 8v10a8 8 0 0 1-8 8h-104a8 8 0 0 1-8-8v-10a8 8 0 0 1 8-8z'
const PAWN = 'M0-150a31 31 0 0 1 19 55h9a8 8 0 0 1 0 16h-9c2 24 11 41 26 55h-90c15-14 24-31 26-55h-9a8 8 0 0 1 0-16h9a31 31 0 0 1 19-55z'
const BISHOP = 'M0-196a10 10 0 0 1 7 17c18 14 30 32 30 50c0 14-7 24-17 31h6a8 8 0 0 1 0 16h-8c2 22 10 40 24 58h-84c14-18 22-36 24-58h-8a8 8 0 0 1 0-16h6c-10-7-17-17-17-31c0-18 12-36 30-50a10 10 0 0 1 7-17z'
const KNIGHT = 'M-42-24C-40-64-14-78-12-104C-22-98-30-92-38-90C-50-86-60-96-56-106C-50-124-40-136-34-150C-30-160-22-166-12-170L-10-186C-9-190-4-191-1-188L12-174C40-166 52-136 50-100C49-70 42-52 44-24Z'

/** The banner on the main menu: the same pawn and board as the app's icon. */
export const Hero = ({ children }: { children: ReactNode }) => (
  <header className="hero">
    <svg viewBox="0 0 640 280" preserveAspectRatio="xMaxYMax meet" aria-hidden="true">
      <defs>
        <linearGradient id="hero-fade">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset=".75" stopColor="#fff" />
        </linearGradient>
        <mask id="hero-mask"><rect width="640" height="280" fill="url(#hero-fade)" /></mask>
      </defs>
      <path d={FLOOR} className="hero-floor" mask="url(#hero-mask)" />
      <g className="hero-far" transform="translate(404 206) scale(.56)"><path d={BISHOP} /><path d={BASE} /></g>
      <g className="hero-near" transform="translate(574 226) scale(.68)"><path d={KNIGHT} /><path d={BASE} /></g>
      <g className="hero-front" transform="translate(484 258) scale(.98)"><path d={PAWN} /><path d={BASE} /></g>
    </svg>
    {children}
  </header>
)

/** A small picture for screens with nothing to do on them. A tick marks the ones you have finished. */
export const Scene = ({ done }: { done?: boolean }) => (
  <svg className="scene" viewBox="0 0 176 116" aria-hidden="true">
    <rect width="168" height="108" y="2" rx="16" className="scene-back" />
    <path className="hero-floor" d="M0 78L28 62H62L48 78zM92 78L84 62H112L132 78zM48 78H92L96 110H30zM132 78L168 104V78zM62 62L72 50H94L84 62zM112 62L122 50H146L168 62z" />
    <g className="hero-far" transform="translate(50 86) scale(.34)"><path d={BISHOP} /><path d={BASE} /></g>
    <g className="hero-near" transform="translate(122 88) scale(.38)"><path d={KNIGHT} /><path d={BASE} /></g>
    <g className="hero-front" transform="translate(86 98) scale(.5)"><path d={PAWN} /><path d={BASE} /></g>
    {done && <g className="scene-tick"><circle cx="156" cy="96" r="17" /><path d="M148.5 96.5l5.5 5.5 10-11" /></g>}
  </svg>
)
