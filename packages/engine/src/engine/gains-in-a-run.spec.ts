/** The line that says what the player got, in a played project: one for each thing, after the talking, and through a door. */

import { describe, expect, it } from '@gjsify/unit'
import { vec } from 'excalibur'

import { HudStateComponent } from '../components/index.ts'
import { applyItemUpsert } from '../sync/project-operations.ts'
import { GAIN_SLOT } from '../systems/gain-news.system.ts'
import type { EntityDefinition } from '../types/data/EntityDefinition.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'

const LINE_FRAMES = 220
const ITEMS: ItemDefinition[] = [
  {
    id: 'sword',
    name: { en: 'Sword', de: 'Schwert' },
    kind: 'gear',
    slot: 'hand',
    modifiers: { attack: 1 },
  },
  { id: 'potion', name: 'Potion', kind: 'thing', stack: 3 },
]

/** Gates in a room of 40 tiles, of which six are seen: open while `count` is that number. */
const gateFor = (id: string, count: number): EntityDefinition => ({
  id,
  name: id,
  components: [{ type: 'collision' }],
  states: [
    { id: 'open', when: { flag: 'count', equals: count }, components: [{ type: 'collision', blocking: false }] },
  ],
})
/** Without a hero the camera rests over the middle of the room. */
const MIDDLE = 20
const FAR = 30

async function play(gates: Readonly<Record<string, number>> = {}) {
  const game = await open((maps) => {
    for (const map of Object.values(maps)) map.objectPlacements = []
    maps.room.columns = 40
    maps.room.objectPlacements = Object.entries(gates).map(([id, tileX]) => place(id, tileX))
  })
  game.data.entityLibrary = [
    ...(game.data.entityLibrary ?? []),
    ...Object.keys(gates).map((id, i) => gateFor(id, i + 1)),
  ]
  for (const item of ITEMS) applyItemUpsert(game.data, item)
  game.data.languages = { default: 'en', others: ['de'] }
  await game.engine.loadMap('room')
  game.engine.setRuntimeMode(true)
  game.frame()
  const { events } = game.engine
  return {
    ...game,
    item: (itemId: string, qty = 1, playerId?: string) =>
      game.engine.mapEvents?.emit(EngineEvent.ITEM_PICKED_UP, { itemId, qty, playerId }),
    count: (value: number) => events.emit(EngineEvent.FLAG_SET, { flag: 'count', value }),
    look: (tileX: number) => {
      game.scene().camera.pos = vec(tileX * 16, 8)
    },
    gold: (amount: number) => game.engine.mapEvents?.emit(EngineEvent.GOLD_CHANGE_REQUESTED, { amount }),
    /** Each line there was, one after the other, with the icon before it. */
    lines(frames = LINE_FRAMES) {
      const seen: string[] = []
      for (let i = 0; i < frames; i++) {
        game.frame()
        const value = SessionState.get(game.scene(), HudStateComponent)?.values.get(GAIN_SLOT)
        if (!value || typeof value !== 'object' || !('text' in value)) continue
        const now = value.icon ? `[${value.icon}] ${value.text}` : value.text
        if (now !== seen.at(-1)) seen.push(now)
      }
      return seen
    },
  }
}

export default async () => {
  await describe('the line about what the player got', async () => {
    if (!DOM_AVAILABLE) return

    await it('names a thing, gold with its coin, and gear that is in use at once', async () => {
      const game = await play()
      game.item('potion')
      game.gold(10)
      game.item('sword')
      expect(game.lines(2 * LINE_FRAMES)).toStrictEqual([
        'You got “Potion”',
        '[coin] You got 10 coins',
        'Now using “Sword”',
      ])
      expect(game.lines()).toStrictEqual([])
    })

    await it('adds up what comes in a row, and tells only what fits the bag', async () => {
      const game = await play()
      game.gold(2)
      game.item('potion', 2)
      game.gold(3)
      game.item('potion', 5)
      expect(game.lines(2 * LINE_FRAMES)).toStrictEqual(['[coin] You got 5 coins', 'You got 3 × “Potion”'])
      game.item('potion')
      game.gold(-4)
      game.item('potion', 1, 'somebody else')
      expect(game.lines()).toStrictEqual([])
    })

    await it('waits for a text to be over, and goes through a door', async () => {
      const game = await play()
      game.engine.mapEvents?.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'A chest!' } as never)
      game.gold(10)
      expect(game.lines(30)).toStrictEqual([])
      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      expect(game.lines()).toStrictEqual(['[coin] You got 10 coins'])
    })

    await it('speaks the language of the run', async () => {
      const game = await play()
      game.engine.setPlayLocale('de')
      game.item('sword')
      game.gold(3)
      expect(game.lines(2 * LINE_FRAMES)).toStrictEqual([
        'Du nutzt jetzt „Schwert“',
        '[coin] Du hast 3 Münzen bekommen',
      ])
    })

    await it('says it once when a gate opens where nobody sees it', async () => {
      const game = await play({ far: FAR, farther: FAR + 5, near: MIDDLE })
      game.count(1)
      expect(game.lines()).toStrictEqual(['Something opened somewhere'])
      // Shut again, which is no news, and another one open.
      game.count(2)
      expect(game.lines()).toStrictEqual(['Something opened somewhere'])
      game.count(3)
      expect(game.lines()).toStrictEqual([])
    })

    await it('says nothing of a gate a scene has shown, nor of one that was open before', async () => {
      const game = await play({ far: FAR })
      game.engine.mapEvents?.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Click!' } as never)
      game.count(1)
      game.frame(5)
      game.look(FAR)
      game.frame(5)
      game.look(MIDDLE)
      game.engine.mapEvents?.emit(EngineEvent.DIALOGUE_CLOSED, {})
      expect(game.lines()).toStrictEqual([])
      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      await game.engine.loadMap('room', { keepRuntimeMode: true })
      expect(game.lines()).toStrictEqual([])
    })

    await it('is gone with the run', async () => {
      const game = await play()
      game.gold(10)
      game.frame(30)
      game.engine.setRuntimeMode(false)
      game.engine.setRuntimeMode(true)
      expect(game.lines()).toStrictEqual([])
    })
  })
}
