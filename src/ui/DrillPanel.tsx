import type { Factors } from '../core/types'
import { onLichess } from '../services/explorer'
import { useStore } from '../services/store'
import { OpeningPicker } from './Openings'
import { Choice, More, Switch } from './parts'

export type Mode = 'review' | 'line'

/** The everyday choices first; what makes a position come up more often is one tap further. */
export function DrillPanel({ mode }: { mode: Mode }) {
  const s = useStore()
  const d = s.settings.drill
  const f = d[mode]
  const set = (patch: Partial<Factors>) => void s.saveDrill({ [mode]: { ...f, ...patch } })
  const none = !f.frequency && !f.cost && !f.weakness

  return (
    <div className="settings-panel">
      <fieldset>
        <legend>Practice as</legend>
        <Choice label="Color" value={d.color} set={(color) => void s.saveDrill({ color })}
          options={[['both', 'Both'], ['w', 'White'], ['b', 'Black']]} />
      </fieldset>
      <OpeningPicker key={d.color} color={d.color} titled />

      {mode === 'review' && d.dueOnly && (
        <fieldset>
          <legend>New positions a day</legend>
          {s.lines.length > 0 && <p className="muted small">As many again from your lines.</p>}
          <Choice label="New positions a day" value={String(d.newPerDay)} set={(v) => void s.saveDrill({ newPerDay: Number(v) })}
            options={[['5', '5'], ['10', '10'], ['20', '20'], ['1000', 'No limit']]} />
        </fieldset>
      )}

      {mode === 'line' && (
        <fieldset>
          <legend>Moves per line</legend>
          <Choice label="Line length" value={String(d.lineMoves)} set={(v) => void s.saveDrill({ lineMoves: Number(v) })}
            options={['6', '8', '10', '12', '15', '20'].map((n) => [n, n])} />
        </fieldset>
      )}

      <Opponents review={mode === 'review'} />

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
              <Switch label="Keep going with Stockfish" on={d.keepGoing} hint="Once nobody's games go further"
                set={(keepGoing) => void s.saveDrill({ keepGoing })} />
            )}
          </fieldset>
        </div>
      </More>
    </div>
  )
}

/** Whose games the replies come from, and the rating of yours that decides it. */
function Opponents({ review }: { review: boolean }) {
  const s = useStore()
  const { rating } = s
  return (
    <fieldset className="opponents">
      <legend>Opponents</legend>
      <p>
        <span>Your rating</span> <strong>{rating ? rating.value : 'Not known'}</strong>
        <span>{s.publicReady ? 'They play like' : 'They would play like'}</span> <strong>{s.publicBand} on Lichess</strong>
      </p>
      <p className="muted small">
        {rating ? `Your average on Chess.com over your last ${rating.games === 1 ? 'game' : `${rating.games} games`}. That is very roughly ${onLichess(rating.value)} on Lichess.` : 'None of your games has a rating, so this assumes 1200.'}
        {!s.publicReady ? ' Until you connect Lichess in Settings, this goes by your own games.' : review ? ' This decides how often you face a position.' : ''}
      </p>
      {s.publicNotice && <p className="muted small">{s.publicNotice}</p>}
    </fieldset>
  )
}
