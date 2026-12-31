/**
 * The people of "Runaway Harvest" look at whoever comes near, on the real files:
 * who does, who keeps their look, after a load and on the screen of a guest.
 * How it works is in `engine/look-up-in-a-run.spec.ts`.
 */

import { describe, expect, it } from '@gjsify/unit'
import type { Scene } from 'excalibur'

import { FigureComponent, PlacementIdComponent } from '../components/index.ts'
import { differences, twoDevices } from '../play-line/two-devices.fixture.ts'
import type { GameProjectData, SpriteSetData } from '../types/data/index.ts'
import { GAME } from '../utils/harvest-game.fixture.ts'
import { DOM_AVAILABLE, playthrough, read } from '../utils/shipped-game.fixture.ts'

/** The merchant of the garden stands at 4,12: above, right of and below them. */
const AROUND = [
  [4, 11],
  [6, 12],
  [4, 14],
] as const
const AWAY = [9, 14] as const
/** Longer than anybody looks where the hero was. */
const A_MOMENT = 70

const looks = (scene: Scene | undefined, id: string) =>
  scene?.world.entities.find((one) => one.isActive && one.get(PlacementIdComponent)?.id === id)?.get(FigureComponent)
    ?.facing ?? null

export default async () => {
  await describe('Runaway Harvest: people look up', async () => {
    await it('is said only of somebody who can be seen from every side, and not of who sleeps, hides or works', async () => {
      const { entityLibrary = [], spriteSets } = read<GameProjectData>(`${GAME}/game-project.json`)
      const looking = entityLibrary.filter(({ components }) => components.some((c) => c.looksUp === true))
      expect(looking.length > 15).toBe(true)
      for (const { id, components } of looking) {
        const sheet = components.find(({ type }) => type === 'visual')?.spriteSetId
        const { characterAnimations = [] } = read<SpriteSetData>(
          `${GAME}/${spriteSets.find((set) => set.id === sheet)?.path}`,
        )
        const stands = characterAnimations.filter((one) => one.id.startsWith('idle-'))
        expect([id, new Set(stands.map(({ frames }) => frames[0].spriteId)).size]).toStrictEqual([id, 4])
      }
      const keep = ['baker', 'sleepy-plum', 'sleepy-corn', 'sleepy-pumpkin', 'sitting-potato', 'carrot']
      expect(looking.filter(({ id }) => keep.includes(id))).toStrictEqual([])
    })

    if (!DOM_AVAILABLE) return

    await it('has the merchant turn with the hero, look back, and look up at once after a load', async () => {
      const game = await playthrough(GAME)
      expect(looks(game.here.scene, 'p-merchant')).toBe(null)
      const seen = AROUND.map(([x, y]) => {
        game.walkOnto(x, y)
        return looks(game.here.scene, 'p-merchant')
      })
      expect(seen).toStrictEqual(['up', 'right', 'down'])
      game.walkOnto(...AROUND[1])
      await game.saveAndLoad()
      game.here.frame(2)
      expect(looks(game.here.scene, 'p-merchant')).toBe('right')
      game.walkOnto(...AWAY)
      game.here.frame(A_MOMENT)
      expect(looks(game.here.scene, 'p-merchant')).toBe('down')
      game.here.dispose()
    })

    await it('has the baker stay at the oven', async () => {
      const game = await playthrough(GAME)
      await game.go('village')
      await game.go('bakery')
      const [x, y] = game.here.tileOfThing('p-baker')
      game.walkOnto(x + 1, y + 1)
      expect(looks(game.here.scene, 'p-baker')).toBe(null)
      game.here.dispose()
    })

    await it('shows a guest the same, also one who comes later', async () => {
      const rig = await twoDevices(GAME)
      const early = rig.device()
      early.join()
      rig.played.walkOnto(...AROUND[1])
      rig.played.here.settle()
      rig.rest()
      const late = rig.device()
      late.join()
      rig.rest()
      const seen = [rig.scene, early.stage?.scene, late.stage?.scene].map((scene) => looks(scene, 'p-merchant'))
      expect(seen).toStrictEqual(['right', 'right', 'right'])
      for (const one of [early, late]) {
        expect(differences(rig, one)).toStrictEqual([])
        rig.drop(one)
      }
      rig.played.here.dispose()
    })
  })
}
