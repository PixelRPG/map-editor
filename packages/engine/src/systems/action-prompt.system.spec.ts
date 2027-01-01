/**
 * When the word for the action in reach comes, changes and goes. The hero is
 * put where a case needs it, and told about it the way `PlayerSystem` does.
 */

import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import { type Component, type Engine, Entity, EventEmitter, Scene } from 'excalibur'

import {
  CompanionComponent,
  ControlLockComponent,
  DialogueComponent,
  EventActionsComponent,
  HudStateComponent,
  MoveRouteComponent,
  NpcRouteComponent,
  PlayerActorComponent,
  PlayerComponent,
  TeleportComponent,
  TileTransformComponent,
  TriggerComponent,
} from '../components/index.ts'
import { BUILT_IN_COMPONENT_SPECS } from '../entity/registry.ts'
import { actionTargets } from '../services/action-target.ts'
import { noteKeyboard, noteSeats } from '../services/keyboard-seen.ts'
import { seatPlayers } from '../services/seats.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { noteTouch } from '../services/scene-touch.ts'
import type { Facing } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { ACTION_PROMPT_SLOT, ActionPromptSystem } from './action-prompt.system.ts'
import { TriggerSystem } from './trigger.system.ts'

const LANGUAGES = { default: 'en', others: ['de', 'fr'] }

function thing(tileX: number, tileY: number, ...components: Component[]): Entity {
  return new Entity([
    new TileTransformComponent(tileX, tileY, 'ground'),
    components.find((c) => c instanceof TriggerComponent) ?? new TriggerComponent('action-button'),
    ...components.filter((c) => !(c instanceof TriggerComponent)),
  ])
}
const sign = (x: number, y: number, ...more: Component[]) => thing(x, y, new DialogueComponent(['Hello']), ...more)
const person = (x: number, y: number) => thing(x, y, new DialogueComponent(['Hello'], 'Mia'))

/** The hero on (5, 5), looking right. */
function game(...things: Entity[]) {
  return gameWithMaps(undefined, ...things)
}

/** The same, in a project that has these maps only. */
function gameWithMaps(mapIds: readonly string[] | undefined, ...things: Entity[]) {
  const scene = new Scene()
  const events = new EventEmitter<EngineEventMap>()
  const pc = new PlayerActorComponent({}, 'right', 32, 'idle-right')
  Object.assign(pc, { lastTileX: 5, lastTileY: 5 })
  const hero = new Entity([new PlayerComponent(), pc])
  for (const entity of [hero, ...things]) scene.world.add(entity)
  const trigger = new TriggerSystem(events)
  const system = new ActionPromptSystem(events, LANGUAGES, undefined, mapIds)
  for (const s of [trigger, system]) s.onInitialize(scene.world, scene)
  applyRuntimeMode(scene, true)

  const shown = () => {
    system.onUpdate(16)
    return SessionState.get(scene, HudStateComponent)?.values.get(ACTION_PROMPT_SLOT) ?? null
  }
  return {
    scene,
    events,
    hero,
    system,
    shown,
    turn(facing: Facing) {
      pc.facing = facing
      events.emit(EngineEvent.PLAYER_FACING_CHANGED, { playerId: 'local', facing })
    },
    step(tileX: number, tileY: number) {
      Object.assign(pc, { lastTileX: tileX, lastTileY: tileY })
      events.emit(EngineEvent.PLAYER_TILE_CHANGED, { playerId: 'local', tileX, tileY, previous: null })
    },
    press: () =>
      events.emit(EngineEvent.PLAYER_ACTION_PRESSED, { playerId: 'local', tileX: 5, tileY: 5, facing: pc.facing }),
  }
}

export default async () => {
  await describe('ActionPromptSystem', async () => {
    await it('says whose word it is, also when two things have the same', async () => {
      const [right, above] = [sign(6, 5), sign(5, 4)]
      const g = game(right, above)
      const about = () => SessionState.get(g.scene, HudStateComponent)?.about.get(ACTION_PROMPT_SLOT)
      expect(g.shown()).toBe('Read')
      expect(about()?.[0] === right && about()?.[1] === g.hero).toBe(true)
      g.turn('up')
      expect(g.shown()).toBe('Read')
      expect(about()?.[0] === above).toBe(true)
      g.step(5, 8)
      expect(g.shown()).toBe(null)
      expect(about()).toBe(undefined)
    })

    await it('names the thing the hero faces before one beside them', async () => {
      const g = game(sign(6, 5), person(5, 4))
      expect(g.shown()).toBe('Read')
      g.turn('up')
      expect(g.shown()).toBe('Talk')
      g.step(8, 5)
      expect(g.shown()).toBe(null)
    })

    await it('names a friend no more who begins to fight from where they stand', async () => {
      const friend = person(6, 5)
      const state = new CompanionComponent({ mapId: 'm', placementId: 'p', entityId: 'e' }, 'Ann', 0, {
        tileX: 6,
        tileY: 5,
      })
      friend.addComponent(state)
      const g = game(friend)
      expect(g.shown()).toBe('Talk')
      state.post = { tileX: 6, tileY: 5 }
      expect(g.shown()).toBe(null)
      state.post = null
      expect(g.shown()).toBe('Talk')
    })

    await it('offers no talk with somebody who chases the hero, and still with one who walks a round', async () => {
      for (const [behaviour, word] of [
        ['chase', null],
        ['patrol', 'Talk'],
        ['stationary', 'Talk'],
      ] as const) {
        const nils = person(6, 5)
        for (const part of [
          BUILT_IN_COMPONENT_SPECS.hostile.build({ type: 'hostile', behaviour }, {} as never),
        ].flat()) {
          if (part) nils.addComponent(part)
        }
        const g = game(nils)
        let talks = 0
        g.events.on(EngineEvent.TRIGGER_FIRED, () => talks++)
        g.press()
        expect([g.shown(), talks]).toStrictEqual([word, word ? 1 : 0])
      }
    })

    await it('names and fires the nearest thing beside or below the hero when they face none', async () => {
      const [own, side, behind, corner] = [person(5, 5), sign(5, 4), sign(4, 5), sign(4, 4)]
      const g = game(corner, behind, side, own)
      const fired: number[] = []
      g.events.on(EngineEvent.TRIGGER_FIRED, ({ entityId }) => void fired.push(entityId))
      for (const nearest of [own, side, behind, corner]) {
        g.turn('right')
        expect(g.shown()).toBe(nearest === own ? 'Talk' : 'Read')
        g.press()
        expect(fired).toStrictEqual([nearest.id])
        fired.length = 0
        g.scene.world.remove(nearest, false)
      }
      expect(g.shown()).toBe(null)
      g.press()
      expect(fired).toStrictEqual([])
    })

    await it('looks beside an open door that has nothing left to do', async () => {
      const g = game(thing(6, 5), person(5, 6))
      expect(g.shown()).toBe('Talk')
    })

    await it('is quiet about whoever follows until the hero faces them, and hears a press all the same', async () => {
      const dog = person(4, 5)
      dog.addComponent(new NpcRouteComponent([], undefined, 'follow'))
      const friend = person(5, 4)
      friend.addComponent(new CompanionComponent({} as never, 'Mia', 0, { tileX: 5, tileY: 4 }))
      const g = game(dog, friend)
      expect(g.shown()).toBe(null)
      const hero = { tileX: 5, tileY: 5, facing: 'right' } as const
      expect(actionTargets([dog, friend], hero, undefined)[0] === friend).toBe(true)
      expect(actionTargets([dog, friend, sign(4, 4)], hero, undefined)[0] !== friend).toBe(true)
      g.turn('left')
      expect(g.shown()).toBe('Talk')
    })

    await it('finds what a friend stands on before the friend', async () => {
      const friends = ['Mia', 'Rex'].map((name) => {
        const friend = person(6, 5)
        return friend.addComponent(new CompanionComponent({} as never, name, 0, { tileX: 6, tileY: 5 })), friend
      })
      const [ahead, keeper] = [sign(6, 5), person(5, 6)]
      const targets = (...things: Entity[]) => actionTargets(things, { tileX: 5, tileY: 5, facing: 'right' }, undefined)
      expect(targets(...friends, ahead)[0] === ahead).toBe(true)
      expect(targets(...friends, keeper)[0] === friends[0]).toBe(true)
      // On the hero's own tile, as after a door, they are the last ones meant.
      for (const friend of friends) Object.assign(friend.get(TileTransformComponent) ?? {}, { tileX: 5, tileY: 5 })
      expect(targets(...friends, keeper)[0] === keeper).toBe(true)
    })

    await it('finds whoever goes about before what they stand on, whichever was placed first', async () => {
      const wanderer = person(6, 5)
      wanderer.addComponent(new NpcRouteComponent([], undefined, 'wander'))
      const hole = sign(6, 5)
      for (const things of [
        [hole, wanderer],
        [wanderer, hole],
      ]) {
        expect(actionTargets(things, { tileX: 5, tileY: 5, facing: 'right' }, undefined)[0] === wanderer).toBe(true)
      }
      expect(game(hole, wanderer).shown()).toBe('Talk')
    })

    await it('names its key to somebody at a keyboard, and not where the button on the screen does', async () => {
      const g = game(sign(6, 5))
      const engine = {} as Engine
      g.scene.engine = engine
      expect(g.shown()).toBe('Read')
      noteKeyboard(engine)
      g.turn('right')
      expect(g.shown()).toBe('Space: Read')
      g.system.setLocale('de')
      expect(g.shown()).toBe('Leertaste: Lesen')
      noteTouch(engine)
      g.turn('right')
      expect(g.shown()).toBe('Lesen')
    })

    await it('names the key of the half somebody has', async () => {
      const g = game(sign(6, 5))
      const engine = {} as Engine
      g.scene.engine = engine
      seatPlayers(
        engine,
        [
          { playerId: 'local', source: { kind: 'keyboard', part: 'right' } },
          { playerId: 'ana', source: { kind: 'keyboard', part: 'left' } },
        ],
        'local',
      )
      noteSeats(engine)
      const said = (text: string) => ({ lines: [{ text, players: [1] }] })
      expect(g.shown()).toStrictEqual(said('Enter: Read'))
      g.system.setLocale('de')
      expect(g.shown()).toStrictEqual(said('Eingabetaste: Lesen'))
    })

    await it('offers nothing at a door whose map is gone', async () => {
      const door = (target: string) => thing(6, 5, new TeleportComponent(target, 0, 0))
      expect(gameWithMaps(['house'], door('house')).shown()).toBe('Enter')
      expect(gameWithMaps(['house'], door('cave')).shown()).toBe(null)
    })

    await it('does not look again while nothing happened', async () => {
      const board = sign(6, 5)
      const g = game(board)
      expect(g.shown()).toBe('Read')
      // Changed behind everybody's back: only polling would notice.
      Object.assign(board.get(TileTransformComponent) as TileTransformComponent, { tileX: 9 })
      expect(g.shown()).toBe('Read')
      g.events.emit(EngineEvent.NPC_TILE_CHANGED, { who: named(board) })
      expect(g.shown()).toBe(null)
    })

    await it('passes over what the button does not reach or what does nothing', async () => {
      const g = game(sign(6, 5, new TriggerComponent('walk-onto')), thing(6, 5), person(6, 5))
      expect(g.shown()).toBe('Talk')
    })

    await it('goes when the thing is taken away while shown', async () => {
      const board = sign(6, 5)
      const g = game(board)
      expect(g.shown()).toBe('Read')
      g.scene.world.remove(board, false)
      expect(g.shown()).toBe(null)
      g.scene.world.add(sign(6, 5))
      expect(g.shown()).toBe('Read')
    })

    await it('goes with the one use a thing had', async () => {
      const g = game(sign(6, 5, new TriggerComponent('action-button', true)))
      expect(g.shown()).toBe('Read')
      g.press()
      expect(g.shown()).toBe(null)
    })

    await it('follows a list a state swaps', async () => {
      const give = new EventActionsComponent([{ id: 'g', type: 'give-item', itemId: 'apple' }])
      const tree = thing(6, 5, give)
      const g = game(tree)
      expect(g.shown()).toBe('Take')
      tree.removeComponent(EventActionsComponent, true)
      tree.addComponent(new EventActionsComponent([{ id: 's', type: 'show-text', text: 'Bare.' }]))
      expect(g.shown()).toBe('Look')
    })

    await it('hides while the controls are taken, a route walks the hero or no run is on', async () => {
      const g = game(sign(6, 5))
      expect(g.shown()).toBe('Read')
      SessionState.set(g.scene, new ControlLockComponent())
      expect(g.shown()).toBe(null)
      SessionState.unset(g.scene, ControlLockComponent)
      expect(g.shown()).toBe('Read')
      g.hero.addComponent(new MoveRouteComponent([], false, 5, 5))
      expect(g.shown()).toBe(null)
      g.hero.removeComponent(MoveRouteComponent, true)
      expect(g.shown()).toBe('Read')
      applyRuntimeMode(g.scene, false)
      expect(g.shown()).toBe(null)
    })

    await it('speaks the language of the run, and the default where it has no word', async () => {
      const g = game(sign(6, 5))
      g.system.setLocale('de')
      expect(g.shown()).toBe('Lesen')
      g.system.setLocale('fr')
      expect(g.shown()).toBe('Read')
      g.system.setLocale(undefined)
      expect(g.shown()).toBe('Read')
    })

    await it('leaves nothing behind', async () => {
      const g = game(sign(6, 5))
      expect(g.shown()).toBe('Read')
      g.system.dispose()
      g.turn('right')
      expect(g.shown()).toBe(null)
    })
  })
}
