/**
 * What the action button only reads out can be lifted, too: by the other button, in a project that is
 * really played, with keys, a gamepad and a finger.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Keys } from 'excalibur'
import { ControlLockComponent, DialogueStateComponent, HudStateComponent } from '../components/index.ts'
import { slotOfPlayer } from '../game-systems/hud-slot-spec.ts'
import { OTHER_PROMPT_SLOT } from '../systems/action-prompt.system.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { carryField, stone } from './carry-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { SECOND } from './seated-rig.ts'
import { say } from './talk-rig.ts'
import { type Field, ME, showOn, type Tile } from './two-heroes-rig.ts'

const NOTE = { type: 'dialogue', lines: ['Mind the geese'] }
const sign = (...more: readonly unknown[]) => stone('sign', [6, 5], NOTE, ...more)
const doing = (...actions: readonly ActionData[]) => stone('sign', [6, 5], { type: 'actions', actions })
const goose = (at: Tile) => ({
  id: 'goose',
  at,
  components: [
    { type: 'movement', tilesPerSec: 2 },
    { type: 'stats', maxHp: 3 },
    { type: 'hurtbox' },
    { type: 'hostile', behaviour: 'stationary', aggroTiles: 1, contactDamage: 1, respawn: false },
  ],
})

/** Somebody at (5, 5) who looks at (6, 5). */
async function before(things: Field['things'], others: string[] = [], ground: Partial<Field> = {}) {
  const game = await carryField(others, { ...ground, things })
  showOn(game.scene().engine, { width: 384, height: 384 })
  Object.assign(game.scene().engine.screen, { screenToWorldCoordinates: (at: { x: number; y: number }) => at })
  game.stand(ME, [5, 5], 'right')
  let swings = 0
  game.engine.events.on(EngineEvent.ATTACK_SWUNG, () => void swings++)
  return {
    ...game,
    /** What the other button does, as its own prompt says it. */
    other(number = 1): string | null {
      const values = SessionState.get(game.scene(), HudStateComponent)?.values
      const value = values?.get(slotOfPlayer(OTHER_PROMPT_SLOT, number))
      if (typeof value !== 'object') return typeof value === 'string' ? value : null
      return 'lines' in value ? value.lines.map(({ text }) => text).join(', ') : null
    },
    /** The icon it has instead of the hand. */
    icon() {
      const value = SessionState.get(game.scene(), HudStateComponent)?.values.get(OTHER_PROMPT_SLOT)
      return typeof value === 'object' && 'lines' in value ? value.icon : undefined
    },
    swings: () => swings,
    isReading: () => SessionState.get(game.scene(), DialogueStateComponent) !== null,
    isHeldUp: () => SessionState.get(game.scene(), ControlLockComponent) !== null,
    /** Turns the pages until there are none. */
    readOut() {
      for (let i = 0; i < 20 && SessionState.get(game.scene(), DialogueStateComponent); i++) {
        game.holdKeys([Keys.Space])
        game.frame(4)
        game.holdKeys([])
        game.frame(4)
      }
    },
    /** A finger on that prompt. */
    tapOn(slot: string) {
      const all = game.scene().world.entityManager.entities
      const word = all.find(({ name, isActive }) => name === `hud-${slot}` && isActive) as Actor
      const { width = 0, height = 0 } = word.graphics.current ?? {}
      const screenPos = { x: word.pos.x + width / 2, y: word.pos.y + height / 2 }
      game.engine.mapEvents?.emit(EngineEvent.POINTER_TAP, { screenPos })
      game.frame(20)
    },
  }
}

export default async () => {
  await describe('a thing that is read and can be lifted', async () => {
    if (!DOM_AVAILABLE) return

    await it('is read by the action button and lifted by the other one, and both say so', async () => {
      const game = await before([sign()])
      expect([game.word(), game.other()]).toStrictEqual(['Read', 'Lift'])
      game.use(ME)
      expect([game.carried(ME), game.isReading(), game.other()]).toStrictEqual([null, true, null])
    })

    await it('goes over the head with a key, and is read again where it lies', async () => {
      const game = await before([sign()])
      game.putDown(ME)
      expect([game.carried(ME), game.other(), game.isSolid([6, 5])]).toStrictEqual(['sign', null, false])
      expect([game.word(), game.swings()]).toStrictEqual(['Throw', 0])
      game.stand(ME, [3, 3], 'down')
      game.putDown(ME)
      expect([game.carried(ME), game.tileOfThing('sign'), game.word()]).toStrictEqual([null, [3, 4], 'Read'])
      expect(game.recorded('sign')).toStrictEqual([3, 4])
      game.use(ME)
      expect(game.isReading()).toBe(true)
    })

    await it('is lifted with a gamepad, which is told the button by its place', async () => {
      const game = await before([sign()], [SECOND])
      game.stand(ME, [2, 2], 'left')
      game.stand(SECOND, [6, 6], 'up')
      expect(game.other(2)).toBe('Left button: Lift')
      game.putDown(SECOND)
      expect([game.carried(ME), game.carried(SECOND)]).toStrictEqual([null, 'sign'])
    })

    await it('is lifted by a tap on the word, and read by one on the other word', async () => {
      const game = await before([sign()])
      game.frame(30)
      game.tapOn('prompt')
      expect([game.carried(ME), game.isReading()]).toStrictEqual([null, true])
      const again = await before([sign()])
      again.frame(30)
      again.tapOn(OTHER_PROMPT_SLOT)
      expect([again.carried(ME), again.isReading()]).toStrictEqual(['sign', false])
    })

    await it('stays where it is when an enemy is near: the button is for a blow then', async () => {
      const game = await before([sign(), goose([8, 5])])
      expect([game.word(), game.other()]).toStrictEqual(['Read', null])
      game.putDown(ME)
      expect([game.carried(ME), game.swings()]).toStrictEqual([null, 1])
      const far = await before([sign(), goose([11, 11])])
      far.putDown(ME)
      expect([far.carried(ME), far.swings()]).toStrictEqual(['sign', 0])
    })

    await it('is lifted also with an enemy near by whoever has nothing to strike with, and shows a hand then', async () => {
      const armed = await before([sign()])
      expect(armed.icon()).toBe('attack')
      const bare = [
        { type: 'visual', spriteSetId: 'none', spriteId: 0 },
        { type: 'movement', tilesPerSec: 4 },
      ]
      const game = await before([sign(), goose([8, 5])], [], { figures: { h1: bare } })
      expect([game.other(), game.icon()]).toStrictEqual(['Lift', undefined])
      game.putDown(ME)
      expect([game.carried(ME), game.swings()]).toStrictEqual(['sign', 0])
    })

    await it('says so as soon as the enemy comes or goes, though nobody moves from their tile', async () => {
      const game = await before([sign(), goose([11, 11])])
      const enemy = game.thing('goose') as Actor
      const { x, y } = enemy.pos.clone()
      expect(game.other()).toBe('Lift')
      enemy.pos.setTo(8 * 16, 5 * 16)
      game.frame(2)
      expect(game.other()).toBe(null)
      enemy.pos.setTo(x, y)
      game.frame(2)
      expect(game.other()).toBe('Lift')
    })

    await it('is only what one looks at', async () => {
      const game = await before([sign()])
      game.look(ME, 'down')
      expect([game.word(), game.other()]).toStrictEqual(['Read', null])
      game.putDown(ME)
      expect([game.carried(ME), game.swings()]).toStrictEqual([null, 1])
    })

    await it('can have a list that only talks, and be read more than once', async () => {
      const flag = { type: 'flag-is', flag: 'day', equals: true } as const
      // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
      const talks = doing({ id: 'if', type: 'if', condition: flag, then: [say('day')], otherwise: [say('night')] })
      const game = await before([talks])
      expect([game.word(), game.other()]).toStrictEqual(['Read', 'Lift'])
      const once = await before([sign({ type: 'trigger', on: 'action-button', once: true })])
      for (let times = 0; times < 2; times++) {
        expect(once.word()).toBe('Read')
        once.use(ME)
        expect(once.isReading()).toBe(true)
        once.readOut()
      }
      expect(once.other()).toBe('Lift')
    })
  })

  await describe('what is no thing to read', async () => {
    if (!DOM_AVAILABLE) return
    const set: ActionData = { id: 'set', type: 'set-flag', flag: 'seen', value: true }
    const inside: ActionData = {
      id: 'if',
      type: 'if',
      condition: { type: 'flag-is', flag: 'seen', equals: true },
      // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
      then: [say('again')],
      otherwise: [say('first'), set],
    }
    const closed: Readonly<Record<string, NonNullable<Field['things']>[number]>> = {
      'a list that changes something': doing(say('a bell'), set),
      'a list that does so on one of its ways': doing(inside),
      'a question, whose answer is remembered': doing({ id: 'ask', type: 'ask', prompt: 'Ring it?', options: [] }),
      'somebody with a name': stone('sign', [6, 5], { ...NOTE, speaker: 'Olaf' }),
      'somebody who goes about': sign({ type: 'npc-route', behavior: 'wander', radius: 1 }),
      'a door': sign({ type: 'teleport', targetMapId: 'cave', targetTileX: 1, targetTileY: 1 }),
    }
    for (const [what, thing] of Object.entries(closed)) {
      await it(`${what} is never lifted`, async () => {
        const game = await before([thing])
        expect(game.other()).toBe(null)
        game.putDown(ME)
        expect(game.carried(ME)).toBe(null)
      })
    }
  })
}
