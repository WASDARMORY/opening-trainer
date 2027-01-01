import type { LineGroup } from '../core/lines'
import { numbered } from '../core/position'
import type { Spot } from './App'
import { Icon } from './Icon'
import { plural } from './parts'

export const spotOf = (g: LineGroup): Spot => ({ color: g.color, sans: g.lead })

/** The openings you have lines in, to pick what to practice. */
export function LineTiles({ groups, practice, mix }: { groups: LineGroup[]; practice: (from: Spot[]) => void; /** Offer all of them together too. */ mix?: boolean }) {
  return (
    <div className="menu">
      {mix && groups.length > 1 && (
        <button className="tile-button" onClick={() => practice(groups.map(spotOf))}>
          <span><strong>All my lines</strong><span className="muted small">A different opening each time</span></span>
          <Icon name="forward" />
        </button>
      )}
      {groups.map((g) => (
        <button key={g.color + g.lead.join() + g.opening} className="tile-button" onClick={() => practice([spotOf(g)])}>
          <span><strong>{g.opening}</strong><span className="muted small">{[`As ${g.color === 'w' ? 'White' : 'Black'}`, numbered(g.lead, 0)].filter(Boolean).join(' · ')}</span></span>
          <span className="muted small">{plural(g.lines.length, 'line')}</span>
          <Icon name="forward" />
        </button>
      ))}
    </div>
  )
}
