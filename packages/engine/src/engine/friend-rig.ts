/** A small played project for the specs about who comes along. */

import { expect } from '@gjsify/unit'
import { type Actor, Logger } from 'excalibur'
import {
  CompanionComponent,
  MenuStateComponent,
  PlacementIdComponent,
  TileTransformComponent,
  TouchInputComponent,
} from '../components/index.ts'
import type { SaveFile } from '../format/save-file.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { actorFootOffset, actorTile } from '../services/actor-tile.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { topMenuPage } from '../services/menu-state.ts'
import { applyEntityUpsert, applyFlagUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import type { Condition } from '../types/data/Condition.ts'
import type { EntityDefinition, Facing } from '../types/data/index.ts'
import type { MoveStep } from '../types/data/move-route.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { heard } from '../utils/heard.fixture.ts'
import { open, place } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
export const JOIN = { id: 'join', type: 'friend-join', target: 'this' }
export const LEAVE = { id: 'leave', type: 'friend-leave' }
export const say = (text: string) => ({ id: `say-${text}`, type: 'show-text', text })
export const asks = (condition: Condition, then: unknown[], otherwise: unknown[]) => ({
  id: 'asks',
  type: 'if',
  condition,
  then,
  otherwise,
})
export const at = (id: string, tileX: number, tileY: number, defId = id) => ({ ...place(id, tileX, defId), tileY })
export const walk = (dir: Facing, tiles = 1): MoveStep => ({ kind: 'walk', dir, tiles })
const MOVES: Record<Facing, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }

export interface Cast {
  /** What Ann's list does. */
  actions?: unknown[]
  components?: unknown[]
  on?: boolean
  /** The hero has a weapon and Ann is somebody who could be fought. */
  fighting?: boolean
  /** What Ann does as an enemy. */
  behaviour?: string
  /** What somebody is called in German. */
  german?: Record<string, string>
  /** More people in the room, all with "Comes along": Cleo at (3, 3) and Dan at (2, 4). */
  crowd?: boolean
  /** Water right of column 2, in both maps. */
  water?: boolean
  /** In the cave a crate at (3, 2) and a plate at (2, 3). */
  thingsInCave?: boolean
}

/**
 * Two maps of 6 × 6. The hero begins at (1, 1), Ann lives right beside them
 * at (2, 1) and Ben at (4, 4), all in the room.
 */
export async function play({
  actions = [JOIN],
  components = [],
  on = true,
  water = false,
  fighting = false,
  // One who chases the hero would not be talked to.
  behaviour = 'stationary',
  crowd = false,
  german = {},
  thingsInCave = false,
}: Cast = {}) {
  Logger.getInstance().clearAppenders()
  const game = await open((maps) => {
    for (const map of Object.values(maps)) {
      map.layers[0].sprites = Array.from({ length: 36 }, (_, i) => ({
        x: i % 6,
        y: Math.floor(i / 6),
        spriteSetId: 'tiles',
        spriteId: water && i % 6 > 2 ? 1 : 0,
      }))
    }
  })
  const { engine, data, maps } = game
  const { loader } = engine as unknown as {
    loader: Pick<ProjectLoader, 'teleport'> & {
      resource: { spriteSetResources: Map<string, SpriteSetResource>; maps: Map<string, unknown> }
    }
  }
  loader.resource.spriteSetResources.set('tiles', {
    data: {
      id: 'tiles',
      sprites: [
        { id: 0, tileProperties: { walkable: true } },
        { id: 1, tileProperties: { walkable: true, surface: 'water' } },
      ],
    },
    sprites: {},
    animations: {},
  } as unknown as SpriteSetResource)
  const define = (id: string, components: unknown[], states?: unknown[]) =>
    applyEntityUpsert(data, {
      id,
      name: id,
      names: german[id] && { de: german[id] },
      components,
      states,
    } as unknown as EntityDefinition)
  const person = (actions: unknown[], more: unknown[] = []) => [
    { type: 'movement', tilesPerSec: 4 },
    { type: 'collision' },
    { type: 'trigger', on: 'action-button' },
    { type: 'actions', actions },
    ...more,
  ]
  define('h1', [
    { type: 'visual', spriteSetId: 'none', spriteId: 0 },
    { type: 'movement', tilesPerSec: 4 },
    ...(fighting ? [{ type: 'stats', maxHp: 3 }, { type: 'hurtbox' }, { type: 'weapon' }] : []),
  ])
  define('spawn', [{ type: 'spawn-point', spawnId: 'player' }])
  const enemy = { type: 'hostile', behaviour, aggroTiles: 9, contactDamage: 1, respawn: false }
  const foe = [{ type: 'stats', maxHp: 1 }, { type: 'hurtbox' }, enemy]
  define('ann', person(actions, fighting ? [...components, ...foe] : components))
  define('ben', person([JOIN]))
  if (crowd) for (const id of ['cleo', 'dan']) define(id, person([JOIN]))
  define('crate', [{ type: 'collision' }])
  applyFlagUpsert(data, { id: 'met', name: 'met', kind: 'yes-no', initial: false, scope: 'game' })
  const enabled = { companion: on, swimming: water, 'combat-action': fighting }
  applyGameSystemsSet(
    data,
    Object.fromEntries(
      Object.entries(enabled).map(([id, on]) => [
        id,
        { enabled: on, ...(id === 'combat-action' && { config: { heroGetsUp: true } }) },
      ]),
    ),
  )
  maps.room.objectPlacements = [at('spawn', 1, 1), at('p-ann', 2, 1, 'ann'), at('p-ben', 4, 4, 'ben')]
  if (crowd) maps.room.objectPlacements.push(at('p-cleo', 3, 3, 'cleo'), at('p-dan', 2, 4, 'dan'))
  maps.cave.objectPlacements = [at('spawn', 1, 1)]
  define('plate', [{ type: 'trigger', on: 'walk-onto' }])
  if (thingsInCave) maps.cave.objectPlacements.push(at('p-crate', 3, 2, 'crate'), at('p-plate', 2, 3, 'plate'))
  engine.projectChanged()
  await engine.loadMap('room')
  // The rig stands in for the engine's constructor, which does this.
  engine.events.on(EngineEvent.TELEPORT_REQUESTED, (to) =>
    loader.teleport(to.targetMapId, to.targetTileX, to.targetTileY, to.facing),
  )
  engine.setSaveStore(memorySaves())
  const said: string[] = []
  engine.events.on(EngineEvent.SHOW_TEXT_REQUESTED, ({ text }) => void said.push(heard(text)))

  const thing = (id: string) =>
    game.entities().filter((e) => e.isActive && e.get(PlacementIdComponent)?.id === id) as Actor[]
  const hero = () => game.heroes()[0] as Actor
  const tileOf = (actor: Actor | undefined) => {
    if (!actor) return null
    const { tileX, tileY } = actorTile(actor.pos.x, actor.pos.y, actorFootOffset(actor), 16, 16)
    return [tileX, tileY]
  }
  const rig = {
    ...game,
    said,
    loadedMaps: loader.resource.maps,
    hero,
    define,
    thing,
    ann: () => thing('p-ann')[0] as Actor,
    where: (id: string) => thing(id).map(tileOf),
    heroAt: () => tileOf(hero()),
    friend: () => engine.getRuntimeSnapshot()?.players.local?.friend ?? null,
    follows: () =>
      game
        .entities()
        .filter((e) => e.isActive && e.get(CompanionComponent)?.following)
        .sort((a, b) => (a.get(CompanionComponent)?.place ?? 0) - (b.get(CompanionComponent)?.place ?? 0))
        .map((e) => e.get(PlacementIdComponent)?.id),
    /** Everybody in the line and the tile they are on, the first one behind the hero first. */
    line: () => rig.follows().map((id) => `${id?.slice(2)} ${rig.where(id ?? '')[0]}`),
    start() {
      engine.setRuntimeMode(true)
      game.frame(3)
    },
    /** Steer the hero `tiles` on, the way a thumb does. */
    steer(dir: Facing, tiles = 1, each?: () => void) {
      const touch = SessionState.get(game.scene(), TouchInputComponent)
      const from = tileOf(hero()) ?? [0, 0]
      const [dx, dy] = MOVES[dir]
      const goal = { x: (from[0] + dx * tiles + 0.5) * 16, y: (from[1] + dy * tiles + 0.5) * 16 }
      for (let i = 0; i < 40 * tiles; i++) {
        const y = hero().pos.y + actorFootOffset(hero())
        if ((goal.x - hero().pos.x) * dx + (goal.y - y) * dy <= 0) break
        if (touch) Object.assign(touch, { moveX: dx, moveY: dy })
        game.frame()
        each?.()
      }
      if (touch) Object.assign(touch, { moveX: 0, moveY: 0 })
      game.frame()
    },
    /** Let everybody get where they are going. */
    rest: () => game.frame(60),
    talk(id = 'p-ann') {
      const [target] = thing(id)
      const { tileX, tileY } = target.get(TileTransformComponent) as TileTransformComponent
      engine.events.emit(EngineEvent.PLAYER_ACTION_PRESSED, {
        playerId: 'local',
        tileX: tileX - 1,
        tileY,
        facing: 'right',
      })
      game.frame(3)
    },
    /** Put the text box away. */
    read() {
      engine.events.emit(EngineEvent.DIALOGUE_CLOSED, {} as never)
      game.frame(2)
    },
    async go(map: string, tileX = 3, tileY = 3) {
      await engine.loadMap(map, { keepRuntimeMode: true, spawnOverride: { tileX, tileY, facing: 'right' } })
      game.frame(3)
    },
    async save(): Promise<SaveFile> {
      engine.events.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      const content = await engine.saveStore?.read('1')
      if (!content || !('file' in content)) throw new Error('nothing was saved')
      return structuredClone(content.file)
    },
    async load(file: SaveFile) {
      expect(await engine.loadSave(file)).toBe(null)
      game.frame(3)
    },
    page() {
      const menu = SessionState.get(game.scene(), MenuStateComponent)
      if (!menu) throw new Error('no menu')
      return topMenuPage(menu)
    },
    /** Press what a thumb presses, once. */
    press(what: Partial<TouchInputComponent>) {
      const touch = SessionState.get(game.scene(), TouchInputComponent)
      if (!touch) throw new Error('nothing to touch')
      Object.assign(touch, what)
      game.frame()
      Object.assign(touch, { moveX: 0, moveY: 0, actionHeld: false, attackHeld: false })
      game.frame()
    },
    openTeam() {
      engine.pauseRun()
      game.frame()
      const to = rig.page().rows.findIndex(({ id }) => id === 'team')
      if (to < 0) throw new Error('no team row')
      while (rig.page().cursor !== to) rig.press({ moveY: 1 })
      rig.press({ actionHeld: true })
    },
  }
  return rig
}

/** A run in which Ann has just come along. */
export async function together(cast?: Cast) {
  const game = await play(cast)
  game.start()
  game.talk()
  return game
}

export const ANN = { mapId: 'room', placementId: 'p-ann', entityId: 'ann' }
