import { familyOf } from '../core/position'
import type { Factors } from '../core/types'
import { useStore } from '../services/store'
import { Choice, More, Switch } from './parts'

export type Mode = 'review' | 'line'

/** The everyday choices first; what makes a position come up more often is one tap further. */
export function DrillPanel({ mode }: { mode: Mode }) {
  const s = useStore()
  const d = s.settings.drill
  const f = d[mode]
  const set = (patch: Partial<Factors>) => void s.saveDrill({ [mode]: { ...f, ...patch } })
  const families = [...new Set(s.items().map((i) => familyOf(i.correction.opening)))].sort()
  const none = !f.frequency && !f.cost && !f.weakness

  return (
    <div className="settings-panel">
      <fieldset>
        <legend>Practice as</legend>
        <Choice label="Color" value={d.color} set={(color) => void s.saveDrill({ color })}
          options={[['both', 'Both'], ['w', 'White'], ['b', 'Black']]} />
        <select aria-label="Opening" value={d.family} onChange={(e) => void s.saveDrill({ family: e.target.value })}>
          <option value="">All openings</option>
          {families.map((x) => <option key={x}>{x}</option>)}
        </select>
      </fieldset>

      {mode === 'review' && d.dueOnly && (
        <fieldset>
          <legend>New positions a day</legend>
          <Choice label="New positions a day" value={String(d.newPerDay)} set={(v) => void s.saveDrill({ newPerDay: Number(v) })}
            options={[['5', '5'], ['10', '10'], ['20', '20'], ['1000', 'No limit']]} />
        </fieldset>
      )}

      {mode === 'line' && (
        <fieldset>
          <legend>Moves per line</legend>
          <Choice label="Line length" value={String(d.lineMoves)} set={(v) => void s.saveDrill({ lineMoves: Number(v) })}
            options={['6', '8', '10', '15', '20'].map((n) => [n, n])} />
        </fieldset>
      )}

      <Switch label="Show the eval bar" on={d.evalBar} set={(evalBar) => void s.saveDrill({ evalBar })} />

      <More label="More options">
        <div className="settings-panel">
          <fieldset>
            <legend>{mode === 'review' ? 'Show a position more when' : 'Choose replies by'}</legend>
            <Switch label={mode === 'review' ? 'I face it often' : 'How often I face them'} on={f.frequency}
              set={(frequency) => set({ frequency })} />
            <Switch label={mode === 'review' ? 'My mistake there is costly' : 'Where my mistakes are costly'} on={f.cost}
              set={(cost) => set({ cost })} />
            <Switch label={mode === 'review' ? "I don't know it well" : "Where I'm weakest"} on={f.weakness}
              set={(weakness) => set({ weakness })} />
            {none && <p className="muted small">All off: equally likely.</p>}
            <Switch label="Include rare but costly ones" on={d.keepRare}
              set={(keepRare) => void s.saveDrill({ keepRare })} />
            {mode === 'review' ? (
              <Switch label="Stop when today's are done" on={d.dueOnly} set={(dueOnly) => void s.saveDrill({ dueOnly })} />
            ) : (
              <Switch label="Keep going with Stockfish" on={d.keepGoing} hint="After your games run out"
                set={(keepGoing) => void s.saveDrill({ keepGoing })} />
            )}
          </fieldset>

          <fieldset>
            <legend>{mode === 'review' ? 'Count how often from' : 'Opponent plays from'}</legend>
            {/* One source always stays on. */}
            <Switch label="My games" on={d.ownGames}
              set={(on) => void s.saveDrill({ ownGames: on, publicGames: on ? d.publicGames : true })} />
            <Switch label="Public games" on={d.publicGames}
              hint={s.publicNotice || (s.publicReady ? 'Lichess players near your rating' : 'Needs a Lichess token, in Settings')}
              set={(on) => void s.saveDrill({ publicGames: on, ownGames: on ? d.ownGames : true })} />
            <Switch label="Recent games count more" on={d.recent} disabled={!d.ownGames}
              set={(recent) => void s.saveDrill({ recent })} />
          </fieldset>
        </div>
      </More>
    </div>
  )
}
