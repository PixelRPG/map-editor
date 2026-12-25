/** The line that says what the player got, in a played project: one for each thing, after the talking, and through a door. */

import { describe, expect, it } from '@gjsify/unit'

import { HudStateComponent } from '../components/index.ts'
import { applyItemUpsert } from '../sync/project-operations.ts'
import { GAIN_SLOT } from '../systems/gain-news.system.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open } from './played-project.ts'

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

async function play() {
  const game = await open((maps) => {
    for (const map of Object.values(maps)) map.objectPlacements = []
  })
  for (const item of ITEMS) applyItemUpsert(game.data, item)
  game.data.languages = { default: 'en', others: ['de'] }
  await game.engine.loadMap('room')
  game.engine.setRuntimeMode(true)
  game.frame()
  const { events } = game.engine
  return {
    ...game,
    item: (itemId: string, qty = 1, playerId?: string) =>
      events.emit(EngineEvent.ITEM_PICKED_UP, { itemId, qty, playerId }),
    gold: (amount: number) => events.emit(EngineEvent.GOLD_CHANGE_REQUESTED, { amount }),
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
        '[coin] You got 10 gold',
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
      expect(game.lines(2 * LINE_FRAMES)).toStrictEqual(['[coin] You got 5 gold', 'You got 3 × “Potion”'])
      game.item('potion')
      game.gold(-4)
      game.item('potion', 1, 'somebody else')
      expect(game.lines()).toStrictEqual([])
    })

    await it('waits for a text to be over, and goes through a door', async () => {
      const game = await play()
      game.engine.events.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'A chest!' } as never)
      game.gold(10)
      expect(game.lines(30)).toStrictEqual([])
      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      expect(game.lines()).toStrictEqual(['[coin] You got 10 gold'])
    })

    await it('speaks the language of the run', async () => {
      const game = await play()
      game.engine.setPlayLocale('de')
      game.item('sword')
      game.gold(3)
      expect(game.lines(2 * LINE_FRAMES)).toStrictEqual(['Du nutzt jetzt „Schwert“', '[coin] Du hast 3 Gold bekommen'])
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
