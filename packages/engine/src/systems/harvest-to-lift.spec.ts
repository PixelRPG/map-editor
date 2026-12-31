/** What can be lifted in "Runaway Harvest": one gets to all of it, and finds what is in the pots once. */

import { describe, expect, it } from '@gjsify/unit'

import {
  FigureLayersComponent,
  PlacementIdComponent,
  PlayerActorComponent,
  StatsRuntimeComponent,
  TileTransformComponent,
} from '../components/index.ts'
import { canBeLifted } from '../entity/can-be-lifted.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { bodyOf } from '../services/body-name.ts'
import { carriedBy } from '../services/carrying.ts'
import { heroOf } from '../services/heroes.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { groundFor } from '../services/set-down.ts'
import { StageHands } from '../stage/stage-hands.ts'
import { openStage, type Stage } from '../stage/stage.ts'
import type { Facing } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { GAME } from '../utils/harvest-game.fixture.ts'
import { DOM_AVAILABLE, wholeGame } from '../utils/shipped-game.fixture.ts'

declare const process: { cwd(): string }

const ME = 'local'
/** The harvest is opened from its files. */
const PATIENT = { timeout: 30_000 }

const sceneOf = (stage: Stage) => stage.engine.excalibur?.currentScene as MapScene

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

    await it(
      'one gets to all of them, and they are no wall of the story',
      async () => {
        let found = 0
        for (const { id: map, objectPlacements = [] } of maps) {
          const ids = objectPlacements
            .filter((placement) => {
              const definition = resolvePlacementDefinition(placement, project.entityLibrary ?? [])
              return definition ? canBeLifted(definition) : false
            })
            .map(({ id }) => id)
          if (ids.length === 0) continue
          await stage.begin({ map })
          const { things } = stage.tell()
          for (const id of ids)
            expect([id, things.find((thing) => thing.id === id)?.isInReach]).toStrictEqual([id, true])
          found += ids.length
        }
        expect(found).toBe(11)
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
