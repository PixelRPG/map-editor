import { describe, expect, it } from '@gjsify/unit'
import { hiddenOn, type HiddenTest, type MapData, PaintCellsCommand, type SpriteSetData } from '@pixelrpg/engine'
import { DOM_AVAILABLE } from '@pixelrpg/engine/played-project'
import { openStage } from '@pixelrpg/engine/stage'

import { PictureKind, pictureKind } from './loose-picture.ts'
import { MadeWithSteps } from './made-with-steps.ts'
import { placesOfPicture, thingInstead, thingMade } from './painted-to-thing.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore, type ProjectStoreIo } from './project-store.ts'
import { type Side, twoGames, wait } from './two-games.test-data.ts'

const BALE = { spriteSetId: 'terrain', spriteId: 5 }
const grass = { spriteSetId: 'terrain', spriteId: 1 }
const bale = { ...BALE, solid: true }
const cell = (x: number, y: number, ...sprites: object[]) => sprites.map((sprite) => ({ x, y, ...sprite }))

/** A bale on the grass at 0, 1 and 2; on the third stands a lamp. */
const yard = (over: Record<string, object> = {}) =>
  ({
    layers: [
      { id: 'ground', visible: true, sprites: [0, 1, 2, 3].flatMap((x) => cell(x, 0, grass)), ...over.ground },
      {
        id: 'things',
        visible: true,
        plane: 'hero',
        sprites: [0, 1, 2].flatMap((x) => cell(x, 0, bale)),
        ...over.things,
      },
      { id: 'table', visible: true, plane: 'hero', sprites: cell(2, 0, { ...grass, spriteId: 9 }), ...over.table },
      { id: 'above', visible: true, plane: 'overlay', sprites: cell(1, 0, { ...grass, spriteId: 8 }), ...over.above },
    ],
    objectPlacements: [],
  }) as unknown as MapData
const nothing: HiddenTest = () => false
const columns = (map: MapData, isSolid = false, isHidden = nothing) =>
  placesOfPicture(map, BALE, isSolid, isHidden).map(({ tileX }) => tileX)

const IO = {
  writeText: () => true,
  pathInFolder: (folder: string, path: string) => folder + path,
  exists: () => false,
  readInFolder: () => null,
} as unknown as ProjectStoreIo

function storeOf(side: Side): ProjectStore {
  const store = new ProjectStore(IO)
  store.liveEngine = () => side.engine
  store.setProject({ resource: side.resource, editHistories: side.histories } as unknown as LoadedProject)
  store.setCollabSession(side.session)
  return store
}

/** Two bales painted over the grass of the open map, and a friend who has the same map open. */
async function painted() {
  const rig = await twoGames()
  await rig.join()
  const sides = [rig.host, rig.guest]
  for (const side of sides) await side.openMap('room')
  const [mine, theirs] = sides.map(storeOf)
  const { engine } = rig.host
  if (!engine) throw new Error('no engine')
  const cells = [2, 3].map((tileX) => ({ tileX, tileY: 0, sprites: [grass, bale], previousSprites: [] }))
  engine.executeCommand(new PaintCellsCommand({ layerId: 'ground', cells }))
  // Until the friend has them, too.
  await wait(20)
  const things = new MadeWithSteps()
  const map = () => {
    engine.releaseMap('room')
    return rig.host.map('room')
  }
  const before = sides.map((side) => side.digest('room'))
  const make = () => {
    const places = placesOfPicture(map(), BALE, false, nothing)
    const run = (command: Parameters<typeof engine.executeCommand>[0], partOf?: typeof command) =>
      engine.executeCommand(command, undefined, partOf)
    const made = thingInstead(mine, { map: map(), places, run }, { ...BALE, name: 'Bale', tags: ['hay'] }, (id) => id)
    if (made?.made) things.add(made.step, thingMade(mine, made.made))
    return made
  }
  const step = (which: 'undo' | 'redo') => {
    const next = engine.nextStep(which)
    if (which === 'redo') things.beforeRedo(next)
    engine[which]()
    if (which === 'undo') things.undone(next)
  }
  const stands = (side: Side) =>
    (side.map('room').objectPlacements ?? []).flatMap(({ defId, tileX }) => (defId?.startsWith('bale') ? [tileX] : []))
  return {
    rig,
    sides,
    stores: [mine, theirs],
    make,
    step,
    stands,
    before,
    digests: () => sides.map((s) => s.digest('room')),
  }
}

export default async () => {
  await describe('a painted picture that can be a thing', async () => {
    await it('is one by itself, not a part of a house, of the ground or of a larger picture', async () => {
      const sheet = {
        columns: 10,
        pieces: [{ col: 0, row: 1, columns: 2, rows: 2 }],
        terrains: [{ id: 'hedge', name: 'Hedge', tiles: { '0': 7 }, members: [8] }],
      } as unknown as SpriteSetData
      expect(pictureKind(sheet, 5, ['prop', 'hay'])).toBe(PictureKind.Alone)
      expect(pictureKind(sheet, 5, [])).toBe(PictureKind.Alone)
      expect(pictureKind(sheet, 5, ['house', 'wall'])).toBe(PictureKind.BuiltIn)
      expect([7, 8, 11, 20].some((id) => pictureKind(sheet, id, []) === PictureKind.Alone)).toBe(false)
    })

    await it('lies on something, with nothing on it, where no thing stands', async () => {
      // On the third stands a lamp. What is above the hero is not on it, and hides it only where `isHidden` says so.
      expect(columns(yard())).toStrictEqual([0, 1])
      expect(columns(yard({ table: { visible: false } }))).toStrictEqual([0, 1, 2])
      expect(columns(yard({ ground: { sprites: cell(1, 0, grass) } }))).toStrictEqual([1])
      const map = yard()
      map.objectPlacements = [{ id: 'p', layerId: 'things', tileX: 0, tileY: 0, defId: 'chest' }]
      expect(columns(map)).toStrictEqual([1])
      expect(columns(yard(), false, ({ tileX }) => tileX === 1)).toStrictEqual([0])
    })

    await it('stands in the way, by its sheet or by its own word there, on a layer one can work on', async () => {
      const soft = { things: { sprites: [...cell(0, 0, BALE), ...cell(1, 0, { ...BALE, solid: false })] } }
      expect(columns(yard(soft))).toStrictEqual([])
      expect(columns(yard(soft), true)).toStrictEqual([0])
      expect(columns(yard({ things: { sprites: cell(0, 0, bale), locked: true } }))).toStrictEqual([])
      expect(columns(yard({ things: { sprites: cell(0, 0, bale), visible: false } }))).toStrictEqual([])
    })
  })

  if (!DOM_AVAILABLE) return
  await describe('all that look the same on a map', async () => {
    await it('are those one sees: not a rock behind a treetop', async () => {
      const stage = await openStage(`${process.cwd()}/../../games/harvest/game-project.json`)
      await stage.begin({ map: 'forest' })
      const { maps, spriteSets } = stage.engine.gameProjectResource ?? {}
      const forest = maps?.get('forest')?.mapData
      const rock = spriteSets?.get('forest')?.data.sprites.find(({ name }) => name === 'Rock')
      if (!forest || !spriteSets || !rock) throw new Error('no rocks')
      const places = (isHidden: HiddenTest) =>
        placesOfPicture(forest, { spriteSetId: 'forest', spriteId: rock.id }, true, isHidden).map(
          ({ tileX, tileY }) => `${tileX},${tileY}`,
        )
      const seen = places(hiddenOn(forest, spriteSets))
      expect(
        places(nothing)
          .filter((one) => !seen.includes(one))
          .sort(),
      ).toStrictEqual(['27,11', '8,4'])
      // Half of it looks out from behind an oak.
      expect(seen).toContain('35,20')
      stage.close()
    })
  })
  await describe('a painted bale the hero can carry', async () => {
    await it('is a thing on every place with one step, here and at the friend, and painted again with one undo', async () => {
      const { rig, sides, stores, make, step, stands, before, digests } = await painted()
      const made = make()
      await wait(20)
      expect(made?.turnedOn).toBe(true)
      expect(sides.map(stands)).toStrictEqual([
        [2, 3],
        [2, 3],
      ])
      expect(sides.map((side) => side.row('room')[2])).toStrictEqual([1, 1])
      const after = digests()
      expect(after[0]).toBe(after[1])
      for (let i = 0; i < 2; i++) {
        step('undo')
        await wait(20)
        expect(digests()).toStrictEqual(before)
        expect(stores.map((store) => store.findEntity(made?.entityId ?? ''))).toStrictEqual([null, null])
        step('redo')
        await wait(20)
        expect(digests()).toStrictEqual(after)
        expect(stores.map((store) => store.findEntity(made?.entityId ?? '')?.name)).toStrictEqual(['Bale', 'Bale'])
      }
      await rig.close()
    })

    await it('stays in the library when somebody has worked on it, or put it somewhere else', async () => {
      const { rig, stores, make, step } = await painted()
      const id = make()?.entityId ?? ''
      const [mine] = stores
      const thing = mine.findEntity(id)
      if (!thing) throw new Error('no thing')
      mine.upsertEntity({ ...thing, name: 'Hay' }, 'objects')
      step('undo')
      expect(mine.findEntity(id)?.name).toBe('Hay')
      await rig.close()
    })

    await it('is the same thing as the bale before it, not a second kind', async () => {
      const { rig, stores, make } = await painted()
      const first = make()
      rig.host.engine?.executeCommand(
        new PaintCellsCommand({
          layerId: 'ground',
          cells: [{ tileX: 4, tileY: 0, sprites: [grass, bale], previousSprites: [] }],
        }),
      )
      const second = make()
      expect([second?.entityId, second?.made]).toStrictEqual([first?.entityId, null])
      expect(stores[0].entities().filter(({ name }) => name.startsWith('Bale')).length).toBe(1)
      await rig.close()
    })
  })
}
