/** An action marked "only the first time", in a played project: once for each person on the map, and the save knows. */

import { describe, expect, it } from '@gjsify/unit'
import { Logger } from 'excalibur'
import { memorySaves } from '../services/memory-save-store.ts'
import { applyEntityUpsert, applyFlagUpsert, applyItemUpsert, applyRoutineUpsert } from '../sync/project-operations.ts'
import type { ActionData, EntityDefinition } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const add = (flag: string, once?: boolean): ActionData => ({
  id: 'a',
  type: 'change-counter',
  flag,
  amount: 1,
  ...(once && { once }),
})

/** Two of one kind, who do `actions` whenever the hero comes into the room. */
async function play(...actions: ActionData[]) {
  Logger.getInstance().clearAppenders()
  const game = await open()
  const { engine, data, maps } = game
  applyEntityUpsert(data, {
    id: 'granny',
    name: 'Granny',
    components: [
      { type: 'trigger', on: 'auto' },
      { type: 'actions', actions },
    ],
  } as unknown as EntityDefinition)
  for (const id of ['gifts', 'talks', 'extra'])
    applyFlagUpsert(data, { id, name: id, kind: 'number', initial: 0, scope: 'game' })
  applyItemUpsert(data, { id: 'flower', name: 'Flower', kind: 'thing' })
  applyRoutineUpsert(data, { id: 'again', name: 'Again', actions: [add('extra', true)] })
  maps.room.objectPlacements = [place('g1', 4, 'granny'), place('g2', 5, 'granny')]
  maps.cave.objectPlacements = []
  engine.projectChanged()
  await engine.loadMap('room')
  engine.setSaveStore(memorySaves())
  engine.setRuntimeMode(true)
  game.frame(5)
  return {
    ...game,
    counts() {
      const { gifts, talks, extra } = engine.getRuntimeSnapshot()?.flags ?? {}
      return { gifts, talks, extra }
    },
    flowers: (qty?: number) =>
      qty === undefined
        ? (engine.getRuntimeSnapshot()?.players.local?.bag.flower ?? 0)
        : engine.setBagItem('local', 'flower', qty),
    async comeBack() {
      for (const map of ['cave', 'room']) {
        await engine.loadMap(map, { keepRuntimeMode: true, spawnOverride: { tileX: 0, tileY: 3, facing: 'left' } })
        game.frame(5)
      }
    },
    async save() {
      engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      const content = await engine.saveStore?.read('1')
      if (!content || !('file' in content)) throw new Error('nothing was saved')
      return content.file
    },
  }
}

export default async () => {
  await describe('an action that is only for the first time', async () => {
    if (!DOM_AVAILABLE) return

    await it('happens once for each person, and what stands around it every time', async () => {
      const game = await play(
        add('gifts', true),
        { ...add('talks'), id: 'b' },
        { id: 'c', type: 'call-routine', routineId: 'again' },
      )
      // The routine's step has the id of the gift, and is counted for itself.
      expect(game.counts()).toStrictEqual({ gifts: 2, talks: 2, extra: 2 })
      await game.comeBack()
      expect(game.counts()).toStrictEqual({ gifts: 2, talks: 4, extra: 2 })
    })

    await it('is in the save, and starts anew with a new game', async () => {
      const game = await play(add('gifts', true))
      const file = await game.save()
      expect(file.record.world.doneOnce).toStrictEqual(['g1/a', 'g2/a'])
      expect(await game.engine.newGame()).toBe(true)
      game.frame(5)
      expect(game.counts().gifts).toBe(2)
      expect(await game.engine.loadSave(file)).toBe(null)
      game.frame(5)
      await game.comeBack()
      expect(game.counts().gifts).toBe(2)
    })

    /** Asks for a flower and takes it: "Then" counts a talk, "Otherwise" an extra. */
    const wantsFlower = (once?: boolean): ActionData => ({
      id: 'if',
      type: 'if',
      condition: { type: 'has-item', itemId: 'flower' },
      // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
      then: [
        { id: 'take', type: 'take-item', itemId: 'flower', ...(once && { once }) },
        { ...add('gifts', true), id: 'gift' },
        { ...add('talks'), id: 'thanks' },
      ],
      otherwise: [{ ...add('extra'), id: 'ask' }],
    })

    await it('is asked for no more once it was handed over, and the save knows', async () => {
      const game = await play(wantsFlower(true))
      expect(game.counts()).toStrictEqual({ gifts: 0, talks: 0, extra: 2 })
      // One for the first of the two; each of them remembers for itself.
      game.flowers(1)
      await game.comeBack()
      expect([game.counts(), game.flowers()]).toStrictEqual([{ gifts: 1, talks: 1, extra: 3 }, 0])
      const file = await game.save()
      // Another flower stays with the hero as far as the first is concerned.
      game.flowers(2)
      await game.comeBack()
      expect([game.counts(), game.flowers()]).toStrictEqual([{ gifts: 2, talks: 3, extra: 3 }, 1])
      await game.engine.loadSave(file)
      game.frame(5)
      await game.comeBack()
      expect(game.counts()).toStrictEqual({ gifts: 1, talks: 2, extra: 4 })
    })

    await it('is asked for every time without the mark, as in a game from before', async () => {
      const game = await play(wantsFlower())
      game.flowers(2)
      await game.comeBack()
      await game.comeBack()
      expect([game.counts(), game.flowers()]).toStrictEqual([{ gifts: 2, talks: 2, extra: 4 }, 0])
    })

    await it('leaves a list without the mark as it was, in the run and in the save', async () => {
      const game = await play(add('gifts'))
      await game.comeBack()
      expect(game.counts().gifts).toBe(4)
      expect('doneOnce' in (await game.save()).record.world).toBe(false)
    })
  })
}
