/** Whose turn it is in a talk, a scene and the bag, by the hands of two at one device. Really played, so it needs a canvas. */

import { describe, expect, it } from '@gjsify/unit'
import { Buttons, Keys } from 'excalibur'
import {
  AskStateComponent,
  ControlLockComponent,
  DialogueStateComponent,
  HudStateComponent,
  SkipOfferComponent,
  TurnComponent,
} from '../components/index.ts'
import { seatPlayers } from '../services/seats.ts'
import { turnNumber } from '../services/whose-turn.ts'
import { applyGameSystemsSet } from '../sync/project-operations.ts'
import { GOLD_SLOT } from '../systems/economy.system.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import { EngineEvent } from '../types/index.ts'
import type { SeatSource } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import { worked } from './play-along-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { field } from './two-heroes-rig.ts'

const ME = 'local'
const TWO = 'player-2'
const WHOLE: SeatSource = { kind: 'keyboard', part: 'whole' }
const LEFT: SeatSource = { kind: 'keyboard', part: 'left' }
const RIGHT: SeatSource = { kind: 'keyboard', part: 'right' }
const pad = (place: number): SeatSource => ({ kind: 'gamepad', place })

const LINE: SeatSource = { kind: 'line' }

const say = (text: string): ActionData => ({ id: text, type: 'show-text', text })
const QUESTION: ActionData = {
  id: 'q',
  type: 'ask',
  prompt: 'Which one?',
  options: [
    { id: 'red', label: 'Red', actions: [say('Red it is')] },
    { id: 'blue', label: 'Blue', actions: [say('Blue it is')] },
  ],
  cancelOptionId: 'blue',
}

/** Two with these devices beside somebody who does `actions`. */
async function talk(
  actions: readonly ActionData[],
  sources: readonly SeatSource[] = [WHOLE, pad(0)],
  on: 'action-button' | 'auto' = 'action-button',
  more: readonly unknown[] = [],
  phone = false,
) {
  const things = [
    { id: 'olaf', at: [8, 5] as const, components: [{ type: 'trigger', on }, { type: 'actions', actions }, ...more] },
  ]
  const ground = await field({ start: [5, 5], things })
  const { data } = ground
  data.items = [...(data.items ?? []), { id: 'pear', name: 'Pear', kind: 'key' }]
  applyGameSystemsSet(data, { ...data.gameSystems, economy: { enabled: true }, inventory: { enabled: true } })
  const game = await worked(ground, 'room', 4, phone)
  const seat = (now: readonly SeatSource[]) => {
    const { engine } = game.scene()
    seatPlayers(
      engine,
      now.map((source, i) => ({ playerId: [ME, TWO, 'player-3'][i], source })),
      ME,
    )
    game.frame(2)
  }
  for (const source of sources) if (source.kind === 'gamepad') game.hold(source.place)
  if (sources.length > 1) seat(sources)
  const box = () => SessionState.get(game.scene(), DialogueStateComponent)
  /** What stands there, all of it. */
  const text = () => {
    const open = box()
    if (open) open.revealed = Number.POSITIVE_INFINITY
    return open?.pages[open.page]?.join(' ') ?? null
  }
  return {
    ...game,
    seat,
    box,
    text,
    ask: () => SessionState.get(game.scene(), AskStateComponent),
    turn: () => SessionState.get(game.scene(), TurnComponent)?.playerId,
    number: () => turnNumber(game.scene()),
    gold: () => SessionState.get(game.scene(), HudStateComponent)?.values.get(GOLD_SLOT),
    isLocked: () => SessionState.get(game.scene(), ControlLockComponent) !== null,
    /** `playerId` stands beside Olaf and presses. */
    begin(playerId: string) {
      game.engine.events.emit(EngineEvent.PLAYER_ACTION_PRESSED, { playerId, tileX: 7, tileY: 5, facing: 'right' })
      game.frame(2)
      text()
    },
    key(key: Keys) {
      game.keyDown(key)
      game.frame()
      game.held.delete(key)
      game.frame()
      text()
    },
    button(place: number, button: Buttons) {
      game.hold(place, [button])
      game.frame()
      game.hold(place)
      game.frame()
      text()
    },
  }
}

export default async () => {
  await describe('a talk of one of several', async () => {
    if (!DOM_AVAILABLE) return

    await it('is read on by whoever began it, and the others stand still', async () => {
      const game = await talk([say('Hello'), say('Bye')])
      game.begin(TWO)
      expect([game.text(), game.turn(), game.number()]).toStrictEqual(['Hello', TWO, 2])
      game.key(Keys.Enter)
      game.key(Keys.Space)
      expect(game.text()).toBe('Hello')
      game.held.add(Keys.Left)
      expect(game.went()).toStrictEqual({ [ME]: [0, 0], [TWO]: [0, 0] })
      game.held.clear()
      game.button(0, Buttons.Face1)
      expect(game.text()).toBe('Bye')
      game.button(0, Buttons.Face1)
      expect([game.text(), game.turn(), game.isLocked(), game.number()]).toStrictEqual([
        null,
        undefined,
        false,
        undefined,
      ])
      game.begin(ME)
      expect([game.turn(), game.number()]).toStrictEqual([ME, 1])
      game.button(0, Buttons.Face1)
      expect(game.text()).toBe('Hello')
      game.key(Keys.Enter)
      expect(game.text()).toBe('Bye')
    })

    await it('is answered by them alone, and a cancel of somebody else is none', async () => {
      const game = await talk([QUESTION])
      game.begin(TWO)
      const at = game.ask()?.highlight
      game.key(Keys.Down)
      game.key(Keys.Enter)
      expect([game.ask()?.highlight, game.text()]).toStrictEqual([at, 'Which one?'])
      game.button(0, Buttons.DpadDown)
      expect(game.ask()?.highlight).toBe(1)
      game.button(0, Buttons.Face1)
      expect(game.text()).toBe('Blue it is')
    })

    await it('belongs to one half of the keyboard', async () => {
      const game = await talk([say('Hello'), QUESTION], [LEFT, RIGHT])
      game.begin(TWO)
      game.key(Keys.F)
      expect(game.text()).toBe('Hello')
      game.key(Keys.Enter)
      expect(game.text()).toBe('Which one?')
      game.key(Keys.S)
      expect(game.ask()?.highlight).toBe(0)
      game.key(Keys.Down)
      expect(game.ask()?.highlight).toBe(1)
      // Escape does not tell the halves apart, and one of them has the turn.
      game.key(Keys.Escape)
      expect(game.text()).toBe('Blue it is')
    })

    await it('can be read on with a finger, whoever has the turn', async () => {
      const game = await talk([say('Hello'), say('Bye')], [{ kind: 'touch' }, pad(0)])
      game.begin(TWO)
      game.screen({ actionHeld: true })
      game.frame()
      game.screen({ actionHeld: false })
      game.frame()
      expect(game.text()).toBe('Bye')
      game.engine.events.emit(EngineEvent.POINTER_TAP, {
        screenPos: { x: 1, y: 1 },
        worldPos: { x: 1, y: 1 },
      } as never)
      game.frame()
      expect(game.text()).toBe(null)
    })

    await it('can be paused by everybody, also with the Escape of somebody who has no say in it', async () => {
      const game = await talk([QUESTION])
      for (const pause of [() => game.key(Keys.P), () => game.key(Keys.Escape)]) {
        game.begin(TWO)
        pause()
        expect([game.pageId(), game.text()]).toStrictEqual(['pause', 'Which one?'])
        game.press('keys', 'pause')
        expect([game.pageId(), game.text()]).toStrictEqual([null, 'Which one?'])
        game.button(0, Buttons.Start)
        expect(game.pageId()).toBe('pause')
        game.button(0, Buttons.Start)
        game.button(0, Buttons.Face2)
        game.button(0, Buttons.Face1)
        expect(game.text()).toBe(null)
      }
    })

    await it('leaves a pause nobody opened by hand to everybody', async () => {
      const game = await talk([say('Hello')])
      game.begin(TWO)
      game.engine.pauseRun()
      game.frame(2)
      expect(game.pageId()).toBe('pause')
      game.key(Keys.Enter)
      expect([game.pageId(), game.text()]).toStrictEqual([null, 'Hello'])
    })

    await it('is worked by everything there is while one plays alone', async () => {
      const game = await talk([say('Hello'), say('Bye'), say('Really')], [WHOLE])
      game.seat([WHOLE])
      game.begin(ME)
      expect([game.turn(), game.number()]).toStrictEqual([ME, undefined])
      game.key(Keys.Enter)
      game.key(Keys.Space)
      expect(game.text()).toBe('Really')
    })

    await it('goes to whoever was first in the list of seats when two press at once', async () => {
      const game = await talk([say('Hello')], [LEFT, RIGHT])
      const olaf = [7, 5] as const
      for (const [playerId, tileX] of [
        [ME, 7],
        [TWO, 9],
      ] as const) {
        const hero = game.find(playerId)
        if (hero) hero.pos.setTo((tileX + 0.5) * 16, hero.pos.y + (olaf[1] * 16 + 8 - hero.pos.y))
      }
      game.frame(2)
      for (const [a, b] of [
        [Keys.D, Keys.Left],
        [Keys.F, Keys.Enter],
      ]) {
        game.keyDown(a)
        game.keyDown(b)
        game.frame()
        game.held.clear()
        game.frame(2)
      }
      expect([game.text(), game.turn()]).toStrictEqual(['Hello', ME])
    })
  })

  await describe('a list nobody set off', async () => {
    if (!DOM_AVAILABLE) return

    await it('is read on and answered by anybody, and shows no number', async () => {
      const game = await talk([say('Night falls'), QUESTION], [WHOLE, pad(0)], 'auto')
      game.frame(4)
      expect([game.text(), game.turn(), game.number()]).toStrictEqual(['Night falls', null, undefined])
      game.button(0, Buttons.Face1)
      expect(game.text()).toBe('Which one?')
      game.key(Keys.Enter)
      expect(game.text()).toBe('Red it is')
    })
  })

  await describe('whoever has the turn and drops out', async () => {
    if (!DOM_AVAILABLE) return

    await it('has it back with their gamepad; until then it is the first one who can play', async () => {
      const game = await talk([say('One'), say('Two'), say('Three'), say('Four')])
      game.begin(TWO)
      game.pads[0] = null
      game.frame(2)
      expect([game.turn(), game.number()]).toStrictEqual([TWO, 1])
      game.key(Keys.Enter)
      expect(game.text()).toBe('Two')
      game.hold(0)
      game.frame(2)
      expect(game.number()).toBe(2)
      game.key(Keys.Enter)
      expect(game.text()).toBe('Two')
      game.button(0, Buttons.Face1)
      expect(game.text()).toBe('Three')
    })

    await it('leaves the talk to the others when they stop, and what it gives is still theirs', async () => {
      const gift: ActionData = { id: 'gift', type: 'give-item', itemId: 'apple' }
      for (const left of [[WHOLE], [WHOLE, pad(1)]]) {
        const game = await talk([say('One'), gift, say('Two')])
        game.hold(1)
        game.begin(TWO)
        seatPlayers(
          game.scene().engine,
          left.length === 1
            ? []
            : [
                { playerId: ME, source: WHOLE },
                { playerId: 'player-3', source: pad(1) },
              ],
          ME,
        )
        game.frame(2)
        game.key(Keys.Enter)
        expect(game.text()).toBe('Two')
        const { players } = game.engine.getRuntimeSnapshot() ?? {}
        expect([players?.[TWO]?.bag.apple, players?.[ME]?.bag.apple]).toStrictEqual([1, undefined])
      }
    })

    await it('leaves it to the second when the first one has nothing left to play with', async () => {
      const game = await talk([say('One'), say('Two')], [pad(1), pad(0)], undefined, [], true)
      game.begin(ME)
      game.pads[1] = null
      game.frame(2)
      expect(game.number()).toBe(2)
      game.button(0, Buttons.Face1)
      expect(game.text()).toBe('Two')
    })
  })

  await describe('a talk that somebody at another device begins', async () => {
    if (!DOM_AVAILABLE) return

    const THREE = 'player-3'
    const TALK = [say('Hello'), QUESTION, say('Bye')]

    await it('is gone on with by the first here, whether one or two play here and also while the other one is away', async () => {
      const long: ActionData = { id: 'w', type: 'wait', ms: 60_000 }
      for (const others of [[LINE], [pad(0), LINE]]) {
        for (const isAway of [false, true]) {
          const game = await talk([...TALK, long], [WHOLE, ...others])
          const guest = others.length === 1 ? TWO : THREE
          game.begin(guest)
          expect([game.text(), game.turn(), game.number()]).toStrictEqual(['Hello', guest, 1])
          if (isAway) game.seat([WHOLE, ...others.slice(0, -1), { kind: 'line', isAway }])
          game.key(Keys.Enter)
          expect(game.text()).toBe('Which one?')
          game.key(Keys.Down)
          game.key(Keys.Enter)
          expect(game.text()).toBe('Blue it is')
          game.key(Keys.Enter)
          expect(game.text()).toBe('Bye')
          game.key(Keys.Enter)
          game.frame(200)
          expect([game.text(), game.isLocked()]).toStrictEqual([null, true])
          game.key(Keys.Escape)
          expect(game.isLocked()).toBe(false)
        }
      }
    })

    await it('is that of the second here once the first has nothing left to play with', async () => {
      const game = await talk(TALK, [pad(1), pad(0), LINE], undefined, [], true)
      game.begin(THREE)
      game.pads[1] = null
      game.frame(2)
      expect(game.number()).toBe(2)
      game.button(0, Buttons.Face1)
      expect(game.text()).toBe('Which one?')
    })

    await it('does not keep a shop open', async () => {
      for (const others of [[LINE], [pad(0), LINE]]) {
        const game = await talk([], [WHOLE, ...others], undefined, [{ type: 'shop', stock: [] }])
        game.begin(others.length === 1 ? TWO : THREE)
        expect(game.text() !== null).toBe(true)
        for (let i = 0; i < 10 && game.text() !== null; i++) game.key(Keys.Enter)
        expect([game.text(), game.isLocked()]).toStrictEqual([null, false])
      }
    })

    await it('leaves a talk of somebody here to them', async () => {
      const game = await talk(TALK, [WHOLE, pad(0), LINE])
      game.begin(TWO)
      game.key(Keys.Enter)
      expect([game.text(), game.number()]).toStrictEqual(['Hello', 2])
      game.button(0, Buttons.Face1)
      expect(game.text()).toBe('Which one?')
    })
  })

  await describe('Skip', async () => {
    if (!DOM_AVAILABLE) return

    await it('is for whoever has the turn', async () => {
      const long: ActionData = { id: 'w', type: 'wait', ms: 60_000 }
      for (const [playerId, skips] of [
        [ME, true],
        [TWO, false],
      ] as const) {
        const game = await talk([long, say('Over')])
        game.begin(playerId)
        game.frame(200)
        expect(SessionState.get(game.scene(), SkipOfferComponent) !== null).toBe(true)
        game.key(Keys.Escape)
        expect([game.isLocked(), game.pageId()]).toStrictEqual(skips ? [false, null] : [true, 'pause'])
      }
    })
  })

  await describe('a reply that comes by its number', async () => {
    if (!DOM_AVAILABLE) return

    await it('closes the text it is meant for, when it is their turn', async () => {
      const game = await talk([say('One'), say('Two'), QUESTION])
      const { events } = game.engine
      game.begin(TWO)
      const one = game.box()?.number ?? 0
      events.emit(EngineEvent.TEXT_READ, { number: one, playerId: ME })
      events.emit(EngineEvent.TEXT_READ, { number: one })
      events.emit(EngineEvent.TEXT_READ, { number: one + 1, playerId: TWO })
      game.frame()
      expect(game.text()).toBe('One')
      events.emit(EngineEvent.TEXT_READ, { number: one, playerId: TWO })
      game.frame()
      expect([game.text(), game.box()?.number]).toStrictEqual(['Two', one + 1])
      // It came twice.
      events.emit(EngineEvent.TEXT_READ, { number: one, playerId: TWO })
      game.frame()
      expect(game.text()).toBe('Two')
      events.emit(EngineEvent.TEXT_READ, { number: one + 1, playerId: TWO })
      game.frame()
      const asked = game.ask()?.number ?? 0
      expect(asked).toBe(one + 2)
      // A question is not read away.
      events.emit(EngineEvent.TEXT_READ, { number: game.box()?.number ?? 0, playerId: TWO })
      for (const [number, optionId, playerId] of [
        [asked, 'red', ME],
        [asked - 1, 'red', TWO],
        [asked, 'green', TWO],
      ] as const) {
        events.emit(EngineEvent.ANSWER_PICKED, { number, optionId, playerId })
      }
      game.frame()
      expect(game.ask() !== null).toBe(true)
      events.emit(EngineEvent.ANSWER_PICKED, { number: asked, optionId: 'red', playerId: TWO })
      game.frame()
      expect(game.text()).toBe('Red it is')
    })

    await it('goes on counting from one talk to the next', async () => {
      const game = await talk([say('One')])
      const seen: (number | undefined)[] = []
      for (const _ of [1, 2, 3]) {
        game.begin(ME)
        seen.push(game.box()?.number)
        game.key(Keys.Enter)
      }
      expect(new Set(seen).size).toBe(3)
    })
  })

  await describe('a shop', async () => {
    if (!DOM_AVAILABLE) return

    await it('shows the purse of whoever buys, and then the first one’s again', async () => {
      const game = await talk([], undefined, undefined, [{ type: 'shop', stock: [] }])
      const { events } = game.engine
      events.emit(EngineEvent.GOLD_CHANGE_REQUESTED, { amount: 3, playerId: ME })
      events.emit(EngineEvent.GOLD_CHANGE_REQUESTED, { amount: 9, playerId: TWO })
      game.frame()
      expect(game.gold()).toBe(3)
      game.begin(TWO)
      expect([game.text() !== null, game.gold(), game.number()]).toStrictEqual([true, 9, 2])
      while (game.text() !== null) game.button(0, Buttons.Face1)
      expect(game.gold()).toBe(3)
    })
  })

  await describe('the bag in the pause menu', async () => {
    if (!DOM_AVAILABLE) return

    const packed = async (sources: readonly SeatSource[]) => {
      const game = await talk([], sources)
      for (const [itemId, playerId] of [
        ['apple', ME],
        ['pear', TWO],
      ]) {
        game.engine.events.emit(EngineEvent.ITEM_PICKED_UP, { itemId, qty: 1, playerId })
      }
      game.frame()
      return game
    }

    await it('is that of whoever opened the menu, with their number', async () => {
      const game = await packed([WHOLE, pad(0)])
      game.press(0, 'pause')
      game.pick(0, 'bag')
      expect([game.pageId(), game.page()?.of]).toStrictEqual(['bag', { playerId: TWO, number: 2 }])
      expect(game.rows().some((row) => row.includes('pear'))).toBe(true)
      expect(game.rows().some((row) => row.includes('apple'))).toBe(false)
      game.press(0, 'pause')
      game.press('keys', 'pause')
      game.pick('keys', 'bag')
      expect(game.page()?.of).toStrictEqual({ playerId: ME, number: 1 })
      expect(game.rows().some((row) => row.includes('apple'))).toBe(true)
    })

    await it('is asked for where two share the keyboard, or no hand opened the menu', async () => {
      const game = await packed([LEFT, RIGHT])
      game.press('keys', 'pause')
      game.pick('keys', 'bag')
      expect([game.pageId(), game.labels()]).toStrictEqual(['whose-bag', ['Back', 'Player 1', 'Player 2']])
      game.pick('keys', `player:${TWO}`)
      expect(game.page()?.of).toStrictEqual({ playerId: TWO, number: 2 })
      game.press('keys', 'back')
      expect(game.pageId()).toBe('whose-bag')
      game.press('keys', 'back')
      expect(game.pageId()).toBe('pause')
      const byHost = await packed([WHOLE, pad(0)])
      byHost.engine.pauseRun()
      byHost.frame()
      byHost.pick(0, 'bag')
      expect(byHost.pageId()).toBe('whose-bag')
    })

    await it('says no number and asks nothing while one plays alone', async () => {
      for (const sources of [[WHOLE], [WHOLE, LINE]]) {
        const game = await packed(sources)
        game.press('keys', 'pause')
        game.pick('keys', 'bag')
        expect([game.pageId(), game.page()?.of]).toStrictEqual(['bag', undefined])
      }
    })

    await it('does not ask about somebody at another device', async () => {
      const game = await packed([WHOLE, pad(0), LINE])
      game.engine.pauseRun()
      game.frame()
      game.pick(0, 'bag')
      expect(game.labels()).toStrictEqual(['Back', 'Player 1', 'Player 2'])
    })
  })
}
