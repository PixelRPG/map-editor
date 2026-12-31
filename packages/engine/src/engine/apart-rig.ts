/** A played project in which somebody plays on a map beside the screen, at a device of their own. */

import type { Actor } from 'excalibur'
import { DialogueStateComponent, InputSourceComponent, PlacementIdComponent } from '../components/index.ts'
import { heroOf } from '../services/heroes.ts'
import { steerOverLine } from '../services/line-hands.ts'
import { setLineSeatAway } from '../services/line-seats.ts'
import { livingMaps } from '../services/scene-life.ts'
import { seatPlayers } from '../services/seats.ts'
import { applyGameSystemsSet } from '../sync/project-operations.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import type { RoutineDefinition } from '../types/data/routines.ts'
import { EngineEvent } from '../types/index.ts'
import { combatSession } from '../utils/combat.ts'
import { SessionState } from '../utils/session-state.ts'
import type { ProjectLoader } from './project-loader.ts'
import { later, play, SECOND } from './seated-rig.ts'
import { type Field, ME } from './two-heroes-rig.ts'

/** Where they come in. */
export const WHERE = [6, 5] as const
/** Hurts whoever touches it. */
const SLIME = [
  { type: 'visual', spriteSetId: 'none', spriteId: 0 },
  { type: 'stats', maxHp: 3 },
  { type: 'hurtbox' },
  { type: 'hostile', behaviour: 'chase', aggroTiles: 3, contactDamage: 1, respawn: false },
]

export interface Apart {
  readonly others?: readonly string[]
  /** Who is in the room with me. */
  readonly here?: readonly string[]
  /** Where an enemy is in the cave. */
  readonly slimeAt?: readonly [number, number]
  /** Whose list there is in the cave: somebody of `figures`, two tiles above where they come in. */
  readonly tells?: string
  /** More things in the cave. */
  readonly things?: Field['things']
  /** What there is in the room. */
  readonly inRoom?: Field['things']
  readonly figures?: Field['figures']
  readonly tasks?: Field['tasks']
  /** Things of the game beside its own. */
  readonly items?: readonly ItemDefinition[]
  readonly routines?: readonly RoutineDefinition[]
  /** Things can be carried away. */
  readonly canCarry?: Field['canCarry']
  /** With what a game for several has beside the heroes: who plays, and the news about them. */
  readonly isForSeveral?: boolean
}

/** I am in the room, and `others` in the cave, each at a device of their own. */
export async function apart({
  others = [SECOND],
  here = [],
  slimeAt,
  tells,
  things = [],
  inRoom,
  figures,
  tasks,
  items = [],
  routines = [],
  canCarry,
  isForSeveral = false,
}: Apart = {}) {
  const everybody = [...others, ...here]
  const game = await play(everybody, {
    figures: { slime: SLIME, ...figures, ...Object.fromEntries(things.map((one) => [one.id, one.components])) },
    things: inRoom,
    tasks,
    getsUp: false,
    canCarry,
  })
  const { engine, maps } = game
  engine.setRuntimeMode(false)
  game.data.items?.push(...items)
  game.data.routines = [...routines]
  const [tileX, tileY] = slimeAt ?? []
  const put = (id: string, x?: number, y?: number) =>
    ({ id, defId: id, layerId: 'ground', tileX: x, tileY: y }) as never
  maps.cave.objectPlacements = [
    ...(slimeAt ? [put('slime', tileX, tileY)] : []),
    ...(tells ? [put(tells, WHERE[0], WHERE[1] - 2)] : []),
    ...things.map(({ id, at }) => put(id, ...at)),
  ]
  // A third map, which nobody has seen yet.
  maps.cellar = { ...structuredClone(maps.cave), id: 'cellar', name: 'cellar', objectPlacements: [] }
  game.data.maps.push({ id: 'cellar', name: 'Cellar', path: 'maps/cellar.json', type: 'map' } as never)
  if (isForSeveral) {
    const several = { 'game-ui': { enabled: true, config: { players: 4 } } }
    applyGameSystemsSet(game.data, { ...game.data.gameSystems, ...several })
    engine.projectChanged()
  }
  await engine.loadMap('room')
  engine.setRuntimeMode(true)
  const sit = (...playerIds: string[]) => {
    const seats = playerIds.map((playerId) => ({ playerId, source: { kind: 'line' } as const }))
    const mine = { playerId: ME, source: { kind: 'keyboard', part: 'whole' } as const }
    seatPlayers(engine.excalibur, seats.length > 0 ? [mine, ...seats] : [], ME)
  }
  const sticks: Record<string, readonly [number, number]> = {}
  for (const playerId of everybody) {
    steerOverLine(engine.excalibur, playerId, {
      begin: () => {},
      steer: (hero) => {
        const [moveX, moveY] = sticks[playerId] ?? [0, 0]
        Object.assign(hero.get(InputSourceComponent) ?? {}, { moveX, moveY })
      },
    })
  }
  sit(...everybody)
  game.frame(2)
  const { loader } = engine as unknown as { loader: ProjectLoader }
  await loader.playElsewhere('cave', others, { tileX: WHERE[0], tileY: WHERE[1] })
  const cave = loader.mapElsewhere('cave')
  if (!cave) throw new Error('nobody plays in the cave')
  game.frame(2)
  /** `playerId` sets off the thing `id` in the cave. */
  const setOff = (id: string | undefined, playerId: string) => {
    const thing = cave.world.entities.find((entity) => entity.get(PlacementIdComponent)?.id === id)
    if (!thing) throw new Error(`there is no ${id}`)
    cave.mapEvents.emit(EngineEvent.TRIGGER_FIRED, { entityId: thing.id, by: 'action-button', playerId })
  }
  /** Nothing comes from `playerId` any more, or `ms` = null: they are back. */
  const away = (playerId: string, ms: number | null = 0) => setLineSeatAway(engine.excalibur, playerId, ms, ME)
  return {
    ...game,
    loader,
    cave,
    setOff,
    /** How `playerId` holds their stick from now on. */
    steer: (playerId: string, stick: readonly [number, number]) => void Object.assign(sticks, { [playerId]: stick }),
    sit,
    away,
    back: (playerId: string) => away(playerId, null),
    there: (playerId: string) => heroOf(cave, playerId) as Actor,
    clock: () => combatSession(cave).nowMs,
    text: () => SessionState.get(cave, DialogueStateComponent),
    /** `playerId` sets off the list of `tells`. */
    tell: (playerId = SECOND) => setOff(tells, playerId),
    say: () => cave.mapEvents.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Drip.', playerId: SECOND } as never),
    hurtThere: (playerId: string, amount: number) =>
      cave.mapEvents.emit(EngineEvent.DAMAGE_DEALT, { target: { playerId }, amount }),
    maps: () => livingMaps(engine.excalibur).length,
    saved: async () => {
      await later()
      return game.files.splice(0)
    },
  }
}
