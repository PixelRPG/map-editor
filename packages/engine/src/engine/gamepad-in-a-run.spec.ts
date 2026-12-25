/** A game played with nothing but a gamepad: it walks, talks, hits and pauses. Really played, so it needs a canvas. */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Buttons, Logger } from 'excalibur'
import { StatsRuntimeComponent } from '../components/index.ts'
import { actorFoot } from '../services/actor-tile.ts'
import { watchGamepads } from '../services/gamepads.ts'
import { keyboardInUse, playingHand } from '../services/keyboard-seen.ts'
import { standInPad } from '../services/pad-for-specs.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { isRunPaused } from '../services/run-pause.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import type { GamepadLike } from '../utils/gamepad.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'

const TILE = 16

/** The hero looks down at a sign on their right, with an enemy two tiles on their left. */
async function play() {
  Logger.getInstance().clearAppenders()
  await loadPixelFont()
  const game = await open((maps) => {
    maps.room.columns = maps.room.rows = 12
  })
  const { engine, data } = game
  const add = (id: string, components: unknown[]) =>
    applyEntityUpsert(data, { id, name: id, components } as unknown as EntityDefinition)
  add('spawn', [{ type: 'spawn-point', spawnId: 'player' }])
  add('h1', [
    { type: 'visual', spriteSetId: 'none', spriteId: 0 },
    { type: 'movement', tilesPerSec: 6 },
    { type: 'weapon', damage: 1, reachTiles: 1, swingMs: 250 },
  ])
  add('sign', [
    { type: 'trigger', on: 'action-button' },
    { type: 'actions', actions: [{ id: 'say', type: 'show-text', text: 'Hello' }] },
    { type: 'collision' },
  ])
  add('guard', [
    { type: 'stats', maxHp: 9 },
    { type: 'hostile', behaviour: 'stationary', aggroTiles: 4, contactDamage: 0, respawn: false },
    { type: 'hurtbox' },
  ])
  applyGameSystemsSet(data, { 'combat-action': { enabled: true } })
  game.maps.room.objectPlacements = [
    { ...place('spawn', 5), tileY: 5 },
    { ...place('sign', 6), tileY: 5 },
    { ...place('guard', 3), tileY: 5 },
  ]
  engine.projectChanged()
  await engine.loadMap('room')
  let pads: (GamepadLike | null)[] = [null, standInPad()]
  watchGamepads(game.scene().engine, () => pads)
  engine.setRuntimeMode(true)
  game.frame(3)
  const heard = { talks: 0, swings: 0 }
  engine.events.on(EngineEvent.TRIGGER_FIRED, () => void heard.talks++)
  engine.events.on(EngineEvent.ATTACK_SWUNG, () => void heard.swings++)
  const hold = (held: Buttons[], frames = 1, stick?: [number, number]) => {
    pads = [null, standInPad(held, stick)]
    game.frame(frames)
  }
  return {
    ...game,
    heard,
    hold,
    press(...held: Buttons[]) {
      hold(held, 2)
      hold([], 2)
    },
    pullOut(frames: number) {
      pads = [null, null]
      game.frame(frames)
    },
    foot: () => ({ ...actorFoot(game.heroes()[0] as Actor) }),
    isTalking: () => engine.getRuntimeSnapshot()?.dialogueOpen,
    isPaused: () => isRunPaused(game.scene()),
    hp: () =>
      game
        .entities()
        .find((e) => e.has(StatsRuntimeComponent) && e.name !== 'player')
        ?.get(StatsRuntimeComponent)?.hp,
  }
}

export default async () => {
  await describe('a run with a gamepad', async () => {
    if (!DOM_AVAILABLE) return

    await it('goes where the stick or the d-pad points, and stands when the pad is pulled out', async () => {
      const game = await play()
      const from = game.foot()
      game.hold([], 20, [0, 0.4])
      const below = game.foot()
      expect(below.x).toBe(from.x)
      expect(below.y - from.y > TILE).toBe(true)
      game.hold([Buttons.DpadUp], 20)
      expect(below.y - game.foot().y > TILE).toBe(true)
      game.hold([], 5, [0, 1])
      game.pullOut(1)
      const left = game.foot()
      game.pullOut(20)
      expect(game.foot()).toStrictEqual(left)
    })

    await it('talks once for one press, and once more for another after the talk', async () => {
      const game = await play()
      game.hold([], 1, [1, 0])
      game.press(Buttons.Face1)
      expect([game.heard.talks, game.isTalking()]).toStrictEqual([1, true])
      // The page may still be written; the press that closes the box stays down.
      for (let i = 0; game.isTalking() && i < 5; i++) {
        game.hold([Buttons.Face1], 10)
        if (game.isTalking()) game.hold([], 2)
      }
      expect(game.isTalking()).toBe(false)
      game.hold([Buttons.Face1], 20)
      expect([game.heard.talks, game.isTalking(), game.heard.swings]).toStrictEqual([1, false, 0])
      game.hold([], 2)
      game.press(Buttons.Face1)
      expect(game.heard.talks).toBe(2)
    })

    await it('hits with another button, which does not talk', async () => {
      const game = await play()
      game.hold([], 8, [-1, 0])
      const before = game.hp()
      game.hold([Buttons.Face3], 10)
      expect([game.heard.swings, game.heard.talks]).toStrictEqual([1, 0])
      game.hold([], 20)
      expect(game.hp()).toBe((before ?? 0) - 1)
    })

    await it('pauses with start, and what closes the menu neither hits, talks nor walks', async () => {
      const game = await play()
      game.hold([], 1, [1, 0])
      game.press(Buttons.Start)
      expect(game.isPaused()).toBe(true)
      const from = game.foot()
      // "Continue" is the first row. The other button and the stick are down as well when it is taken.
      const all = [Buttons.Face1, Buttons.Face3]
      game.hold([Buttons.Face3], 1, [0.9, 0])
      game.hold(all, 20, [0.9, 0])
      expect(game.isPaused()).toBe(false)
      expect([game.heard.swings, game.heard.talks, game.foot()]).toStrictEqual([0, 0, from])
      // Let go of and pressed again, each is heard.
      game.hold([], 2)
      game.press(Buttons.Face3)
      expect(game.heard.swings).toBe(1)
      game.press(Buttons.Start)
      expect(game.isPaused()).toBe(true)
      game.press(Buttons.Start)
      expect(game.isPaused()).toBe(false)
    })

    await it('counts as the hand that plays once it is used, and not while it lies there', async () => {
      const game = await play()
      const engine = game.scene().engine
      expect(playingHand(engine)).toBe('keys')
      game.hold([], 3, [0.1, 0])
      expect(playingHand(engine)).toBe('keys')
      game.hold([], 1, [1, 0])
      expect([playingHand(engine), keyboardInUse(engine)]).toStrictEqual(['pad', false])
    })
  })
}
