/** A played project in which everybody is seated the real way, by `Engine.setSeats`, and steers with their own device. */

import { type Actor, type Buttons, Keys } from 'excalibur'
import { LearnedComponent, PlayerComponent, StatsRuntimeComponent } from '../components/index.ts'
import type { ParsedSaveFile, SaveFile } from '../format/save-file.ts'
import { arriveAt } from '../services/hero-arrival.ts'
import { watchGamepads } from '../services/gamepads.ts'
import { type SaveStore, SaveWrite } from '../services/save-store.ts'
import { EngineEvent } from '../types/index.ts'
import { standInPad } from '../utils/gamepad.fixture.ts'
import type { Seat } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import type { ProjectLoader } from './project-loader.ts'
import { type Field, field, ME, type Screen, showOn, type Tile, tileOf } from './two-heroes-rig.ts'

export const [SECOND, THIRD, FOURTH] = ['player-2', 'player-3', 'player-4']
/** Of me, who has the keyboard, and these with a gamepad each. */
export const seatsOf = (...others: string[]): Seat[] => [
  { playerId: ME, source: { kind: 'keyboard', part: 'whole' } },
  ...others.map((playerId, i) => ({ playerId, source: { kind: 'gamepad', place: i + 1 } as const })),
]
export const door = (id: string, at: Tile, targetMapId = 'cave', [targetTileX, targetTileY]: Tile = [6, 6]) => ({
  id,
  at,
  components: [
    { type: 'trigger', on: 'walk-onto' },
    { type: 'teleport', targetMapId, targetTileX, targetTileY },
  ],
})
/** Something that is down for as long as somebody stands on it: one thing for on, one for off. */
export const plate = (at: Tile) =>
  (['walk-onto', 'walk-off'] as const).map((on) => ({
    id: `plate-${on}`,
    at,
    components: [
      { type: 'trigger', on },
      { type: 'actions', actions: [{ id: on, type: 'set-flag', flag: 'plate-down', value: on === 'walk-onto' }] },
    ],
  }))
export const keysOf = ([x, y]: [number, number]): Keys[] => [
  ...(x === 0 ? [] : [x > 0 ? Keys.Right : Keys.Left]),
  ...(y === 0 ? [] : [y > 0 ? Keys.Down : Keys.Up]),
]
export const later = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** A run in which `others` play beside me, each at a stand-in of their real device. */
export async function play(others: string[], { screen, ...ground }: Partial<Field> & { screen?: Screen } = {}) {
  const game = await field({ start: [5, 5], ...ground })
  const { engine } = game
  game.data.items?.push({ id: 'sword', name: 'Sword', kind: 'gear', slot: 'hand' })
  const files: SaveFile[] = []
  const store = {
    async read(): Promise<ParsedSaveFile | null> {
      return null
    },
    async write(_slot: string, file: SaveFile) {
      files.push(structuredClone(file))
      return SaveWrite.Written
    },
  }
  // As `Engine` does it, whose constructor a played project goes without.
  const { loader } = engine as unknown as { loader: ProjectLoader }
  engine.events.on(EngineEvent.TELEPORT_REQUESTED, (door) => loader.teleport(door))
  engine.setSaveStore(() => store as unknown as SaveStore)
  const held = new Set<Keys>()
  const pads = [null, ...[1, 2, 3].map(() => standInPad([], [0, 0], { id: 'pad' }))]
  watchGamepads(game.scene().engine, () => pads)
  Object.assign(game.scene().engine.input, {
    keyboard: { isHeld: (key: Keys) => held.has(key), wasPressed: () => false, getKeys: () => [...held] },
  })
  if (screen) showOn(game.scene().engine, screen)
  engine.setSeats(seatsOf(...others))
  await engine.loadMap('room')
  engine.setRuntimeMode(true)
  game.frame(2)
  const find = (playerId: string) =>
    game.heroes().find((one) => one.isActive && one.get(PlayerComponent)?.playerId === playerId) as Actor | undefined
  const heroOf = (playerId: string) => {
    const hero = find(playerId)
    if (!hero) throw new Error(`${playerId} has no hero`)
    return hero
  }
  return {
    ...game,
    files,
    store,
    find,
    heroOf,
    sit(...playerIds: string[]) {
      engine.setSeats(seatsOf(...playerIds))
      game.frame()
    },
    /** From now on `playerId` stands there. */
    put(playerId: string, [tileX, tileY]: Tile) {
      const scene = game.scene()
      arriveAt({ scene, mapResource: scene.mapResource, events: scene.mapEvents }, heroOf(playerId), { tileX, tileY })
      game.frame(2)
    },
    /** The gamepad of `playerId` is pulled out. */
    pull(playerId: string) {
      pads[engine.seats.findIndex((seat) => seat.playerId === playerId)] = null
    },
    holdKeys(keys: readonly Keys[]) {
      held.clear()
      for (const key of keys) held.add(key)
    },
    /** Who has found out how to hit. */
    learned: () => [...(SessionState.get(game.scene(), LearnedComponent)?.swung ?? [])],
    /** Where everybody is, me first. */
    places: () => engine.seats.map(({ playerId }) => tileOf(heroOf(playerId))),
    /** From now on `playerId` holds their stick that way, or lets go of it. */
    hold(playerId: string, stick: [number, number] = [0, 0]) {
      const place = engine.seats.findIndex((seat) => seat.playerId === playerId)
      if (place > 0) pads[place] = standInPad([], stick, { id: 'pad' })
      else {
        held.clear()
        for (const key of keysOf(stick)) held.add(key)
      }
    },
    /** From now on `playerId` holds these buttons of their gamepad, and their stick that way. */
    press(playerId: string, buttons: readonly Buttons[], stick: [number, number] = [0, 0]) {
      const place = engine.seats.findIndex((seat) => seat.playerId === playerId)
      if (place > 0) pads[place] = standInPad(buttons, stick, { id: 'pad' })
    },
    /** `playerId` walks that way for so many frames, by their own device. */
    walk(playerId: string, stick: [number, number], frames: number) {
      const place = engine.seats.findIndex((seat) => seat.playerId === playerId)
      if (place > 0) pads[place] = standInPad([], stick, { id: 'pad' })
      else for (const key of keysOf(stick)) held.add(key)
      game.frame(frames)
      held.clear()
      if (place > 0) pads[place] = standInPad([], [0, 0], { id: 'pad' })
      game.frame()
    },
    hp: (playerId: string) => heroOf(playerId).get(StatsRuntimeComponent)?.hp,
    hurt: (playerId: string, amount: number) =>
      engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, { target: { playerId }, amount }),
    give(playerId: string, itemId: string, gold: number) {
      engine.mapEvents?.emit(EngineEvent.ITEM_PICKED_UP, { itemId, qty: 1, playerId })
      engine.mapEvents?.emit(EngineEvent.GOLD_CHANGE_REQUESTED, { amount: gold, playerId })
    },
    player: (playerId: string) => engine.getRuntimeSnapshot()?.players[playerId],
    async save() {
      engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await later()
      const file = files.at(-1)
      if (!file) throw new Error('nothing was saved')
      return structuredClone(file)
    },
    async load(file: SaveFile) {
      const failure = await engine.loadSave(file)
      if (failure) throw new Error(failure)
      game.frame()
    },
    /** `playerId` steps onto that tile, as the system that walks them says. */
    step: (playerId: string, [tileX, tileY]: Tile) =>
      engine.mapEvents?.emit(EngineEvent.PLAYER_TILE_CHANGED, {
        playerId,
        tileX,
        tileY,
        previous: null,
        facing: 'down',
      }),
    async arrived() {
      await engine.whenSettled()
      await later()
      await later()
      game.frame()
    },
  }
}
