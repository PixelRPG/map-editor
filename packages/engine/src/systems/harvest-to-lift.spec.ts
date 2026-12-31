/** What can be lifted in "Runaway Harvest": one gets to all of it, and finds what is in the pots once. */

import { describe, expect, it } from '@gjsify/unit'

import {
  FigureLayersComponent,
  PlacementIdComponent,
  PlayerActorComponent,
  StatsRuntimeComponent,
  TileTransformComponent,
} from '../components/index.ts'
import { leftBehindOn } from '../engine/left-behind-rig.ts'
import { canBeLifted } from '../entity/can-be-lifted.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { bodyOf } from '../services/body-name.ts'
import { carriedBy } from '../services/carrying.ts'
import { hiddenOn } from '../services/hidden-on.ts'
import { heroOf } from '../services/heroes.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { isTileOpen } from '../services/tile-entry.ts'
import { groundFor } from '../services/set-down.ts'
import { reachIn } from '../stage/place-reach.ts'
import { StageHands } from '../stage/stage-hands.ts'
import { openStage, type Stage } from '../stage/stage.ts'
import type { EntityDefinition, Facing } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { GAME } from '../utils/harvest-game.fixture.ts'
import { DOM_AVAILABLE, wholeGame } from '../utils/shipped-game.fixture.ts'

declare const process: { cwd(): string }

const ME = 'local'
type Tile = { readonly x: number; readonly y: number }
/** Where one begins to get to every part of a map: what is behind a gate, a gap or a leaf is a part of its own. */
const PARTS_OF: Readonly<Record<string, readonly (Tile | undefined)[]>> = {
  forest: [undefined, { x: 30, y: 14 }],
  glasshouse: [undefined, { x: 5, y: 15 }, { x: 24, y: 15 }, { x: 14, y: 6 }],
}
/** The harvest is opened from its files. */
const PATIENT = { timeout: 30_000 }

const sceneOf = (stage: Stage) => stage.engine.excalibur?.currentScene as MapScene

interface PictureRef {
  readonly spriteSetId: string
  readonly spriteId: number
}
const keyOf = ({ spriteSetId, spriteId }: PictureRef) => `${spriteSetId}#${spriteId}`
const pictureOf = ({ components }: EntityDefinition) =>
  components.find(({ type }) => type === 'visual') as PictureRef | undefined

/** They look that way and press the button. */
async function press(stage: Stage, facing: Facing): Promise<void> {
  const [{ x, y }] = stage.tell().heroes
  const hero = heroOf(sceneOf(stage), ME)?.get(PlayerActorComponent)
  if (!hero) throw new Error('nobody plays')
  hero.facing = facing
  stage.engine.mapEvents?.emit(EngineEvent.PLAYER_ACTION_PRESSED, { playerId: ME, tileX: x, tileY: y, facing })
  await stage.pass(1000)
}

export default async () => {
  await describe('Runaway Harvest: things to lift', async () => {
    if (!DOM_AVAILABLE) {
      await it.skip('needs a canvas')
      return
    }
    const { project, maps } = wholeGame(GAME)
    const stage = await openStage(`${process.cwd()}/../../games/${GAME}/game-project.json`)

    const toLift = maps.flatMap(({ id: map, objectPlacements = [] }) =>
      objectPlacements.flatMap((placement) => {
        const definition = resolvePlacementDefinition(placement, project.entityLibrary ?? [])
        return definition && canBeLifted(definition) ? [{ map, id: placement.id, tile: placement, definition }] : []
      }),
    )
    const liftedOn = (map: string) => toLift.filter((one) => one.map === map).map(({ id }) => id)

    await it('nearly everything that stands loose there', async () => {
      expect(Object.fromEntries(maps.map(({ id }) => [id, liftedOn(id).length]))).toStrictEqual({
        ...{ garden: 8, kitchen: 1, village: 12, inn: 1, bakery: 0, 'bakery-cellar': 5, 'town-hall': 0 },
        ...{ forest: 19, glasshouse: 30, hall: 0 },
      })
    })

    await it('one sees all of them: what stands behind a treetop stays a picture', async () => {
      const sheets = stage.engine.gameProjectResource?.spriteSets ?? new Map()
      const pictures = new Set(toLift.flatMap(({ definition }) => pictureOf(definition) ?? []).map(keyOf))
      const hidden = maps.flatMap((map) => {
        const isHidden = hiddenOn(map, sheets)
        const painted = map.layers.filter(({ plane }) => plane === 'hero').flatMap(({ sprites = [] }) => sprites)
        return [
          ...toLift.flatMap(({ map: id, tile, definition }) => {
            const picture = pictureOf(definition)
            return id === map.id && picture && isHidden(tile, picture) ? [`${id}: ${definition.name}`] : []
          }),
          ...painted.flatMap(({ x, y, ...picture }) =>
            pictures.has(keyOf(picture)) && isHidden({ tileX: x, tileY: y }, picture) ? [`${map.id} ${x},${y}`] : [],
          ),
        ]
      })
      // Only painted ones: seven behind trees, one behind a lamp post, and a barrel behind a plant.
      expect(hidden.sort()).toStrictEqual([
        'bakery 8,5',
        ...['forest 26,24', 'forest 3,22', 'forest 32,11', 'forest 32,24', 'forest 35,13'],
        ...['forest 36,17', 'forest 4,19', 'forest 7,24'],
      ])
    })

    await it(
      'one gets to all of them, and none of them shuts a way of the story',
      async () => {
        const nooks = new Set<string>()
        for (const { id: map } of maps) {
          const ids = liftedOn(map)
          if (ids.length === 0) continue
          const reached = new Set<string>()
          for (const at of PARTS_OF[map] ?? [undefined]) {
            await stage.begin({ map, at })
            const { things, heroes } = stage.tell()
            const { mapResource } = sceneOf(stage)
            const { columns, rows } = mapResource.mapData
            const reach = reachIn(mapResource, { x: 0, y: 0, columns, rows }, heroes, () => [])
            for (const { id, x, y } of things.filter((thing) => thing.isInReach && ids.includes(thing.id))) {
              reached.add(id)
              const isShutBehind = ([left, top]: readonly number[]) =>
                isTileOpen(mapResource, left, top, true) && !reach.has(left, top)
              if (
                [
                  [x + 1, y],
                  [x - 1, y],
                  [x, y + 1],
                  [x, y - 1],
                ].some(isShutBehind)
              )
                nooks.add(id)
            }
          }
          expect([map, ids.filter((id) => !reached.has(id))]).toStrictEqual([map, []])
        }
        expect([...nooks]).toStrictEqual([])
      },
      PATIENT,
    )

    await it('where somebody guards something, nothing one throws takes a heart: only the can cheers them up', async () => {
      const guarded = maps.filter(({ objectPlacements = [] }) =>
        objectPlacements.some((placement) =>
          resolvePlacementDefinition(placement, project.entityLibrary ?? [])?.components.some(
            ({ type }) => type === 'hostile',
          ),
        ),
      )
      const hits = guarded.flatMap(({ id }) =>
        toLift
          .filter(({ map }) => map === id)
          .map(({ definition }) => definition.components.find(({ type }) => type === 'carriable')?.hit),
      )
      expect([...new Set(hits)]).toStrictEqual(['stars'])
    })

    await it(
      'the first sign of the garden comes out of the earth, leaves a hole and still has its words',
      async () => {
        await stage.begin({ map: 'garden' })
        const hands = new StageHands(stage)
        const holes = () => leftBehindOn(sceneOf(stage)).length
        const words = async () => {
          hands.said.length = 0
          await hands.use('p-sign')
          return hands.said.map(({ text }) => text)
        }
        const before = await words()
        expect([before.length, holes()]).toStrictEqual([1, 0])
        await hands.press('hit')
        expect(carriedBy(heroOf(sceneOf(stage), ME))?.get(PlacementIdComponent)?.id).toBe('p-sign')
        expect(holes()).toBe(1)
        await hands.walkTo(11, 12)
        await press(stage, 'left')
        expect(await words()).toStrictEqual(before)
        expect(holes()).toBe(1)
      },
      PATIENT,
    )

    await it(
      'the note at the stall goes when the merchant is back, wherever somebody has put it',
      async () => {
        await stage.begin({ map: 'village', at: { x: 9, y: 16 } })
        const hands = new StageHands(stage)
        await hands.use('p-stall-note')
        await hands.press('hit')
        await hands.walkTo(9, 17)
        await press(stage, 'down')
        const there = () =>
          ['p-stall-note', 'p-stall-merchant'].filter((id) => stage.tell().things.some((one) => one.id === id))
        expect([there(), leftBehindOn(sceneOf(stage)).length]).toStrictEqual([['p-stall-note'], 1])
        const file = stage.save()
        const { world } = file.record
        const flags = { ...world.flags, 'feast-cake-done': true }
        await stage.begin({ ...file, record: { ...file.record, world: { ...world, flags } } })
        expect([there(), leftBehindOn(sceneOf(stage)).length]).toStrictEqual([['p-stall-merchant'], 0])
      },
      PATIENT,
    )

    // Nothing lands before the inn: the flags of the feast hang there later.
    for (const [pot, x, item, way] of [
      ['p-honey-pot', 12, 'honey', 'left'],
      ['p-cookie-pot', 19, 'cookie', 'down'],
    ] as const) {
      await it(
        `there is ${item} in a pot, once`,
        async () => {
          const isThere = () => stage.tell().things.some(({ id }) => id === pot)
          const mine = () => stage.engine.getRuntimeSnapshot()?.bags[ME]?.[item] ?? 0
          await stage.begin({ map: 'village', at: { x, y: 11 } })
          expect(isThere()).toBe(true)
          await press(stage, 'up')
          await press(stage, way)
          expect([isThere(), mine()]).toStrictEqual([false, 0])
          const inside = bodyOf(sceneOf(stage), { placementId: `drop:${pot}` })?.get(TileTransformComponent)
          expect(inside).toBeDefined()
          stage.engine.mapEvents?.emit(EngineEvent.PLAYER_TILE_CHANGED, {
            playerId: ME,
            tileX: inside?.tileX ?? 0,
            tileY: inside?.tileY ?? 0,
            previous: null,
            facing: 'down',
          })
          await stage.pass(100)
          expect(mine()).toBe(1)
          await stage.begin(stage.save())
          expect([isThere(), mine()]).toStrictEqual([false, 1])
        },
        PATIENT,
      )
    }

    await it(
      'a pumpkin gives time before a grumpy chilli, and only the can cheers it up',
      async () => {
        await stage.begin({ map: 'glasshouse' })
        const hands = new StageHands(stage)
        await hands.use('p-watering-can')
        const chilli = () => bodyOf(sceneOf(stage), { placementId: 'p-chilli' })
        const hp = () => chilli()?.get(StatsRuntimeComponent)?.hp
        const isAwake = () => stage.save().record.world.flags['chilli-awake'] === true
        const hasStars = () => chilli()?.get(FigureLayersComponent)?.layers.stars !== undefined
        const before = hp()
        expect(before).toBe(2)
        await hands.use('p-ripe-pumpkin-4')
        expect(carriedBy(heroOf(sceneOf(stage), ME))?.get(PlacementIdComponent)?.id).toBe('p-ripe-pumpkin-4')
        await hands.walkTo(15, 15)
        await press(stage, 'up')
        expect([hasStars(), hp(), isAwake()]).toStrictEqual([true, before, false])
        expect(stage.tell().things.find(({ id }) => id === 'p-ripe-pumpkin-4')?.isInReach).toBe(true)
        await hands.beat('p-chilli')
        expect(isAwake()).toBe(true)
      },
      PATIENT,
    )

    await it(
      'nothing one carries is ever put on a switch, a door or a home in the glasshouse',
      async () => {
        await stage.begin({ map: 'glasshouse' })
        const scene = sceneOf(stage)
        const pumpkin = bodyOf(scene, { placementId: 'p-ripe-pumpkin-4' })
        if (!pumpkin) throw new Error('no pumpkin there')
        const { isFree } = groundFor(scene, scene.mapResource, pumpkin)
        const others = (scene.mapResource.mapData.objectPlacements ?? []).filter(({ id }) => id !== 'p-ripe-pumpkin-4')
        expect(others.filter(isFree).map(({ id }) => id)).toStrictEqual([])
        expect(isFree({ tileX: 15, tileY: 17 })).toBe(true)
      },
      PATIENT,
    )

    stage.close()
  }, 120_000)
}
