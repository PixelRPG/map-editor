/** The field with things to carry, played by people at devices of their own, for the specs about it. */

import type { Actor, Scene } from 'excalibur'
import {
  CarriableComponent,
  CarriesComponent,
  PlacementIdComponent,
  PlayerActorComponent,
  TileTransformComponent,
} from '../components/index.ts'
import type { Weather } from '../play-line/made-up-line.fixture.ts'
import { sceneInWords } from '../play-line/two-devices.fixture.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { arriveAt } from '../services/hero-arrival.ts'
import { heroesIn, heroOf } from '../services/heroes.ts'
import type { Facing } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import type { InputIntent } from '../utils/player-input.ts'
import { leftBehindOn } from './left-behind-rig.ts'
import { together } from './over-a-line-rig.ts'
import { SECOND, THIRD } from './seated-rig.ts'
import { type Field, ME, type Tile } from './two-heroes-rig.ts'

export const IDLE: InputIntent = { moveX: 0, moveY: 0, actionHeld: false, attackHeld: false }

export async function carriedOverLine(guests: number, ground: Partial<Field>, weather?: Weather) {
  const run = await together(guests, { ...ground, canCarry: true }, weather)
  const led = () => run.leader.scene()
  const heroThere = (playerId: string): Actor => {
    const hero = heroOf(led(), playerId)
    if (!hero) throw new Error(`${playerId} has no hero`)
    return hero
  }
  const device = (playerId: string) => run.devices[playerId === SECOND ? 0 : 1]
  return {
    ...run,
    device,
    /** `playerId` stands there and looks that way, and everybody sees it. */
    async stand(playerId: string, at: Tile, facing: Facing, ms?: number) {
      const scene = led()
      arriveAt({ scene, mapResource: scene.mapResource, events: scene.mapEvents }, heroThere(playerId), {
        tileX: at[0],
        tileY: at[1],
      })
      run.leader.frame()
      heroThere(playerId).get(PlayerActorComponent).facing = facing
      await run.pass(ms)
    },
    /** The one who leads presses the action button. */
    use(playerId: string): void {
      const { lastTileX, lastTileY, facing } = heroThere(playerId).get(PlayerActorComponent)
      const press = { playerId, tileX: lastTileX ?? 0, tileY: lastTileY ?? 0, facing }
      run.engine.mapEvents?.emit(EngineEvent.PLAYER_ACTION_PRESSED, press)
    },
    /** A guest presses a button at their own device. */
    async press(playerId: string, button: 'actionHeld' | 'attackHeld' = 'actionHeld') {
      const { wish } = device(playerId)
      Object.assign(wish, { [button]: true })
      await run.pass(64)
      Object.assign(wish, IDLE)
      await run.pass()
    },
    /** The one who leads presses the other button. */
    async putDown() {
      Object.assign(run.mine, { attackHeld: true })
      await run.pass(64)
      Object.assign(run.mine, IDLE)
      await run.pass()
    },
    /** What is over whose head, by each device; the one that leads is the first. */
    heads: () => [led(), ...run.devices.map(({ game }) => game.scene())].map(overHeads),
    /** What a device shows otherwise than the one that leads. */
    differences(): string[] {
      const here = inWords(led())
      return run.devices.flatMap(({ game, along }, i) => {
        const there = inWords(game.scene())
        return [
          ...(along.problem ? [`${i}: ${along.problem}`] : []),
          ...here.filter((words) => !there.includes(words)).map((words) => `${i}, only led: ${words}`),
          ...there.filter((words) => !here.includes(words)).map((words) => `${i}, only shown: ${words}`),
        ]
      })
    },
  }
}

export const overHeads = (scene: Scene): string[] =>
  [ME, SECOND, THIRD].flatMap((playerId) => {
    const id = heroOf(scene, playerId)?.get(CarriesComponent)?.thing.get(PlacementIdComponent)?.id
    return id ? [`${playerId} ${id}`] : []
  })

/** With the tiles that stop somebody, which nobody sees in a body, and what stays behind. */
const inWords = (scene: MapScene): string[] => {
  const { columns, rows } = scene.mapResource.mapData
  const ground = scene.mapResource.getTileMapForPlane('ground')
  const solid = Array.from({ length: columns * rows }, (_, i) => [i % columns, Math.floor(i / columns)]).filter(
    ([x, y]) => ground?.getTile(x, y)?.isSolid,
  )
  return [...sceneInWords(scene), `solid ${solid.join(' ')}`, `left ${leftBehindOn(scene).join(' and ')}`]
}

/**
 * Looks at `scene` after every frame: each thing has to be over one head or on one tile. Tells what was
 * not so, and where one of them has been, one after the other.
 */
export function watchThings(scene: MapScene) {
  const faults: string[] = []
  const been = new Map<string, string[]>()
  const things = scene.world.queryManager.createQuery([CarriableComponent])
  const look = () => {
    for (const thing of things.entities) {
      const id = thing.get(PlacementIdComponent)?.id ?? ''
      const heads = heroesIn(scene).filter((hero) => hero.get(CarriesComponent)?.thing === thing)
      const at = thing.get(TileTransformComponent)
      const where = [
        ...heads.map((hero) => [ME, SECOND, THIRD].find((playerId) => heroOf(scene, playerId) === hero)),
        ...(at ? [`${at.tileX},${at.tileY}`] : []),
      ]
      if (where.length !== 1) faults.push(`${id} is at ${where.length} places: ${where.join(' and ')}`)
      const before = been.get(id) ?? []
      if (before.at(-1) !== where.join()) been.set(id, [...before, where.join()])
    }
  }
  scene.on('postupdate', look)
  return { faults, been: (id: string) => been.get(id) ?? [] }
}
