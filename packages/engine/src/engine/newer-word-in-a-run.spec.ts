/** What whoever leads changes in the library while something is built, read or brought, at either device: the newer word counts. */

import { describe, expect, it } from '@gjsify/unit'
import { PlacementIdComponent } from '../components/index.ts'
import { livingMaps } from '../services/scene-life.ts'
import { applyEntityUpsert } from '../sync/project-operations.ts'
import type { EntityDefinition, SpriteSetData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { base64ToBytes } from '../utils/base64.ts'
import type { Turns } from '../utils/in-slices.ts'
import { friendBefore, keepSheetsBack, speaks, thing } from './library-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'
import { GUEST } from './two-devices-rig.ts'

const PICTURE = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const COAT = {
  ...{ version: '1.0.0', id: 'coat', name: 'Coat', kind: 'character' },
  image: { id: 'coat', path: 'coat.png', type: 'image' },
  ...{ spriteWidth: 1, spriteHeight: 1, columns: 1, rows: 1 },
  sprites: [{ id: 0, col: 0, row: 0 }],
} as unknown as SpriteSetData

type Line = ReturnType<Awaited<ReturnType<typeof friendBefore>>['newLine']>

/** The next call of `name` waits until it is let go; those after it do not. */
function hold(object: object, name: string) {
  const all = object as Record<string, (...args: unknown[]) => Promise<unknown>>
  const real = all[name].bind(object)
  let go = () => {}
  const isFree = new Promise<void>((resolve) => {
    go = resolve
  })
  const held = { isBusy: false, go: () => go() }
  all[name] = async (...args) => {
    all[name] = real
    held.isBusy = true
    await isFree
    return real(...args)
  }
  return held
}

/** The leader builds, and a friend comes, with a place at the door, whose game is the one from before the run. */
async function building() {
  const rig = await friendBefore(speaks('Old'), {
    onOpened: ({ engine }, isLeader) => {
      const { loader } = engine as unknown as { loader: object }
      if (isLeader) Object.assign(loader, { hostPicture: () => base64ToBytes(PICTURE) })
    },
  })
  const { engine, data, pass, leader, guest } = rig
  for (const { game } of [leader, guest])
    game.maps.cave.objectPlacements = [{ id: 'far', defId: 'thing', layerId: 'ground', tileX: 3, tileY: 3 }]
  rig.leave()
  await pass(300)
  let line: Line | null = null
  const join = (isBack: boolean) => {
    line = rig.newLine()
    engine.together.lead(line.host, { name: 'Fox', place: 1, isBack })
    return guest.game.engine.together.playAlong(line.guest)
  }
  const loaderOf = (one: typeof leader) => (one.game.engine as unknown as { loader: ProjectLoader }).loader
  return {
    ...rig,
    loaderOf,
    /** Somebody new has their hero as soon as whoever leads is on the map, who builds again then. */
    async comes(ms = 1200) {
      engine.buildInRun(false)
      const along = join(false)
      await pass(ms)
      engine.buildInRun(true)
      return along
    },
    lose: () => line?.hangUp(),
    comeBack: () => join(true),
    /** The coat as the leader has it from now on, and nobody is told at once. */
    nameCoat(name: string) {
      keepSheetsBack(engine)
      void engine.spriteSetsChanged('coat', () => ({ ...COAT, name }))
    },
    /** A sheet made in this run, which the leader has read and no friend has who comes later. */
    async addCoat() {
      data.spriteSets = [...data.spriteSets, { id: 'coat', path: 'coat.json', type: 'spriteset', firstGid: 1 }]
      await engine.gameProjectResource?.takeSheet('coat', COAT, `data:image/png;base64,${PICTURE}`)
      void engine.spriteSetsChanged('coat', () => COAT)
      await pass(300)
    },
    says: (words: string) => rig.edit((project) => void applyEntityUpsert(project, thing(speaks(words)))),
    takesDoor: () =>
      leader.game.scene().mapEvents.emit(EngineEvent.TELEPORT_REQUESTED, {
        ...{ targetMapId: 'cave', targetTileX: 6, targetTileY: 6 },
        playerId: GUEST,
      }),
    /** What the library says of the thing, at the leader and at the friend. */
    words: () => rig.runProjects().map((project) => wordsIn(project?.entityLibrary?.find(({ id }) => id === 'thing'))),
  }
}

const wordsIn = (entity: EntityDefinition | undefined) => /"text":"(\w+)"/.exec(JSON.stringify(entity) ?? '')?.[1]
/** The words of the thing in the cave, as its body has them there. */
function wordsInCave({ game }: { game: { scene(): { engine: object } } }) {
  const cave = livingMaps(game.scene().engine).find(
    (map) => (map as unknown as { mapResource: { mapData: { id: string } } }).mapResource.mapData.id === 'cave',
  )
  const body = cave?.world.entities.find((one) => one.isActive && one.get(PlacementIdComponent)?.id === 'far')
  const actions = body?.getComponents().map((part) => (part as { actions?: unknown }).actions)
  return /"text":"(\w+)"/.exec(JSON.stringify(actions) ?? '')?.[1]
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('the newer word of whoever leads', async () => {
    await it('is in the scene a friend is told again after they got a sheet', async () => {
      const problems: unknown[] = []
      // It is changed as they ask for it, and while it is on its way.
      for (const ms of [120, 180]) {
        const rig = await building()
        await rig.addCoat()
        const along = await rig.comes(ms)
        rig.nameCoat('Long coat')
        await rig.pass(1500)
        problems.push(along.problem)
      }
      expect(problems).toStrictEqual([null, null])
    })

    await it('is brought to a friend who got something for that map before, and comes back to it', async () => {
      const rig = await building()
      await rig.addCoat()
      const along = await rig.comes()
      await rig.goTo('cave')
      expect([along.problem, rig.guest.game.engine.currentMapId]).toStrictEqual([null, 'cave'])
      rig.nameCoat('Long coat')
      await rig.says('New')
      await rig.goTo('room')
      expect([along.problem, rig.guest.game.engine.currentMapId]).toStrictEqual([null, 'room'])
    })

    await it('is on the map that is built for a friend in that moment', async () => {
      const rig = await building()
      const along = await rig.comes()
      const loader = rig.loaderOf(rig.leader) as unknown as Record<
        'makeSceneInSlices',
        (map: unknown, start: unknown, turns: Turns) => Promise<unknown>
      >
      const make = loader.makeSceneInSlices.bind(loader)
      let waits = 0
      // Nothing is held: this is the frame every map waits for between its things and its beginning.
      loader.makeSceneInSlices = (map, start, turns) =>
        make(map, start, {
          ...turns,
          next: () => {
            if (++waits === 2) {
              applyEntityUpsert(rig.data, thing(speaks('New')))
              rig.engine.projectChanged()
            }
            return turns.next()
          },
        })
      rig.takesDoor()
      await rig.pass(1500)
      expect([waits >= 2, rig.guest.game.engine.currentMapId, along.problem]).toStrictEqual([true, 'cave', null])
      expect([wordsInCave(rig.leader), wordsInCave(rig.guest)]).toStrictEqual(['New', 'New'])
    })

    await it('stands once on the map whoever leads is just going to', async () => {
      const rig = await building()
      await rig.comes()
      rig.engine.buildInRun(false)
      rig.leader.game.maps.cave.objectPlacements?.push({
        id: 'late',
        defId: 'late',
        layerId: 'ground',
        tileX: 2,
        tileY: 2,
      })
      const shown = hold(rig.engine.excalibur, 'goToScene')
      rig.leader.game.scene().mapEvents.emit(EngineEvent.TELEPORT_REQUESTED, {
        ...{ targetMapId: 'cave', targetTileX: 6, targetTileY: 6 },
      })
      await rig.pass(900)
      expect(shown.isBusy).toBe(true)
      await rig.edit((data) => void applyEntityUpsert(data, { ...thing(speaks('New')), id: 'late' }))
      shown.go()
      await rig.pass(1500)
      const late = rig.leader.game
        .entities()
        .filter((one) => one.isActive && one.get(PlacementIdComponent)?.id === 'late')
      expect([rig.engine.currentMapId, late.length]).toStrictEqual(['cave', 1])
    })

    for (const busy of ['building a map', 'reading a sheet'] as const)
      await it(`counts for a friend whose line broke while they were ${busy}, and who is back`, async () => {
        const rig = await building()
        await rig.comes()
        const { gameProjectResource } = rig.guest.game.engine
        const held =
          busy === 'building a map'
            ? hold(rig.loaderOf(rig.guest), 'lookOn')
            : hold(gameProjectResource as object, 'takeSheet')
        if (busy === 'building a map') rig.takesDoor()
        else {
          rig.data.spriteSets = [
            ...rig.data.spriteSets,
            { id: 'coat', path: 'coat.json', type: 'spriteset', firstGid: 1 },
          ]
          void rig.engine.spriteSetsChanged('coat', () => COAT)
        }
        await rig.pass(900)
        expect(held.isBusy).toBe(true)
        await rig.says('Older')
        rig.lose()
        await rig.pass(200)
        await rig.says('New')
        const along = rig.comeBack()
        await rig.pass(600)
        held.go()
        await rig.pass(1500)
        expect([along.problem, along.isLooking, rig.words()]).toStrictEqual([null, true, ['New', 'New']])
      })
  })
}
