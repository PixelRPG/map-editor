/** A run that goes on from its save on a device that knows nobody any more: those who sat at it sit down again. */

import { describe, expect, it } from '@gjsify/unit'
import { PlayerActorComponent } from '../components/index.ts'
import type { SaveFile } from '../format/save-file.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { SaveLoadFailure } from '../services/save-load.ts'
import { parseSlot } from '../services/save-store.ts'
import { EngineEvent } from '../types/index.ts'
import { until } from '../until.test-data.ts'
import type { Seat } from '../utils/seats.ts'
import { company, KEY_OF } from './play-along-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'

const HALVES: readonly Seat[] = [
  { playerId: 'local', source: { kind: 'keyboard', part: 'left' } },
  { playerId: 'player-2', source: { kind: 'keyboard', part: 'right' } },
]
const WITH_PAD: readonly Seat[] = [
  { playerId: 'local', source: { kind: 'keyboard', part: 'whole' } },
  { playerId: 'player-2', source: { kind: 'gamepad', place: 0, name: 'pad' } },
]

/** Two sat there, the second one had two apples and stood three tiles away. */
async function savedByTwo(): Promise<SaveFile> {
  const { engine, data, frame } = await company(3)
  const texts: string[] = []
  engine.setSaveStore(memorySaves((text) => texts.push(text)))
  engine.setSeats(HALVES)
  frame(3)
  engine.setBagItem('player-2', 'apple', 2)
  engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
  await until(() => texts.length > 0)
  const slot = parseSlot(texts.at(-1) ?? null, data.id)
  if (!slot || !('file' in slot) || !slot.file) throw new Error('there is no save')
  Object.assign(slot.file.record.players['player-2'], { tileX: 2, tileY: 5 })
  return slot.file
}

/** The next start of the app: the editor is open, and nobody sits there. */
async function nextStart() {
  const game = await company(3)
  const { engine, frame, find } = game
  engine.setRuntimeMode(false)
  frame(2)
  expect(engine.seats).toStrictEqual([])
  return {
    ...game,
    async goOn(file: SaveFile, seats?: readonly Seat[]) {
      const why = await engine.loadSave(file, 'auto', seats && { company: seats })
      game.onThisClock()
      game.look()
      return why
    },
    tileOf: (playerId: string) => {
      const at = find(playerId)?.get(PlayerActorComponent)
      return at ? [at.lastTileX, at.lastTileY] : null
    },
    bagOf: (playerId: string) => engine.getRuntimeSnapshot()?.players[playerId]?.bag,
  }
}

export default async () => {
  await describe('a save that goes on with those who sat at the device', async () => {
    if (!DOM_AVAILABLE) return

    await it('has each at once where they were, with their hands and their things', async () => {
      const file = await savedByTwo()
      const game = await nextStart()
      expect(await game.goOn(file, HALVES)).toBe(null)
      expect([game.pageId(), game.seats()]).toStrictEqual([null, ['local left', 'player-2 right']])
      expect([game.tileOf('player-2'), game.bagOf('player-2')]).toStrictEqual([[2, 5], { apple: 2 }])
      game.held.add(KEY_OF.up)
      const went = game.went()
      expect(Object.keys(went)).toStrictEqual(['local', 'player-2'])
      expect([went.local, went['player-2']].filter(([x, y]) => x !== 0 || y !== 0).length).toBe(1)
    })

    await it('asks who plays along while the gamepad of one is missing, and they get their things back', async () => {
      const file = await savedByTwo()
      const game = await nextStart()
      expect(await game.goOn(file, WITH_PAD)).toBe(null)
      expect([game.pageId(), game.seats()]).toStrictEqual(['come-in', []])
      game.press(0, 'ok')
      game.press('keys', 'ok')
      game.frame(3)
      expect(game.seats()).toStrictEqual(['local whole', 'player-2 pad 0'])
      expect([game.bagOf('local'), game.bagOf('player-2')]).toStrictEqual([{}, { apple: 2 }])
    })

    await it('leaves a friend at another device who they were', async () => {
      const file = await savedByTwo()
      const game = await nextStart()
      const seats = HALVES.map((seat, i) => (i === 0 ? seat : { ...seat, playerId: 'player-3' }))
      expect(await game.goOn(file, seats)).toBe(null)
      const { together } = game.engine
      expect(together.waitFor({ place: 1, playerId: 'player-2', name: 'Fox', silentMs: 0 })).toBe(true)
      game.frame(3)
      expect(together.playerAt(1)).toBe('player-2')
      expect(game.seats().slice(0, 2)).toStrictEqual(['local left', 'player-3 right'])
      expect(game.bagOf('player-2')).toStrictEqual({ apple: 2 })
    })

    await it('seats nobody without a word of them, and nobody when it does not load', async () => {
      const file = await savedByTwo()
      const game = await nextStart()
      expect(await game.goOn({ ...file, projectId: 'another' }, HALVES)).toBe(SaveLoadFailure.OtherGame)
      expect(game.seats()).toStrictEqual([])
      const { goToScene } = game.engine.excalibur
      const fails = async (seats: readonly Seat[]) => {
        game.engine.excalibur.goToScene = async () => {
          throw new Error('no picture')
        }
        expect(await game.goOn(file, seats)).toBe(SaveLoadFailure.Failed)
        game.engine.excalibur.goToScene = goToScene
        return [game.pageId(), game.seats()]
      }
      expect(await fails(HALVES)).toStrictEqual([null, []])
      // The run that is on goes on, and is not asked about the one that did not begin.
      game.engine.setRuntimeMode(true)
      expect(await fails(WITH_PAD)).toStrictEqual([null, []])
      game.engine.setRuntimeMode(false)
      expect(await game.goOn(file)).toBe(null)
      expect([game.pageId(), game.seats()]).toStrictEqual([null, []])
    })
  })
}
