/**
 * What somebody does with a map in the first minute, done to the built app and
 * read back from the file on the disk: paint, undo, redo, leave and come back,
 * play and stop. `null` when all of it held, else what did not.
 */
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { control, openScene, sleep, waitFor } from './control.mjs'

const STEP_MS = 15_000
/** Not the ground of the new map (5) nor what the check before filled it with. */
const PAINTED = { x: 3, y: 2, sprite: 9 }
const AGAIN = { x: 4, y: 2, sprite: 9 }
/** Not beside the others: moved by one tile they would look the same. */
const LAST = { x: 3, y: 5, sprite: 9 }

const action = (label, name, value = "''") => control(label, 'ActivateAction', 'win', name, value)

/** The map with this id as it lies on the disk. */
async function savedMap(game, id) {
  for (const file of await readdir(join(game, 'maps'))) {
    if (!file.endsWith('.json')) continue
    // Half a file is read again by the next look.
    const map = JSON.parse(await readFile(join(game, 'maps', file), 'utf8').catch(() => 'null'))
    if (map?.id === id) return map
  }
  return null
}

const tilesAt = (map, { x, y }) =>
  JSON.stringify((map?.layers ?? []).flatMap((layer) => layer.sprites.filter((tile) => tile.x === x && tile.y === y)))

/** The app writes a moment after an edit; asking for the map makes it write now. */
async function untilSaved(label, game, id, is) {
  const end = Date.now() + STEP_MS
  for (;;) {
    await control(label, 'GetMapData', id)
    const map = await savedMap(game, id).catch(() => null)
    if (map && is(map)) return map
    if (Date.now() > end) return null
    await sleep(100)
  }
}

export async function editingVerdict(label, game, id, isOpen) {
  const layer = (await waitFor(label, isOpen, STEP_MS))?.activeLayer
  const before = tilesAt(await untilSaved(label, game, id, () => true), PAINTED)
  const isPainted = (map) => tilesAt(map, PAINTED) !== before

  const paint = ({ x, y, sprite }) => control(label, 'PaintTile', layer, `${x}`, `${y}`, `${sprite}`)
  const answer = await paint(PAINTED)
  if (!answer.stdout.includes('true')) return `PaintTile answered ${answer.stdout.trim() || 'nothing'}`
  const painted = await untilSaved(label, game, id, isPainted)
  if (!painted) return 'a painted tile is not in the file of the map'
  const stroke = tilesAt(painted, PAINTED)

  // The way of the assistant. That of the buttons and keys: `application-window.probe.spec.ts`.
  await action(label, 'undo')
  if (!(await untilSaved(label, game, id, (map) => tilesAt(map, PAINTED) === before)))
    return 'after Undo the painted tile is still in the file of the map'
  await action(label, 'redo')
  if (!(await untilSaved(label, game, id, (map) => tilesAt(map, PAINTED) === stroke)))
    return 'after Redo the tile is not in the file of the map'

  await action(label, 'back-to-atlas')
  const left = await waitFor(label, (s) => s.view !== 'map', STEP_MS)
  if (left?.view === 'map') return 'the way back to the world does not leave the map'
  await openScene(label, id)
  if (!isOpen(await waitFor(label, isOpen, STEP_MS))) return 'the map does not open a second time'
  if (!(await paint(AGAIN)).stdout.includes('true')) return 'nothing can be painted on the map one came back to'
  const both = await untilSaved(label, game, id, (map) => tilesAt(map, AGAIN) !== tilesAt(painted, AGAIN))
  if (!both) return 'what is painted after coming back is not in the file of the map'
  if (tilesAt(both, PAINTED) !== stroke) return 'the first tile is gone after leaving the map and coming back'

  await control(label, 'ChangeActionState', 'win', 'play', 'true')
  const isRunning = (s) => Boolean(s?.isPlaying && s.runtime?.playerTile)
  if (!isRunning(await waitFor(label, isRunning, STEP_MS))) return 'Play begins no run with a hero in it'
  await control(label, 'ChangeActionState', 'win', 'play', 'false')
  const isStopped = (s) => isOpen(s) && !s.isPlaying
  if (!isStopped(await waitFor(label, isStopped, STEP_MS))) return 'Stop does not lead back to the map'
  const after = await untilSaved(label, game, id, () => true)
  if (JSON.stringify(after?.layers) !== JSON.stringify(both.layers)) return 'a test run changed the map'
  return null
}

/** Paints one more tile and answers at once, before the app has written it; `quit` must. */
export async function lastStroke(label, game, id, quit) {
  const before = await savedMap(game, id)
  await control(label, 'PaintTile', '', `${LAST.x}`, `${LAST.y}`, `${LAST.sprite}`)
  await quit()
  const map = await savedMap(game, id)
  return {
    why: tilesAt(map, LAST) === tilesAt(before, LAST) ? 'what was painted right before Quit is not saved' : null,
    /** Why the map is another one once the app was started again, or `null`. */
    async kept() {
      const again = await untilSaved(label, game, id, () => true)
      return JSON.stringify(again?.layers) === JSON.stringify(map.layers)
        ? null
        : 'the map is not the same after closing the app and opening it again'
    },
  }
}
