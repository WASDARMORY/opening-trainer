const PATHS = {
  Home: 'M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-6h4v6',
  Drill: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 12h.01',
  Mistakes: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M9 9l6 6M15 9l-6 6',
  Repertoire: 'M6 4v16M6 8h6a4 4 0 0 1 4 4v1M6 4h.01M13 11l3 3 3-3M16 20h.01',
  Progress: 'M5 20v-7M12 20V5M19 20v-11',
  Games: 'M4 6h16M4 12h16M4 18h10',
  Settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M5.6 18.4l2.2-2.2M16.2 7.8l2.2-2.2',
  back: 'M15 5l-7 7 7 7',
  forward: 'M9 5l7 7-7 7',
  reset: 'M4 5v5h5M4.6 10A8 8 0 1 1 4 13',
  flip: 'M8 20V4M4 8l4-4 4 4M16 4v16M12 16l4 4 4-4',
  options: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  pin: 'M9 4h6M10 4v6l-3 4h10l-3-4V4M12 14v6',
  close: 'M6 6l12 12M18 6L6 18',
  pause: 'M9 6v12M15 6v12',
  play: 'M8 5.5v13l10.5-6.5z',
} as const

export type IconName = keyof typeof PATHS

export const Icon = ({ name }: { name: IconName }) => (
  <svg className="icon" viewBox="0 0 24 24" fill={name === 'play' ? 'currentColor' : 'none'} stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
)

export const IconButton = (p: { icon: IconName; label: string; onClick: () => void; disabled?: boolean; pressed?: boolean; className?: string }) => (
  <button className={`icon-button ${p.className ?? ''}`} aria-label={p.label} aria-pressed={p.pressed} title={p.label} disabled={p.disabled} onClick={p.onClick}>
    <Icon name={p.icon} />
  </button>
)
