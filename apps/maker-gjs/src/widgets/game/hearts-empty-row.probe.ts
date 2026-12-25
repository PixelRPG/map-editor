/** The widget half of `hearts-empty-row.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type { HeartsEmpty } from '../../services/game-rules-model.ts'
import { HeartsEmptyRow } from './hearts-empty-row.ts'

export { hasDisplay } from '../display.probe.ts'

/** Pick each of `picks` (the place in the list) on a row that shows `current`. */
export function pickOnRow(current: HeartsEmpty, picks: readonly number[]) {
  const chosen: HeartsEmpty[] = []
  const heartsRow = new HeartsEmptyRow((choice) => chosen.push(choice))
  heartsRow.show(current)
  const row = heartsRow.widget
  const shown = row.get_selected()
  for (const place of picks) row.set_selected(place)
  return { shown, chosen, title: row.get_title() }
}
