/** Somebody plays along: every way in and out, by the hands of people at one device. Really played, so it needs a canvas. */

import { describe, expect, it } from '@gjsify/unit'
import { Buttons, Keys } from 'excalibur'
import {
  ControlLockComponent,
  DialogueStateComponent,
  GameOverStateComponent,
  PausedComponent,
} from '../components/index.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { company } from './play-along-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'

const EAST: [number, number] = [1, 0]

/** Me with the keyboard and somebody with the pad at place 0. */
async function withPad() {
  const game = await company(2)
  game.keyDown(Keys.Down)
  game.frame(2)
  game.held.clear()
  game.hold(0, [Buttons.Face1])
  game.frame()
  game.hold(0)
  game.look()
  game.pick(0, 'new-player')
  game.frame(2)
  return game
}

/** Two at one keyboard. */
async function halves(players = 2) {
  const game = await company(players)
  game.press('keys', 'pause')
  game.pick('keys', 'players')
  game.pick('keys', 'halves')
  game.frame(2)
  return game
}

export default async () => {
  await describe('a game for one', async () => {
    if (!DOM_AVAILABLE) return

    await it('offers nobody to play along, and a second gamepad plays the one hero', async () => {
      for (const players of [undefined, 1, 0, 9, 1.5]) {
        const game = await company(players)
        game.keyDown(Keys.Down)
        game.frame(2)
        game.held.clear()
        game.frame(20)
        game.hold(0)
        game.hold(1, [], EAST)
        expect(game.went()).toStrictEqual({ local: [1, 0] })
        game.hold(1, [Buttons.Face1])
        game.frame(3)
        expect(game.pageId()).toBe(null)
        game.hold(1)
        game.press('keys', 'pause')
        expect(game.rows().includes('players')).toBe(false)
      }
    })
  })

  await describe('coming in from the pause', async () => {
    if (!DOM_AVAILABLE) return

    await it('halves the keyboard: each has their keys at once', async () => {
      const game = await halves()
      expect([game.pageId(), game.seats()]).toStrictEqual([null, ['local left', 'player-2 right']])
      game.held.add(Keys.A).add(Keys.Down)
      expect(game.went()).toStrictEqual({ local: [-1, 0], 'player-2': [0, 1] })
    })

    await it('says who came once the menu is closed', async () => {
      const game = await halves()
      expect(game.news()).toStrictEqual(['Player 2 plays along'])
    })

    await it('takes any button of a gamepad, while the keys go on working the page', async () => {
      const game = await company(2)
      game.press('keys', 'pause')
      game.pick('keys', 'players')
      game.press('keys', 'down')
      expect(game.pageId()).toBe('come-in')
      game.press(0, 'pause')
      game.frame()
      expect([game.pageId(), game.seats()]).toStrictEqual([null, ['local whole', 'player-2 pad 0']])
      expect(SessionState.get(game.scene(), PausedComponent)).toBe(null)
    })

    await it('takes the keyboard while the first plays with a gamepad or a finger', async () => {
      const pad = await company(2)
      pad.press(0, 'pause')
      expect(pad.pageId()).toBe('pause')
      pad.pick(0, 'players')
      expect(pad.rows()).toStrictEqual(['back', 'keyboard', 'gamepad'])
      pad.keyDown(Keys.Left)
      pad.frame(2)
      expect(pad.seats()).toStrictEqual(['local pad 0', 'player-2 whole'])
      const phone = await company(2, { phone: true })
      phone.finger()
      phone.engine.pauseRun()
      phone.engine.mapEvents?.emit(EngineEvent.MENU_ROW_PICKED, { page: 'pause', row: 'players' })
      expect(phone.labels()).toStrictEqual([
        'Back',
        'It takes a gamepad or a keyboard. Connect it and press a button on it.',
      ])
      phone.keyDown(Keys.Left)
      phone.frame(2)
      expect(phone.seats()).toStrictEqual(['local screen', 'player-2 whole'])
    })

    await it('changes nothing when they go back', async () => {
      const game = await company(2)
      game.press('keys', 'pause')
      game.pick('keys', 'players')
      game.press('keys', 'back')
      expect([game.pageId(), game.hand()]).toStrictEqual(['pause', null])
      game.press('keys', 'pause')
      expect([game.pageId(), game.seats()]).toStrictEqual([null, []])
    })

    await it('ends at the number the game says', async () => {
      const game = await halves(3)
      game.press('keys', 'pause')
      game.pick('keys', 'players')
      expect(game.rows()).toStrictEqual(['back', 'player:local', 'player:player-2', 'come-in'])
      game.pick('keys', 'come-in')
      // Both halves are taken.
      expect(game.rows()).toStrictEqual(['back', 'gamepad'])
      game.press(1, 'ok')
      game.frame()
      expect(game.seats()).toStrictEqual(['local left', 'player-2 right', 'player-3 pad 1'])
      game.press('keys', 'pause')
      game.pick('keys', 'players')
      expect(game.rows().includes('come-in')).toBe(false)
    })
  })

  await describe('a gamepad nobody knows', async () => {
    if (!DOM_AVAILABLE) return

    await it('needs no question while nobody has played yet', async () => {
      const game = await company(2)
      game.hold(0, [], EAST)
      expect(game.went()).toStrictEqual({ local: [1, 0] })
      expect(game.pageId()).toBe(null)
    })

    await it('is asked whose it is and steers nobody until then', async () => {
      const game = await company(2)
      game.keyDown(Keys.Down)
      game.frame(2)
      game.held.clear()
      const from = game.find('local')?.pos.clone()
      game.hold(0, [], EAST)
      game.frame(3)
      expect([game.pageId(), game.labels()]).toStrictEqual(['whose-pad', ['Somebody new', "It's still me"]])
      expect(game.find('local')?.pos.x).toBe(from?.x)
      // Whoever goes on hammering answers nothing yet.
      game.hold(0)
      game.press(0, 'ok')
      expect(game.pageId()).toBe('whose-pad')
    })

    await it('lets somebody in who says so', async () => {
      const game = await withPad()
      expect([game.pageId(), game.seats()]).toStrictEqual([null, ['local whole', 'player-2 pad 0']])
      game.hold(0, [], EAST)
      expect(game.went()).toStrictEqual({ local: [0, 0], 'player-2': [1, 0] })
      game.hold(0)
      expect(game.news()).toStrictEqual(['Player 2 plays along'])
    })

    await it('plays the same hero when it is the same person, and is never asked about again', async () => {
      for (const answer of ['same-player', 'cancel', 'escape']) {
        const game = await company(2)
        game.keyDown(Keys.Down)
        game.frame(2)
        game.held.clear()
        game.press(1, 'ok')
        game.look()
        if (answer === 'same-player') game.pick(1, answer)
        else game.press(answer === 'escape' ? 'keys' : 1, 'back')
        expect([game.pageId(), game.seats()]).toStrictEqual([null, []])
        game.hold(1, [], EAST)
        expect(game.went()).toStrictEqual({ local: [1, 0] })
        // It fell asleep, and wakes at another place.
        game.pads[1] = null
        game.frame()
        game.hold(3, [], EAST)
        expect(game.went()).toStrictEqual({ local: [1, 0] })
        expect(game.pageId()).toBe(null)
        // One more of the same make is another one.
        game.hold(1, [Buttons.Face1], [0, 0], 'pad')
        game.frame()
        expect(game.pageId()).toBe('whose-pad')
      }
    })

    await it('closes the question when it is pulled out', async () => {
      const game = await company(2)
      game.keyDown(Keys.Down)
      game.frame(2)
      game.held.clear()
      game.press(0, 'ok')
      game.pads[0] = null
      game.frame(2)
      expect([game.pageId(), game.seats()]).toStrictEqual([null, []])
    })

    await it('is asked while a text, a scene or a fight goes on, and all of it is there afterwards', async () => {
      const game = await company(2)
      game.keyDown(Keys.Down)
      game.frame(2)
      game.held.clear()
      const text = new DialogueStateComponent([['Hello']], null)
      SessionState.set(game.scene(), text)
      SessionState.set(game.scene(), new ControlLockComponent())
      game.press(0, 'ok')
      expect(game.pageId()).toBe('whose-pad')
      game.look()
      game.pick(0, 'new-player')
      expect(SessionState.get(game.scene(), DialogueStateComponent) === text).toBe(true)
      expect(game.seats()).toStrictEqual(['local whole', 'player-2 pad 0'])
      game.frame(2)
      expect(game.find('player-2') !== undefined).toBe(true)
    })

    await it('opens no question over a menu', async () => {
      const game = await company(2)
      game.keyDown(Keys.Down)
      game.frame(2)
      game.held.clear()
      game.press('keys', 'pause')
      game.press(0, 'ok')
      expect([game.pageId(), game.rows()[0]]).toStrictEqual(['pause', 'continue'])
    })

    await it('is not asked about when it was held down since before, nor over a lost game', async () => {
      const game = await company(2)
      game.keyDown(Keys.Down)
      game.frame(2)
      game.held.clear()
      game.press('keys', 'pause')
      game.hold(0, [Buttons.Face4])
      game.frame(3)
      game.press('keys', 'pause')
      game.frame(5)
      expect(game.pageId()).toBe(null)
      // As it goes on lying there, it does not come in either.
      game.press('keys', 'pause')
      game.pick('keys', 'players')
      game.frame(5)
      expect([game.pageId(), game.seats()]).toStrictEqual(['come-in', []])
      game.press('keys', 'pause')
      game.hold(0)
      game.frame(2)
      SessionState.set(game.scene(), new GameOverStateComponent())
      game.press(0, 'ok')
      expect([game.pageId() === 'whose-pad', game.hand()]).toStrictEqual([false, null])
    })

    await it('may be the other one of somebody who plays, also where nobody else finds room', async () => {
      const game = await withPad()
      game.hold(1, [Buttons.Face1], [0, 0], 'other')
      game.frame()
      expect(game.labels()).toStrictEqual(['Player 1 plays on with it', 'Player 2 plays on with it', 'Nobody'])
      game.hold(1)
      game.look()
      game.pick(1, 'player:player-2')
      expect(game.seats()).toStrictEqual(['local whole', 'player-2 pad 1'])
      // The one they put down asks again, for it may be a third one's by now.
      game.press(0, 'ok')
      expect(game.pageId()).toBe('whose-pad')
      game.look()
      game.pick(0, 'same-player')
      game.press(0, 'ok')
      expect(game.pageId()).toBe(null)
    })
  })

  await describe('a gamepad that falls asleep', async () => {
    if (!DOM_AVAILABLE) return

    await it('leaves its hero standing, says so, and goes on by itself', async () => {
      const game = await withPad()
      game.news()
      game.pads[0] = null
      expect(game.news()).toStrictEqual(["Player 2's gamepad is gone"])
      expect(game.find('player-2') !== undefined).toBe(true)
      game.hold(2, [Buttons.Face1])
      game.frame()
      expect(game.pageId()).toBe(null)
      expect(game.news()).toStrictEqual(['Player 2 is back'])
      expect(game.seats()).toStrictEqual(['local whole', 'player-2 pad 2'])
    })

    await it('gives each of two of the same make back to its own player', async () => {
      const game = await company(3)
      for (const place of [0, 1]) {
        game.press('keys', 'pause')
        game.pick('keys', 'players')
        if (place > 0) game.pick('keys', 'come-in')
        game.press(place, 'ok')
      }
      const all = ['local whole', 'player-2 pad 0', 'player-3 pad 1']
      expect(game.seats()).toStrictEqual(all)
      for (const place of [0, 1]) {
        game.pads[place] = null
        game.frame(3)
        game.hold(place)
        game.frame(3)
        expect(game.seats()).toStrictEqual(all)
      }
    })

    await it('leaves the first player the keyboard, and another pad if they take one', async () => {
      const game = await company(2)
      game.press(0, 'ok')
      game.press(0, 'pause')
      game.pick(0, 'players')
      game.press(1, 'ok')
      expect(game.seats()).toStrictEqual(['local pad 0', 'player-2 pad 1'])
      game.pads[0] = null
      game.held.add(Keys.Right)
      expect(game.went()).toStrictEqual({ local: [1, 0], 'player-2': [0, 0] })
      game.held.clear()
      game.hold(2, [Buttons.Face1], [0, 0], 'other')
      game.frame()
      expect(game.labels()[0]).toBe('Player 1 plays on with it')
      game.hold(2)
      game.look()
      game.press(2, 'ok')
      expect(game.seats()).toStrictEqual(['local pad 2', 'player-2 pad 1'])
    })
  })

  await describe('going', async () => {
    if (!DOM_AVAILABLE) return

    await it('gives the whole keyboard back and keeps what is theirs', async () => {
      const game = await halves()
      game.engine.mapEvents?.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'apple', qty: 2, playerId: 'player-2' })
      game.frame()
      const bag = () => structuredClone(game.engine.getRuntimeSnapshot()?.players['player-2']?.bag)
      const had = bag()
      game.news()
      game.press('keys', 'pause')
      game.pick('keys', 'players')
      game.pick('keys', 'player:player-2')
      // The harmless answer has the cursor.
      expect(game.page()?.rows[game.page()?.cursor ?? 0].id).toBe('stay')
      game.press('keys', 'up')
      game.press('keys', 'ok')
      expect([game.pageId(), game.seats()]).toStrictEqual([null, []])
      expect(game.news(900)).toStrictEqual([
        'Player 2 has stopped. Player 1 has all keys again',
        'Player 2 gives you: 2 × “Apple”',
      ])
      expect(game.find('player-2')).toBe(undefined)
      game.held.add(Keys.Right)
      expect(game.went()).toStrictEqual({ local: [1, 0] })
      game.held.clear()
      game.press('keys', 'pause')
      game.pick('keys', 'players')
      game.pick('keys', 'halves')
      game.frame(2)
      expect(JSON.stringify(bag())).toBe(JSON.stringify(had))
      expect(JSON.stringify(had).includes('apple')).toBe(true)
    })

    await it('makes their gamepad a new one again, and leaves the first theirs', async () => {
      const game = await company(2)
      game.press(0, 'pause')
      game.pick(0, 'players')
      game.press(1, 'ok')
      game.press(1, 'pause')
      game.pick(1, 'players')
      game.pick(1, 'player:player-2')
      game.press(1, 'up')
      game.press(1, 'ok')
      expect(game.seats()).toStrictEqual([])
      game.hold(0, [], EAST)
      expect(game.went()).toStrictEqual({ local: [1, 0] })
      game.hold(0)
      game.press(1, 'ok')
      expect(game.pageId()).toBe('whose-pad')
    })

    await it('is not for the first player', async () => {
      const game = await halves()
      game.press('keys', 'pause')
      game.pick('keys', 'players')
      const [, first, second] = game.page()?.rows ?? []
      expect([first.kind, second.kind]).toStrictEqual(['text', undefined])
    })
  })

  await describe('who works the menu', async () => {
    if (!DOM_AVAILABLE) return

    await it('is whoever opened it: the others can do nothing in it, nor end it', async () => {
      const game = await withPad()
      game.press(0, 'pause')
      expect([game.pageId(), game.page()?.cursor]).toStrictEqual(['pause', 0])
      for (const deed of ['down', 'ok', 'back', 'pause'] as const) game.press('keys', deed)
      expect([game.pageId(), game.page()?.cursor]).toStrictEqual(['pause', 0])
      game.press(0, 'down')
      expect(game.page()?.cursor).toBe(1)
      game.press(0, 'pause')
      expect(game.pageId()).toBe(null)
      game.press('keys', 'pause')
      for (const deed of ['down', 'ok', 'back', 'pause'] as const) game.press(0, deed)
      expect([game.pageId(), game.page()?.cursor]).toStrictEqual(['pause', 0])
    })

    await it('is everybody once the gamepad that opened it is gone', async () => {
      const game = await withPad()
      game.press(0, 'pause')
      game.pads[0] = null
      game.frame()
      game.press('keys', 'pause')
      expect(game.pageId()).toBe(null)
    })

    await it('makes no press of what another one holds as it closes', async () => {
      const game = await withPad()
      const pressed: string[] = []
      game.engine.events.on(EngineEvent.PLAYER_ACTION_PRESSED, ({ playerId }) => void pressed.push(playerId))
      game.press('keys', 'pause')
      game.hold(0, [Buttons.Face1])
      game.frame(3)
      game.press('keys', 'ok')
      game.frame(5)
      expect([game.pageId(), pressed]).toStrictEqual([null, []])
      game.hold(0)
      game.frame()
      game.press(0, 'ok')
      expect(pressed).toStrictEqual(['player-2'])
    })
  })

  await describe('those who play along', async () => {
    if (!DOM_AVAILABLE) return

    await it('go through a door and stay for a new game', async () => {
      const game = await withPad()
      game.news()
      game.engine.mapEvents?.emit(EngineEvent.TELEPORT_REQUESTED, {
        targetMapId: 'cave',
        targetTileX: 6,
        targetTileY: 6,
        playerId: 'player-2',
      } as never)
      await game.arrived()
      expect([game.seats(), game.find('player-2') !== undefined]).toStrictEqual([
        ['local whole', 'player-2 pad 0'],
        true,
      ])
      expect(game.news()).toStrictEqual([])
      game.engine.events.emit(EngineEvent.NEW_GAME_REQUESTED, {})
      await game.arrived()
      game.frame(3)
      expect([game.seats(), game.find('player-2') !== undefined]).toStrictEqual([
        ['local whole', 'player-2 pad 0'],
        true,
      ])
      expect(game.news()).toStrictEqual([])
    })

    await it('are still told of behind a door they go through at once', async () => {
      const game = await halves()
      game.engine.mapEvents?.emit(EngineEvent.TELEPORT_REQUESTED, {
        targetMapId: 'cave',
        targetTileX: 6,
        targetTileY: 6,
        playerId: 'local',
      } as never)
      await game.arrived()
      expect(game.news()).toStrictEqual(['Player 2 plays along'])
    })

    await it('are no trouble in a save that one opens alone, and find their bag when they come in', async () => {
      const two = await halves()
      two.engine.setSaveStore(memorySaves())
      two.engine.mapEvents?.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'apple', qty: 2, playerId: 'player-2' })
      two.frame()
      two.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await two.arrived()
      const content = await two.engine.saveStore?.read('1')
      if (!content || !('file' in content)) throw new Error('nothing saved')

      const alone = await company(2)
      const lines: string[] = []
      alone.engine.events.on(EngineEvent.SAVE_LOAD_FAILED, ({ reason }) => void lines.push(reason))
      expect(await alone.engine.loadSave(content.file)).toBe(null)
      await alone.arrived()
      expect([lines, alone.news(), alone.pageId(), alone.seats()]).toStrictEqual([
        [],
        ['Player 2 gives you: 2 × “Apple”'],
        null,
        [],
      ])
      expect(alone.find('player-2')).toBe(undefined)
      alone.press('keys', 'pause')
      alone.pick('keys', 'players')
      alone.pick('keys', 'halves')
      alone.frame(2)
      const bag = alone.engine.getRuntimeSnapshot()?.players['player-2']?.bag
      expect(JSON.stringify(bag).includes('apple')).toBe(true)
    })

    await it('are there for one test run in the editor', async () => {
      const game = await withPad()
      game.engine.setRuntimeMode(false)
      expect(game.seats()).toStrictEqual([])
      game.engine.setRuntimeMode(true)
      game.frame(3)
      expect([game.heroes().filter((one) => one.isActive).length, game.news()]).toStrictEqual([1, []])
      // Whoever plays first is the first player again.
      game.hold(0, [], EAST)
      expect(game.went()).toStrictEqual({ local: [1, 0] })
    })
  })
}
