import type { LineGroup } from '../core/lines'
import { numbered } from '../core/position'
import type { Spot } from './App'
import { Icon } from './Icon'
import { MiniBoard } from './MiniBoard'
import { plural } from './parts'

export const spotOf = (g: LineGroup): Spot => ({ color: g.color, sans: g.lead })

/** An opening as a picture of its position, to tap. */
export function OpeningTile({ name, sans, color, note, pick }: Spot & { name: string; note?: string; pick: () => void }) {
  return (
    <button className="opening-tile" aria-label={[name, numbered(sans, 0), note].filter(Boolean).join(' ')} onClick={pick}>
      <MiniBoard sans={sans} color={color} />
      <strong>{name}</strong>
      {note && <span className="muted small">{note}</span>}
    </button>
  )
}

/** The openings you have lines in, to pick what to practice. */
export function LineTiles({ groups, practice }: { groups: LineGroup[]; practice: (from: Spot[]) => void }) {
  return (
    <div className="menu">
      {groups.length > 1 && (
        <button className="tile-button" onClick={() => practice(groups.map(spotOf))}>
          <span><strong>All my lines</strong><span className="muted small">A different opening each time</span></span>
          <Icon name="forward" />
        </button>
      )}
      <div className="opening-tiles">
        {groups.map((g) => (
          <OpeningTile key={g.color + g.lead.join() + g.opening} name={g.opening} {...spotOf(g)} pick={() => practice([spotOf(g)])}
            note={`${g.color === 'w' ? 'White' : 'Black'} · ${plural(g.lines.length, 'line')}`} />
        ))}
      </div>
    </div>
  )
}
