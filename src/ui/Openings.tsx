import { useState } from 'react'
import { colorsIn, pickedFor, playedOpenings } from '../core/model'
import type { Color } from '../core/types'
import { useStore } from '../services/store'
import { plural, Switch } from './parts'

/** How many openings to list for each color before "Show all". */
const SHORT = 5

/** Names the picked openings, or counts them when there are many. */
export const listPicked = (picked: string[]) => (picked.length > 2 ? `${picked.length} openings` : picked.join(' or '))

/** Turns openings on to play only those, each with the color you play it as. */
export function OpeningPicker({ color = 'both', titled }: { color?: Color | 'both'; titled?: boolean }) {
  const s = useStore()
  const { openings } = s.settings.drill
  const [all, setAll] = useState(false)
  // Those already on stay listed while you change them.
  const [before] = useState(openings)
  const scope = { color, openings }
  const colors: Color[] = color === 'both' ? ['w', 'b'] : [color]
  const on = colors.flatMap((c) => pickedFor(scope, c))
  const only = colorsIn(scope)

  const lists = colors.map((c) => {
    const played = playedOpenings(s.activeGames, c)
    const gone = before.filter((o) => o[0] === c && !played.some((p) => p.family === o.slice(2))).map((o) => ({ family: o.slice(2), games: 0 }))
    const full = [...played, ...gone]
    return { c, full, shown: full.filter((p, n) => all || n < SHORT || before.includes(`${c}|${p.family}`)) }
  })
  const hidden = lists.some((l) => l.shown.length < l.full.length)

  if (!lists.some((l) => l.full.length)) return null
  return (
    <div className="openings">
      <div className="openings-head">
        {titled && <strong>Openings</strong>}
        {on.length > 0 && <button className="quiet" onClick={() => void s.saveDrill({ openings: openings.filter((o) => !colors.includes(o[0] as Color)) })}>Play all</button>}
        <p className={titled ? 'muted small under' : 'muted small'}>
          {on.length ? `Playing only ${plural(on.length, 'opening')}${colors.length > only.length ? `, as ${only[0] === 'w' ? 'White' : 'Black'}` : ''}` : 'Playing all. Turn some on to play only those.'}
        </p>
      </div>
      {lists.map(({ c, shown }) => shown.length > 0 && (
        <fieldset key={c}>
          <legend>As {c === 'w' ? 'White' : 'Black'}</legend>
          {shown.map(({ family, games }) => {
            const id = `${c}|${family}`
            return (
              <Switch key={id} label={family} hint={plural(games, 'game')} on={openings.includes(id)}
                set={(yes) => void s.saveDrill({ openings: yes ? [...openings, id] : openings.filter((o) => o !== id) })} />
            )
          })}
        </fieldset>
      ))}
      {hidden && <button onClick={() => setAll(true)}>Show all openings</button>}
    </div>
  )
}
