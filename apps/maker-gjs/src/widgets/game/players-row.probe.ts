/** The widget half of `players-row.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import { PlayersRow } from './players-row.ts'

export { hasDisplay } from '../display.probe.ts'

/** Pick each of `picks` (the place in the list) on a row that shows `most`. */
export function pickPlayers(most: number, picks: readonly number[]) {
  const chosen: number[] = []
  const playersRow = new PlayersRow((players) => chosen.push(players))
  playersRow.show(most)
  const row = playersRow.widget
  const shown = row.get_selected()
  for (const place of picks) row.set_selected(place)
  return { shown, chosen }
}
