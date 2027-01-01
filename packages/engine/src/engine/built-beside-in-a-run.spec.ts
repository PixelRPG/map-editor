/** A map somebody goes to who is not at this screen is built over several frames, and nobody notices any of it before it is done. */

import { describe, expect, it } from '@gjsify/unit'
import type { Engine as ExcaliburEngine } from 'excalibur'
import { EntityStatesComponent, PlacementIdComponent } from '../components/index.ts'
import { heroOf } from '../services/heroes.ts'
import { livingMaps } from '../services/scene-life.ts'
import { isTileOpen } from '../services/tile-entry.ts'
import { EngineEvent } from '../types/index.ts'
import { LONGEST_TURN_MS, SLICE_MS } from '../utils/in-slices.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'
import { later, play, SECOND } from './seated-rig.ts'
import { ME, tileOf } from './two-heroes-rig.ts'

const WALL = [4, 5] as const
const AT = { tileX: 5, tileY: 5 }
const put = (id: string, tileX: number) => ({ id, defId: id, layerId: 'ground', tileX, tileY: 2 }) as never
const LOOKS = { type: 'visual', spriteSetId: 'none', spriteId: 0 }
const IS_MET = { type: 'flag-is', flag: 'met' }
const only = (value: boolean) => ({ type: 'presence', when: value ? IS_MET : { type: 'not', of: IS_MET } })

/** I am in the room with somebody who is about to go to the cave. */
async function leaving(more: readonly string[] = []) {
  const game = await play([SECOND], {
    caveWalls: [WALL],
    figures: {
      ...Object.fromEntries(more.map((id) => [id, [LOOKS]])),
      crate: [LOOKS],
      ghost: [LOOKS, only(true)],
      guard: [LOOKS, only(false)],
    },
  })
  const { engine, maps } = game
  const gate = game.data.entityLibrary?.find(({ id }) => id === 'crate')
  if (gate) gate.states = [{ id: 'open', name: 'Open', when: IS_MET, components: [] }] as never
  engine.setRuntimeMode(false)
  maps.cave.objectPlacements = ['crate', 'ghost', 'guard', ...more].map((id, index) => put(id, index + 1))
  await engine.loadMap('room')
  engine.setRuntimeMode(true)
  game.frame(2)
  const { loader } = engine as unknown as { loader: ProjectLoader }
  const excalibur = engine.excalibur as ExcaliburEngine & { isRunning: boolean }
  // A frame is a turn, as in a game that is seen.
  Object.assign(excalibur, { isRunning: true })
  const room = game.scene()
  return {
    ...game,
    room,
    /** How many listen to what the maps say. */
    listeners: () =>
      Object.values((engine.events as unknown as { listeners: Record<string, readonly unknown[]> }).listeners).flat()
        .length,
    /**
     * SECOND goes, and `meanwhile` is what happens in frame `when` of those the map takes. Answers how many it took.
     * Every bit takes a whole slice here, so each of them is a frame of its own. No turn ends without
     * a frame, as it does after {@link LONGEST_TURN_MS} where nobody looks at the page: a computer that
     * stands still for `longMs` takes as many.
     */
    async go(meanwhile: () => void = () => {}, when = 0, longMs = 0) {
      const { now } = performance
      const { setTimeout: soon } = globalThis
      globalThis.setTimeout = ((then: () => void, ms?: number) =>
        soon(ms === LONGEST_TURN_MS ? () => {} : then, ms)) as typeof setTimeout
      // A whole number: with a fraction a step may be rounded to a little less than a slice, and two bits share a frame.
      let time = Math.ceil(now.call(performance))
      performance.now = () => {
        time += SLICE_MS
        return time
      }
      let isOver = false
      const going = loader.playElsewhere('cave', [SECOND], AT).finally(() => {
        isOver = true
        performance.now = now
        globalThis.setTimeout = soon
      })
      let frames = 0
      await later()
      while (!isOver) {
        const cave = loader.mapElsewhere('cave')
        // At any moment they are on one of the two, and that one is played.
        const isThere = cave !== undefined && heroOf(cave, SECOND) !== null
        if (!isThere && frames < when) expect(heroOf(room, SECOND) === null).toBe(false)
        expect(livingMaps(excalibur).length).toBe(cave ? 2 : 1)
        if (frames++ === when) meanwhile()
        if (longMs > 0 && frames === 3) await new Promise((resolve) => soon(resolve, longMs))
        excalibur.emit('postframe', {} as never)
        await later()
      }
      return { has: await going, frames }
    },
    cave: () => loader.mapElsewhere('cave'),
    things: () =>
      loader
        .mapElsewhere('cave')
        ?.world.entities.flatMap((entity) => entity.get(PlacementIdComponent)?.id ?? [])
        .sort(),
  }
}

/** Play `one` anew for every frame the map takes, with the number of it. */
async function inEveryFrame(one: (game: Awaited<ReturnType<typeof leaving>>, when: number) => Promise<void>) {
  const { frames } = await (await leaving()).go()
  for (let when = 0; when < frames; when++) await one(await leaving(), when)
}

export default async () => {
  await describe('a map that is built beside the one on the screen', async () => {
    if (!DOM_AVAILABLE) return

    await it('takes several frames, and has its walls and things when they come', async () => {
      const { go, cave, things, room, engine } = await leaving()
      const { has, frames } = await go()
      // The tiles of three planes are bits as well, and there is a turn between the parts.
      expect([has, frames > 6]).toStrictEqual([true, true])
      // Each thing that stands on a map is a bit of its own.
      const more = await leaving(['barrel', 'bush'])
      expect((await more.go()).frames).toBe(frames + 2)
      expect(more.things()).toStrictEqual(['barrel', 'bush', 'crate', 'guard'])
      const scene = cave()
      const hero = scene && heroOf(scene, SECOND)
      expect([heroOf(room, SECOND), hero ? tileOf(hero) : null]).toStrictEqual([null, [5, 5]])
      expect(things()).toStrictEqual(['crate', 'guard'])
      const map = engine.gameProjectResource?.maps.get('cave')
      expect(map ? [isTileOpen(map, ...WALL), isTileOpen(map, 5, 5)] : null).toStrictEqual([false, true])
    })

    await it('is as the run is when they come, and not as it was when it was begun', async () => {
      await inEveryFrame(async ({ go, things, cave, engine }, when) => {
        await go(() => engine.mapEvents?.emit(EngineEvent.FLAG_SET, { flag: 'met', value: true }), when)
        expect(things()).toStrictEqual(['crate', 'ghost'])
        const crate = cave()?.world.entities.find((entity) => entity.get(PlacementIdComponent)?.id === 'crate')
        expect(crate?.get(EntityStatesComponent)?.activeStateId).toBe('open')
      })
    })

    await it('has who belongs there from its second step on, when the run changed the moment they came', async () => {
      const { go, things, engine, frame } = await leaving()
      await go()
      expect(things()).toStrictEqual(['crate', 'guard'])
      engine.mapEvents?.emit(EngineEvent.FLAG_SET, { flag: 'met', value: true })
      // In the first one the heroes are put down, as on every map.
      frame(2)
      expect(things()).toStrictEqual(['crate', 'ghost'])
    })

    await it('takes as many frames on a computer that stands still for a moment', async () => {
      const { frames } = await (await leaving()).go()
      const { go, things, engine } = await leaving()
      const change = () => void engine.mapEvents?.emit(EngineEvent.FLAG_SET, { flag: 'met', value: true })
      expect((await go(change, frames - 1, 2 * LONGEST_TURN_MS)).frames).toBe(frames)
      expect(things()).toStrictEqual(['crate', 'ghost'])
    })

    await it('leaves nothing behind when the run ends meanwhile', async () => {
      for (const end of ['stop', 'restart', 'anew'] as const) {
        const { go, engine, cave, frame } = await leaving()
        const { has } = await go(() => {
          if (end === 'anew') void engine.newGame()
          else engine.setRuntimeMode(false)
          if (end === 'restart') engine.setRuntimeMode(true)
        })
        await engine.whenSettled()
        frame(2)
        // A new game waits for its turn, and ends it then.
        expect([has, cave(), livingMaps(engine.excalibur).length]).toStrictEqual([end === 'anew', undefined, 1])
      }
    })

    await it('is given up when they have gone meanwhile, and can be begun again', async () => {
      await inEveryFrame(async ({ go, sit, cave, room, listeners }, when) => {
        const before = listeners()
        const { has } = await go(() => sit(), when)
        expect(has).toBe(false)
        expect([cave(), heroOf(room, ME) === null]).toStrictEqual([undefined, false])
        // What was built of it hears nothing any more.
        expect(listeners() <= before).toBe(true)
        sit(SECOND)
        expect((await go()).has).toBe(true)
      })
    })

    await it('keeps its walls when the game is given to somebody meanwhile', async () => {
      const { go, engine } = await leaving()
      const give = () => {
        for (const { id } of engine.gameProjectResource?.data.maps ?? []) engine.releaseMap(id)
      }
      await go(give)
      give()
      const map = engine.gameProjectResource?.maps.get('cave')
      expect(map && isTileOpen(map, ...WALL)).toBe(false)
    })
  })
}
