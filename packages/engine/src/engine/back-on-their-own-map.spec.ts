/** Whoever was on a map of their own when the run was saved comes back to it, after a crash and when a save is loaded. */

import { describe, expect, it } from '@gjsify/unit'
import type { Scene } from 'excalibur'
import { StatsRuntimeComponent } from '../components/index.ts'
import type { SaveFile } from '../format/save-file.ts'
import { whose } from '../services/hero-arrival.ts'
import { heroesIn, heroOf } from '../services/heroes.ts'
import { SaveLoadFailure } from '../services/save-load.ts'
import { isHeld, livingMaps } from '../services/scene-life.ts'
import { EngineEvent } from '../types/index.ts'
import { until } from '../until.test-data.ts'
import { type Apart, apart } from './apart-rig.ts'
import { afterACrash } from './crash-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'
import { SECOND, THIRD } from './seated-rig.ts'
import { GUEST } from './two-devices-rig.ts'
import { ME, tileOf } from './two-heroes-rig.ts'

const IN_THE_CAVE = { tileX: 7, tileY: 3 }
const RIGHT = { moveX: 1, moveY: 0 }

const whoIsOn = (scene?: Scene) => (scene ? heroesIn(scene).map(whose) : null)

/** Fox was in the cave, and the leader in the room. */
async function foxWasInTheCave(change?: (file: SaveFile) => void) {
  const run = await afterACrash(
    {},
    {},
    {
      change,
      before: async ({ leader, pass }) => {
        const { loader } = leader.game.engine as unknown as { loader: ProjectLoader }
        expect(await loader.playElsewhere('cave', [GUEST], IN_THE_CAVE)).toBe(true)
        await pass(300)
      },
    },
  )
  const { loader } = run.engine as unknown as { loader: ProjectLoader }
  const cave = () => loader.mapElsewhere('cave')
  /** It opens in slices of real time, in as many frames as this machine needs, and the guest follows. */
  const opened = async () => {
    for (const { game } of [run.leader, run.guest]) {
      const { loader } = game.engine as unknown as { loader: ProjectLoader }
      await until(() => !loader.isChanging)
      await run.pass(300)
    }
  }
  const level = () => {
    const scene = cave()
    return scene && heroOf(scene, GUEST)?.get(StatsRuntimeComponent)?.level
  }
  const there = () => {
    const scene = cave()
    const hero = scene && heroOf(scene, GUEST)
    return hero ? tileOf(hero) : null
  }
  return { ...run, cave, opened, there, level, maps: () => livingMaps(run.engine.excalibur).length }
}

/** I am in the room and `others` in the cave, everybody at a device of their own, and that is saved and loaded. */
async function loadedApart(how: Apart = {}, change?: (file: SaveFile) => void) {
  const game = await apart(how)
  const { cave, engine, frame, loader, files } = game
  frame(3)
  cave.mapEvents.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
  await until(() => files.length > 0)
  const [file] = files.splice(0)
  change?.(file)
  const load = async () => {
    expect(await engine.loadSave(file)).toBe(null)
    await until(() => !loader.isChanging)
    frame(3)
  }
  return { ...game, file, load, now: () => loader.mapElsewhere('cave') }
}

export default async () => {
  await describe('a run that goes on after a crash, with somebody who was on another map', async () => {
    if (!DOM_AVAILABLE) return

    await it('keeps that map as it was until they are back, and there they play on', async () => {
      const run = await foxWasInTheCave(({ record }) => {
        record.players[GUEST].components = { stats: { level: 3, exp: 1 } }
      })
      expect(run.expects()).toBe(true)
      await run.opened()
      const cave = run.cave()
      expect([run.maps(), cave && isHeld(cave), run.there(), run.hero(run.leader, GUEST)]).toStrictEqual([
        2,
        true,
        [7, 3],
        null,
      ])
      const back = await run.comes(run.fox.ticket)
      await run.opened()
      expect([back.plays, run.guest.game.engine.currentMapId, run.engine.currentMapId]).toStrictEqual([
        GUEST,
        'cave',
        'room',
      ])
      expect([run.cave() === cave, whoIsOn(cave), whoIsOn(run.leader.game.scene())]).toStrictEqual([
        true,
        [GUEST],
        [ME],
      ])
      expect([run.level(), run.bags()]).toStrictEqual([3, [{}, { apple: 2 }]])
      run.guest.wish = RIGHT
      await run.pass(600)
      expect((run.there()?.[0] ?? 0) > IN_THE_CAVE.tileX).toBe(true)
    })

    await it('finds them there however fast they are back', async () => {
      const run = await foxWasInTheCave()
      run.expects()
      const seen = new Set<string>()
      run.eachFrame(() => {
        for (const playerId of whoIsOn(run.leader.game.scene()) ?? []) seen.add(playerId)
      })
      await run.comes(run.fox.ticket)
      await run.opened()
      expect([[...seen], run.there()]).toStrictEqual([[ME], [7, 3]])
    })

    await it('has no hero for them anywhere until that map is open, however long it takes', async () => {
      const run = await foxWasInTheCave()
      const resource = run.engine.gameProjectResource as NonNullable<typeof run.engine.gameProjectResource>
      const loadMap = resource.loadMap.bind(resource)
      let open = () => {}
      const isTime = new Promise<void>((resolve) => {
        open = resolve
      })
      resource.loadMap = async (mapId) => {
        if (mapId === 'cave') await isTime
        return loadMap(mapId)
      }
      run.expects()
      await run.comes(run.fox.ticket)
      expect([run.maps(), run.there(), whoIsOn(run.leader.game.scene())]).toStrictEqual([1, null, [ME]])
      open()
      await run.opened()
      expect([run.maps(), run.there(), whoIsOn(run.leader.game.scene())]).toStrictEqual([2, [7, 3], [ME]])
      expect(run.guest.game.engine.currentMapId).toBe('cave')
    })

    await it('lets the map go when nobody waits for them any more, and gives the first player their things', async () => {
      const run = await foxWasInTheCave()
      run.expects()
      await run.opened()
      expect(run.maps()).toBe(2)
      run.engine.together.doorKeeps([])
      await run.pass(300)
      expect([run.maps(), run.cave(), run.bags()]).toStrictEqual([1, undefined, [{ apple: 2 }, {}]])
    })

    await it('brings them in beside the first player when their map is gone', async () => {
      const run = await foxWasInTheCave(({ record }) => {
        record.players[GUEST].mapId = 'deleted'
      })
      run.expects()
      await run.comes(run.fox.ticket)
      await run.opened()
      expect([run.maps(), whoIsOn(run.leader.game.scene())]).toStrictEqual([1, [ME, GUEST]])
    })

    await it('finds them where they were though the map of the first player is gone', async () => {
      const run = await foxWasInTheCave(({ record }) => {
        record.players[ME].mapId = 'deleted'
      })
      run.expects()
      await run.opened()
      expect([run.engine.currentMapId, run.there()]).toStrictEqual(['room', [7, 3]])
    })
  })

  await describe('a save in which people were apart', async () => {
    if (!DOM_AVAILABLE) return

    await it('leads everybody who is in to where they were', async () => {
      const { load, now, cave, scene, frame, steer } = await loadedApart({ others: [SECOND, THIRD] }, ({ record }) => {
        record.players[SECOND].components = { stats: { level: 1, exp: 0, hp: 2 } }
        Object.assign(record.players[THIRD], { tileX: 2, tileY: 6 })
      })
      const places = () => [SECOND, THIRD].map((id) => tileOf(heroOf(now() as Scene, id) as never))
      const hearts = () => heroOf(now() as Scene, SECOND)?.get(StatsRuntimeComponent)?.hp
      const before = [tileOf(heroOf(cave, SECOND) as never), [2, 6]]
      await load()
      expect([now() !== cave, whoIsOn(scene()), whoIsOn(now())]).toStrictEqual([true, [ME], [SECOND, THIRD]])
      expect([places(), hearts()]).toStrictEqual([before, 2])
      steer(SECOND, [1, 0])
      frame(40)
      expect(places()[0][0] > before[0][0]).toBe(true)
    })

    await it('has whoever was with the first player where they were, from the first frame on', async () => {
      const { file, engine, scene, now, loader, frame } = await loadedApart({ here: [THIRD] }, ({ record }) => {
        Object.assign(record.players[THIRD], { tileX: 2, tileY: 6 })
      })
      expect(await engine.loadSave(file)).toBe(null)
      frame(1)
      expect([whoIsOn(scene()), tileOf(heroOf(scene(), THIRD) as never)]).toStrictEqual([
        [ME, THIRD],
        [2, 6],
      ])
      await until(() => !loader.isChanging)
      expect(whoIsOn(now())).toStrictEqual([SECOND])
    })

    await it('tells no story there again', async () => {
      const drip = {
        id: 'drip',
        at: [2, 2] as const,
        components: [
          { type: 'trigger', on: 'auto' },
          { type: 'actions', actions: [{ id: 'count', type: 'change-counter', flag: 'drip', amount: 1 }] },
        ],
      }
      const { load, frame, engine } = await loadedApart({ things: [drip] as never })
      const told = () => Number(engine.getRuntimeSnapshot()?.flags.drip)
      const before = told()
      expect(before > 0).toBe(true)
      await load()
      frame(8)
      expect(told()).toBe(before)
    })

    await it('has each where they were, also who gets their seat when that map is played already', async () => {
      const { load, loader, now, cave, sit, frame } = await loadedApart({ others: [SECOND, THIRD] })
      const before = tileOf(heroOf(cave, THIRD) as never)
      sit(SECOND)
      await load()
      expect(whoIsOn(now())).toStrictEqual([SECOND])
      sit(SECOND, THIRD)
      loader.waitWhereTheyWere(THIRD)
      await until(() => !loader.isChanging)
      frame(3)
      expect([whoIsOn(now()), tileOf(heroOf(now() as Scene, THIRD) as never)]).toStrictEqual([[SECOND, THIRD], before])
    })

    await it('brings them in beside the first player who has gone to that map meanwhile', async () => {
      const { load, loader, engine, scene, sit, frame, maps } = await loadedApart({ here: [THIRD] })
      sit(THIRD)
      await load()
      await engine.loadMap('cave', { keepRuntimeMode: true })
      sit(SECOND, THIRD)
      loader.waitWhereTheyWere(SECOND)
      await until(() => !loader.isChanging)
      frame(3)
      expect([maps(), whoIsOn(scene())?.includes(SECOND)]).toStrictEqual([1, true])
    })

    await it('brings them in beside the first player when that map cannot be loaded', async () => {
      const { load, now, scene, engine, frame } = await loadedApart()
      const resource = engine.gameProjectResource as NonNullable<typeof engine.gameProjectResource>
      const loadMap = resource.loadMap.bind(resource)
      resource.loadMap = async (mapId) => {
        if (mapId === 'cave') throw new Error('no such file')
        return loadMap(mapId)
      }
      await load()
      frame(3)
      expect([now(), whoIsOn(scene())]).toStrictEqual([undefined, [ME, SECOND]])
    })

    await it('leaves whoever sits at this screen beside the first player', async () => {
      const { load, now, scene, engine } = await loadedApart()
      engine.setSeats([
        { playerId: ME, source: { kind: 'keyboard', part: 'whole' } },
        { playerId: SECOND, source: { kind: 'gamepad', place: 0 } },
      ])
      await load()
      expect([now(), whoIsOn(scene())]).toStrictEqual([undefined, [ME, SECOND]])
    })

    await it('puts them on the spawn point when somebody has built a wall where they were', async () => {
      const { load, now } = await loadedApart({}, ({ record }) => {
        Object.assign(record.players[SECOND], { tileX: 900, tileY: 900 })
      })
      await load()
      expect(whoIsOn(now())).toStrictEqual([SECOND])
      const [x, y] = tileOf(heroOf(now() as Scene, SECOND) as never)
      expect(x < 900 && y < 900).toBe(true)
    })

    await it('brings them in beside the first player when the load fails and the run of before goes on', async () => {
      const { file, engine, loader, frame, scene, now } = await loadedApart()
      const { goToScene } = engine.excalibur
      engine.excalibur.goToScene = async () => {
        throw new Error('no picture')
      }
      expect(await engine.loadSave(file)).toBe(SaveLoadFailure.Failed)
      engine.excalibur.goToScene = goToScene
      await until(() => !loader.isChanging)
      frame(3)
      expect([now(), whoIsOn(scene())]).toStrictEqual([undefined, [ME, SECOND]])
    })

    await it('is over with the run: in the next one nobody is led to where they were in the save', async () => {
      const { load, engine, loader, frame, now } = await loadedApart()
      const isLedAway = async () => {
        loader.waitWhereTheyWere(SECOND)
        await until(() => !loader.isChanging)
        frame(3)
        return now() !== undefined
      }
      await load()
      engine.setRuntimeMode(false)
      engine.setRuntimeMode(true)
      expect(await isLedAway()).toBe(false)
      await load()
      await engine.newGame()
      expect(await isLedAway()).toBe(false)
    })

    await it('leaves nobody without a hero when the run is stopped while the map opens', async () => {
      const { file, engine, loader, frame, scene, now } = await loadedApart()
      expect(await engine.loadSave(file)).toBe(null)
      engine.setRuntimeMode(false)
      await until(() => !loader.isChanging)
      engine.setRuntimeMode(true)
      frame(3)
      expect([now(), whoIsOn(scene())]).toStrictEqual([undefined, [ME, SECOND]])
    })
  })
}
