/**
 * A game plays the same every time: a run in which a lot has happened, one of
 * the ways back to the beginning, and then the two beginnings beside each
 * other. Whatever is new in a run and stays for the next one shows up here.
 */

import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import { Actor, Entity, TileMap } from 'excalibur'
import { GameOverStateComponent, PlacementIdComponent } from '../components/index.ts'
import { applyFlagUpsert, applyGameSystemsSet, applyItemUpsert } from '../sync/project-operations.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { at, play, say, walk } from './friend-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'

/** Parts that belong to Excalibur or lead back to the whole scene. */
const NOT_READ =
  /^(owner|_owner|scene|_scene|events|world|engine|logger|id|_id|entityId|game|ctx|mapResource|registry)$/
const NOT_A_STATE = /Query|Observable|Scene|Engine|Canvas|Sprite|Resource|Collider|Texture|Promise|Animation/
const EXCALIBURS_OWN =
  /^(Motion|Graphics|Body|Collider|Pointer|Actions|Transform|Debug|OffscreenIsometric|IsometricEntity)(Component|System)$|^CollisionSystem$/
/**
 * What the person knows by now, and no state of the game: the hint how to walk
 * (it comes once), with the prompt that makes room for it, and the cards of
 * the saves. A record counts its changes.
 */
const KNOWN_BY_NOW = /^(hud-|session-state .*(HudState|SaveCards))/
const COUNTERS = /^(_revision|seenRevision|heldRevision|resolutions)$/

function plain(value: unknown, depth = 0): unknown {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * 100) / 100 : String(value)
  if (value === null || typeof value !== 'object') return typeof value === 'function' ? undefined : value
  if (value instanceof Entity) return `<${value.get(PlacementIdComponent)?.id ?? 'entity'}>`
  if (depth > 4 || NOT_A_STATE.test(value.constructor?.name ?? '')) return '…'
  if (value instanceof Map || value instanceof Set) return [...value].map((one) => plain(one, depth + 1))
  if (Array.isArray(value)) return value.map((one) => plain(one, depth + 1))
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !NOT_READ.test(key) && !COUNTERS.test(key))
      .map(([key, one]) => [key, plain(one, depth + 1)]),
  )
}

type Game = Awaited<ReturnType<typeof lively>>

/** Everything the scene holds, one line for each part of it. */
function everythingIn(game: Game): Map<string, string> {
  const scene = game.scene()
  const seen = new Map<string, string>()
  const put = (key: string, value: unknown, depth = 0) => {
    if (KNOWN_BY_NOW.test(key)) return
    let free = key
    for (let i = 2; seen.has(free); i++) free = `${key} (${i})`
    seen.set(free, JSON.stringify(plain(value, depth)) ?? '')
  }
  for (const entity of scene.world.entities) {
    const name = entity.name.replace(/[#\d]+$/, '')
    if (entity instanceof TileMap) {
      put(
        `${name} solid`,
        entity.tiles.filter((tile) => tile.isSolid).map(({ x, y }) => [x, y]),
      )
      continue
    }
    const who = `${name} ${entity.get(PlacementIdComponent)?.id ?? ''}`
    put(`${who} active`, entity.isActive)
    if (entity instanceof Actor) {
      const { pos, z, vel, graphics } = entity
      put(`${who} place`, [pos.x, pos.y, z, vel.x, vel.y, graphics.isVisible, graphics.opacity])
    }
    for (const component of entity.getComponents()) {
      const type = component.constructor.name
      if (!EXCALIBURS_OWN.test(type)) put(`${who} ${type}`, component)
    }
  }
  const { pos, zoom } = scene.camera
  put('camera', [pos.x, pos.y, zoom])
  for (const system of scene.world.systemManager.systems) {
    const type = system.constructor.name
    // One level only: a system holds its own notes, and ways to everything else.
    if (!EXCALIBURS_OWN.test(type)) put(`system ${type}`, system, 3)
  }
  const { _listeners } = game.engine.events as unknown as { _listeners: Record<string, unknown[]> }
  for (const [event, listeners] of Object.entries(_listeners)) put(`heard ${event}`, listeners.length)
  return seen
}

function differences(before: Map<string, string>, after: Map<string, string>): string[] {
  return [...new Set([...before.keys(), ...after.keys()])]
    .filter((key) => before.get(key) !== after.get(key))
    .map((key) => `${key}: ${before.get(key)} → ${after.get(key)}`)
}

/** Friends, a gate, a key, an enemy, a scene that sends somebody off, and an evening. */
async function lively() {
  const game = await play({ crowd: true })
  const { data, maps, engine, define } = game
  applyItemUpsert(data, { id: 'key', name: 'Key', kind: 'key' })
  applyFlagUpsert(data, { id: 'open', name: 'open', kind: 'yes-no', initial: false, scope: 'thing' })
  const byHand = { type: 'trigger', on: 'action-button' }
  define('gate', [
    { type: 'collision' },
    byHand,
    { type: 'actions', actions: [{ id: 'o', type: 'set-flag', flag: 'open', value: true }] },
  ], [{ id: 'open', when: { flag: 'open' }, components: [{ type: 'collision', blocking: false }] }])
  define('key-item', [
    { type: 'item', itemId: 'key' },
    { type: 'trigger', on: 'walk-onto' },
  ])
  const body = [
    { type: 'visual', spriteSetId: 'none', spriteId: 0 },
    { type: 'movement', tilesPerSec: 4 },
  ]
  define('foe', [
    ...body,
    { type: 'collision' },
    { type: 'stats', maxHp: 1 },
    { type: 'hurtbox' },
    { type: 'hostile', behaviour: 'stationary', aggroTiles: 3, contactDamage: 1, respawn: false },
  ])
  const sendsBen = { id: 'm', type: 'move-route', target: 'placement', targetPlacementId: 'p-ben' }
  define('scene', [
    byHand,
    { type: 'actions', actions: [{ ...sendsBen, steps: [walk('left', 1), walk('up', 2)] }, say('there'), say('end')] },
  ])
  define('h1', [...body, { type: 'stats', maxHp: 3 }, { type: 'hurtbox' }, { type: 'weapon' }])
  applyGameSystemsSet(data, {
    companion: { enabled: true },
    'combat-action': { enabled: true, config: { heroGetsUp: false } },
    atmosphere: { enabled: true },
  })
  maps.room.mood = 'evening'
  maps.room.objectPlacements?.push(
    at('p-gate', 0, 3, 'gate'),
    at('p-key', 1, 3, 'key-item'),
    at('p-foe', 5, 0, 'foe'),
    at('p-scene', 0, 5, 'scene'),
  )
  engine.projectChanged()
  await engine.loadMap('room')
  game.start()
  return game
}

/** Ann comes along, the key is taken, the gate opened, the enemy beaten, and Ben is on his way while a text is open. */
function liveThrough(game: Game): void {
  const { events } = game.engine
  const act = (tileX: number, tileY: number) => {
    events.emit(EngineEvent.PLAYER_ACTION_PRESSED, { playerId: 'local', tileX, tileY, facing: 'left' })
    game.frame(5)
  }
  game.talk()
  game.steer('down', 2)
  game.frame(10)
  act(0, 3)
  game.steer('down', 1)
  game.press({ attackHeld: true })
  for (const foe of game.thing('p-foe')) events.emit(EngineEvent.DAMAGE_DEALT, { target: named(foe), amount: 9 })
  game.frame(5)
  act(0, 5)
  game.frame(15)
}

/** Ben arrives, and both texts of the scene are read. */
function hearTheEnd(game: Game): void {
  game.frame(100)
  game.read()
  game.read()
}

function lose(game: Game): void {
  hearTheEnd(game)
  game.engine.events.emit(EngineEvent.DAMAGE_DEALT, { target: named(game.hero()), amount: 99 })
  game.frame(100)
  expect(SessionState.get(game.scene(), GameOverStateComponent)).not.toBe(null)
}

const FROM_THE_START: Record<string, (game: Game) => Promise<unknown>> = {
  Restart: ({ engine }) => engine.restart(),
  'Stop and Restart': ({ engine }) => {
    engine.setRuntimeMode(false)
    return engine.restart()
  },
  'a door and Restart': async (game) => {
    await game.go('cave')
    await game.engine.restart()
  },
  'a pause and Restart': ({ engine, frame }) => {
    engine.pauseRun()
    frame(3)
    return engine.restart()
  },
  'losing and Restart': async (game) => {
    lose(game)
    await game.engine.restart()
  },
  'a new game': ({ engine }) => engine.newGame(),
  'a door and a new game': async (game) => {
    await game.go('cave')
    await game.engine.newGame()
  },
  'a loaded save and Restart': async (game) => {
    hearTheEnd(game)
    await game.load(await game.save())
    await game.engine.restart()
  },
  'the title page and a new game': async ({ engine, frame }) => {
    await engine.openGame()
    frame(3)
    await engine.newGame()
  },
}

export default async () => {
  await describe('a second run', async () => {
    if (!DOM_AVAILABLE) return

    for (const [way, goBack] of Object.entries(FROM_THE_START))
      await it(`begins like the first after ${way}`, async () => {
        const game = await lively()
        const first = everythingIn(game)
        liveThrough(game)
        expect([game.follows(), game.thing('p-key'), game.thing('p-foe')]).toStrictEqual([['p-ann'], [], []])
        await goBack(game)
        game.frame(3)
        expect(differences(first, everythingIn(game))).toStrictEqual([])
      })

    await it('goes on after Stop and Play, with nobody there twice', async () => {
      const game = await lively()
      liveThrough(game)
      const clock = () => Number(/"nowMs":(\d+)/.exec([...everythingIn(game).values()].join())?.[1])
      const before = clock()
      game.engine.setRuntimeMode(false)
      game.frame(2)
      expect(game.where('p-ann')).toStrictEqual([[2, 1]])
      game.engine.setRuntimeMode(true)
      game.frame(3)
      const ids = game
        .entities()
        .filter((one) => one.isActive)
        .map((one) => one.get(PlacementIdComponent)?.id)
        .filter((id) => id !== undefined)
      expect(ids.length).toBe(new Set(ids).size)
      expect([game.follows(), game.thing('p-key').length]).toStrictEqual([['p-ann'], 0])
      expect(clock() < before).toBe(true)
    })
  })
}
