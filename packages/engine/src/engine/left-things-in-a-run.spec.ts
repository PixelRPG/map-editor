/** Somebody stops playing and leaves their things to whoever plays on. Really played, so it needs a canvas. */

import { describe, expect, it } from '@gjsify/unit'
import { EquippedHandComponent, SitsOutComponent, StatsRuntimeComponent } from '../components/index.ts'
import type { SaveFile } from '../format/save-file.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { AWAY_MS } from '../play-line/run-leader.ts'
import { heroOf } from '../services/heroes.ts'
import { PLAYER_NEWS_SLOT } from '../systems/player-news.system.ts'
import { GAIN_SLOT } from '../systems/gain-news.system.ts'
import { HudStateComponent } from '../components/index.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { company } from './play-along-rig.ts'
import { play, SECOND, THIRD } from './seated-rig.ts'
import { lineIn } from './talk-rig.ts'
import { GUEST, playTwo } from './two-devices-rig.ts'
import { ME } from './two-heroes-rig.ts'

const ARMOUR: ItemDefinition = { id: 'armour', name: 'Armour', kind: 'gear', slot: 'body', modifiers: { maxHp: 3 } }
type Played = Awaited<ReturnType<typeof play>>

const inHand = (game: Played, playerId: string) => game.heroOf(playerId).get(EquippedHandComponent)?.itemId
const purse = (game: Pick<Played, 'player'>, playerId: string) => {
  const player = game.player(playerId)
  return [player?.bag, player?.gold]
}

/** Two at one keyboard in a game for two, and what each has. */
async function atOneKeyboard(things: Parameters<typeof company>[1] = {}) {
  const game = await company(2, things)
  const { engine } = game
  engine.setSaveStore(memorySaves())
  const comeIn = () => {
    game.press('keys', 'pause')
    game.pick('keys', 'players')
    game.pick('keys', 'halves')
    game.frame(2)
  }
  comeIn()
  return {
    ...game,
    comeIn,
    stop() {
      game.press('keys', 'pause')
      game.pick('keys', 'players')
      game.pick('keys', 'player:player-2')
      game.pick('keys', 'player:player-2')
      game.frame(2)
    },
    player: (playerId: string) => engine.getRuntimeSnapshot()?.players[playerId],
    give: (playerId: string, itemId: string, qty: number) =>
      engine.mapEvents?.emit(EngineEvent.ITEM_PICKED_UP, { itemId, qty, playerId }),
    async save(): Promise<SaveFile> {
      engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await game.arrived()
      const content = await engine.saveStore?.read('1')
      if (!content || !('file' in content)) throw new Error('nothing was saved')
      return structuredClone(content.file)
    },
  }
}

const talk: ActionData[] = [{ id: 'a', type: 'show-text', text: 'Hello' } as ActionData]

export default async () => {
  await describe('the things of somebody who stops playing', async () => {
    if (!DOM_AVAILABLE) return

    await it('go to the first player, who can use them at once, and come back when they do', async () => {
      const game = await play([SECOND])
      game.give(SECOND, 'sword', 7)
      game.frame()
      expect([inHand(game, SECOND), inHand(game, ME)]).toStrictEqual(['sword', undefined])
      game.sit()
      game.frame()
      expect([purse(game, SECOND), purse(game, ME)]).toStrictEqual([
        [{}, 0],
        [{ sword: 1 }, 7],
      ])
      expect([inHand(game, ME), game.player(SECOND)?.equipped]).toStrictEqual(['sword', {}])
      game.sit(SECOND)
      game.frame()
      expect([purse(game, SECOND), purse(game, ME)]).toStrictEqual([
        [{ sword: 1 }, 7],
        [{}, 0],
      ])
      expect([inHand(game, SECOND), inHand(game, ME)]).toStrictEqual(['sword', undefined])
      expect(game.player(SECOND)?.leftThings).toBe(undefined)
    })

    await it('are not where the others count on them until a text is over', async () => {
      const game = await play([SECOND], {
        things: [
          {
            id: 'olaf',
            at: [9, 9],
            components: [
              { type: 'trigger', on: 'action-button' },
              { type: 'actions', actions: talk },
            ],
          },
        ],
      })
      game.give(SECOND, 'sword', 7)
      game.engine.mapEvents?.emit(EngineEvent.PLAYER_ACTION_PRESSED, {
        playerId: ME,
        tileX: 9,
        tileY: 9,
        facing: 'down',
      })
      game.frame(3)
      game.sit()
      game.frame(5)
      expect(purse(game, SECOND)).toStrictEqual([{ sword: 1 }, 7])
      game.engine.mapEvents?.emit(EngineEvent.SKIP_REQUESTED, {})
      game.frame(5)
      expect(purse(game, ME)).toStrictEqual([{ sword: 1 }, 7])
    })

    await it('take no hearts with them that their gear gave', async () => {
      const game = await play([SECOND])
      game.data.items?.push(ARMOUR)
      game.engine.projectChanged()
      await game.load(await game.save())
      game.give(SECOND, 'armour', 0)
      game.frame()
      game.engine.mapEvents?.emit(EngineEvent.HEAL_REQUESTED, { amount: 'full', playerId: SECOND })
      game.frame()
      expect(game.hp(SECOND)).toBe(8)
      game.sit()
      game.frame()
      expect(game.heroOf(ME).get(StatsRuntimeComponent)?.maxHp).toBe(8)
      game.sit(SECOND)
      game.frame()
      expect([game.hp(SECOND), game.heroOf(ME).get(StatsRuntimeComponent)?.maxHp]).toStrictEqual([8, 5])
    })

    await it('put nothing on them that they had taken off', async () => {
      const game = await play([SECOND])
      game.give(SECOND, 'sword', 0)
      game.engine.mapEvents?.emit(EngineEvent.UNEQUIP_REQUESTED, { slot: 'hand', playerId: SECOND })
      game.frame()
      game.sit()
      game.frame()
      game.sit(SECOND)
      game.frame()
      expect([purse(game, SECOND)[0], inHand(game, SECOND)]).toStrictEqual([{ sword: 1 }, undefined])
    })

    await it('stay with each of two who stop, as far as they are still there', async () => {
      const game = await play([SECOND, THIRD])
      game.give(SECOND, 'apple', 5)
      game.give(THIRD, 'apple', 5)
      game.sit()
      game.frame()
      expect(purse(game, ME)).toStrictEqual([{ apple: 2 }, 10])
      game.engine.mapEvents?.emit(EngineEvent.GOLD_CHANGE_REQUESTED, { amount: -7, playerId: ME })
      game.engine.mapEvents?.emit(EngineEvent.ITEM_TAKEN, { itemId: 'apple', qty: 1, playerId: ME })
      game.sit(SECOND)
      game.frame()
      game.sit(SECOND, THIRD)
      game.frame()
      expect([ME, SECOND, THIRD].map((playerId) => purse(game, playerId))).toStrictEqual([
        [{}, 0],
        [{ apple: 1 }, 3],
        [{}, 0],
      ])
    })

    await it('stay theirs while their gamepad is gone, and while they sit out', async () => {
      const game = await play([SECOND])
      game.give(SECOND, 'sword', 7)
      game.pull(SECOND)
      game.frame(60)
      game.heroOf(SECOND).addComponent(new SitsOutComponent(300))
      game.frame(60)
      expect([purse(game, SECOND), purse(game, ME)]).toStrictEqual([
        [{ sword: 1 }, 7],
        [{}, 0],
      ])
    })

    await it('are told in one line, for whoever plays on alone', async () => {
      const game = await atOneKeyboard()
      game.give('player-2', 'apple', 2)
      game.news()
      game.stop()
      const gains: unknown[] = []
      const watch = game.news(900)
      const slot = SessionState.get(game.scene(), HudStateComponent)?.values.get(GAIN_SLOT)
      if (slot) gains.push(slot)
      expect(watch).toStrictEqual([
        'Player 2 has stopped. Player 1 has all keys again',
        'Player 2 gives you: 2 × “Apple”',
      ])
      expect(gains).toStrictEqual([])
      game.engine.mapEvents?.emit(EngineEvent.ITEM_TAKEN, { itemId: 'apple', qty: 1, playerId: ME })
      game.comeIn()
      expect(game.news(900)).toStrictEqual(['Player 2 plays along', 'Player 2 gets back: “Apple”. The rest is gone'])
    })

    await it('go over from a save of two that one goes on with, and come back from the save of that', async () => {
      const two = await atOneKeyboard()
      two.give('player-2', 'apple', 2)
      const alone = await company(2)
      alone.engine.setSaveStore(memorySaves())
      expect(await alone.engine.loadSave(await two.save())).toBe(null)
      await alone.arrived()
      expect(alone.news()).toStrictEqual(['Player 2 gives you: 2 × “Apple”'])
      const bags = (engine: typeof alone.engine) =>
        [ME, 'player-2'].map((playerId) => engine.getRuntimeSnapshot()?.players[playerId]?.bag)
      expect(bags(alone.engine)).toStrictEqual([{ apple: 2 }, {}])
      alone.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await alone.arrived()
      const content = await alone.engine.saveStore?.read('1')
      if (!content || !('file' in content)) throw new Error('nothing was saved')
      const again = await atOneKeyboard()
      expect(await again.engine.loadSave(content.file)).toBe(null)
      await again.arrived()
      again.frame(2)
      expect(bags(again.engine)).toStrictEqual([{}, { apple: 2 }])
    })

    await it('of one who plays alone are nobody else’s business', async () => {
      const game = await play([])
      game.give(ME, 'sword', 7)
      const before = JSON.stringify(game.player(ME))
      game.frame(10)
      expect(JSON.stringify(game.player(ME))).toBe(before)
      expect(Object.keys(game.engine.getRuntimeSnapshot()?.players ?? {})).toStrictEqual([ME])
    })
  })

  await describe('the things of somebody at another device', async () => {
    if (!DOM_AVAILABLE) return

    await it('stay theirs while nothing comes from them, and go over once they are gone for good', async () => {
      const rig = await playTwo({ names: ['Mia', 'Ida'] })
      const { engine } = rig.leader.game
      const told = new Set<string>()
      rig.eachFrame(() => told.add(lineIn(rig.leader.game.scene(), PLAYER_NEWS_SLOT) ?? ''))
      engine.setBagItem(GUEST, 'apple', 2)
      const bags = () => [ME, GUEST].map((playerId) => engine.getRuntimeSnapshot()?.players[playerId]?.bag)
      rig.line.cut(true)
      await rig.pass(AWAY_MS + 1500)
      expect([heroOf(rig.leader.game.scene(), GUEST), bags()]).toStrictEqual([null, [{}, { apple: 2 }]])
      rig.line.hangUp()
      await rig.pass(300)
      expect(bags()).toStrictEqual([{ apple: 2 }, {}])
      await rig.pass(9000)
      expect([...told].slice(-2)).toStrictEqual(['Ida has stopped', 'Ida gives you: 2 × “Apple”'])
    })

    await it('are told there in the same words', async () => {
      const rig = await playTwo()
      const { engine } = rig.leader.game
      const seen = new Set<string>()
      rig.eachFrame(() => {
        for (const slot of [PLAYER_NEWS_SLOT, GAIN_SLOT]) {
          const value = SessionState.get(rig.guest.game.scene(), HudStateComponent)?.values.get(slot)
          if (value && typeof value === 'object' && 'text' in value) seen.add(value.text)
        }
      })
      engine.mapEvents?.emit(EngineEvent.INVENTORY_CHANGED, {
        playerId: GUEST,
        itemId: 'apple',
        qty: 2,
        total: 2,
        handed: 'back',
      })
      const items = [{ itemId: 'apple', qty: 2 }]
      engine.events.emit(EngineEvent.THINGS_CHANGED_HANDS, { way: 'back', number: 2, gold: 0, items, isLess: true })
      await rig.pass(3000)
      expect([...seen]).toContain('Player 2 gets back: 2 × “Apple”. The rest is gone')
      expect([...seen].filter((line) => line.startsWith('You got'))).toStrictEqual([])
    })
  })
}
