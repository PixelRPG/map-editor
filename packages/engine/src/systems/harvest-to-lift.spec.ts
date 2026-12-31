/** What can be lifted in "Runaway Harvest": one gets to all of it, and finds what is in the pots once. */

import { describe, expect, it } from '@gjsify/unit'

import { PlayerActorComponent, TileTransformComponent } from '../components/index.ts'
import { canBeLifted } from '../entity/can-be-lifted.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { bodyOf } from '../services/body-name.ts'
import { heroOf } from '../services/heroes.ts'
import type { MapScene } from '../scenes/map.scene.ts'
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
        expect(found).toBe(9)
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

    stage.close()
  }, 120_000)
}
