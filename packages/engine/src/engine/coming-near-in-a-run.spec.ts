/**
 * Things that go off when a hero comes near (`trigger.on = 'near'`), in a
 * played project: the real scene, systems and spawn, for one hero and for two.
 * What the lamps of the harvest do with it is in `systems/harvest-forest.spec.ts`.
 */

import { describe, expect, it } from '@gjsify/unit'
import type { Actor } from 'excalibur'
import { ActionRunComponent, CompanionComponent, HeroNearComponent, SitsOutComponent } from '../components/index.ts'
import type { SaveFile } from '../format/save-file.ts'
import { arriveAt } from '../services/hero-arrival.ts'
import { startMoveRoute } from '../services/move-route.ts'
import { EngineEvent } from '../types/index.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { ANA, ME, type Tile, twoHeroes } from './two-heroes-rig.ts'

const LAMP: Tile = [6, 6]
const FAR: Tile = [1, 1]
const COUNT = { type: 'change-counter', flag: 'visits', amount: 1 }

interface Case {
  me?: Tile
  /** What it does besides counting. */
  list?: readonly unknown[]
  trigger?: Record<string, unknown>
  more?: readonly unknown[]
  things?: readonly { id: string; at: Tile; components: readonly unknown[] }[]
}

/** A field with a lamp in the middle, which counts how often it went off, and both heroes far from it. */
async function meet({ me = FAR, list = [], trigger = {}, more = [], things = [] }: Case = {}) {
  const game = await twoHeroes({
    me,
    ana: [11, 1],
    things: [
      {
        id: 'lamp',
        at: LAMP,
        components: [
          { type: 'trigger', on: 'near', ...trigger },
          { type: 'actions', actions: [COUNT, ...list].map((step, i) => ({ id: `a${i}`, ...(step as object) })) },
          ...more,
        ],
      },
      ...things,
    ],
  })
  const whose: (string | undefined)[] = []
  game.engine.mapEvents?.on(EngineEvent.TRIGGER_FIRED, ({ by, playerId }) => {
    if (by === 'near') whose.push(playerId)
  })
  return {
    ...game,
    whose,
    visits: () => game.engine.getRuntimeSnapshot()?.flags.visits ?? 0,
    /** `hero` stands on this tile now. */
    put(hero: Actor, [tileX, tileY]: Tile) {
      const { mapResource, mapEvents: events } = game.scene()
      arriveAt({ scene: game.scene(), mapResource, events }, hero, { tileX, tileY })
      game.frame(3)
    },
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('something that waits for a hero to come near', async () => {
    await it('goes off at two tiles, also diagonally, and again only when the hero was gone', async () => {
      const game = await meet()
      const seen = (
        [
          [6, 3],
          [4, 4],
          [5, 6],
          [6, 6],
          [6, 9],
          [6, 8],
        ] as const
      ).map((tile) => {
        game.put(game.me, tile)
        return game.visits()
      })
      expect(seen).toStrictEqual([0, 1, 1, 1, 1, 2])
      expect(game.whose).toStrictEqual([ME, ME])
    })

    await it('hears the steps of a hero who walks by, and waits as many tiles away as it says', async () => {
      for (const [tiles, row] of [
        [1, 5],
        [4, 2],
      ]) {
        const game = await meet({ me: [6, 0], trigger: { tiles } })
        game.ask(ME, { moveX: 0, moveY: 1 })
        let at = -1
        for (let i = 0; i < 120 && at < 0; i++) {
          game.frame()
          if (game.visits() === 1) at = game.tileOf(game.me)?.[1] ?? -1
        }
        // The next tile is claimed as the step begins, so the feet may still be on the one before.
        expect([row - 1, row]).toContain(at)
      }
    })

    await it('goes off for a hero who is there as the run begins, once', async () => {
      const game = await meet({ me: [5, 5] })
      game.frame(5)
      expect(game.visits()).toBe(1)
    })

    await it('goes off once for two, for the first of them, and again when both were gone', async () => {
      const game = await meet()
      game.put(game.ana, [7, 7])
      game.put(game.me, [5, 5])
      game.put(game.ana, FAR)
      game.put(game.ana, [7, 7])
      expect(game.visits()).toBe(1)
      game.put(game.ana, FAR)
      game.put(game.me, FAR)
      game.put(game.me, [5, 5])
      expect(game.whose).toStrictEqual([ANA, ME])
    })

    await it('does not go off for a hero who sits out', async () => {
      const game = await meet()
      game.ana.addComponent(new SitsOutComponent(5000))
      game.put(game.ana, [5, 5])
      expect(game.visits()).toBe(0)
    })

    await it('goes off again for whoever comes back to a place where nobody was for a while', async () => {
      const game = await meet({ me: [5, 5] })
      expect(game.visits()).toBe(1)
      // A map can go on with nobody on it: one is through a door, the other's line broke.
      for (const hero of [game.me, game.ana]) hero.addComponent(new SitsOutComponent(5000))
      game.frame(3)
      expect(game.visits()).toBe(1)
      game.me.removeComponent(SitsOutComponent, true)
      game.put(game.me, [5, 5])
      expect(game.visits()).toBe(2)
    })

    await it('goes off once in a visit if it says so', async () => {
      const game = await meet({ trigger: { once: true } })
      for (const tile of [[5, 5], FAR, [5, 5]] as const) game.put(game.me, tile)
      expect(game.visits()).toBe(1)
    })

    await it('does not begin anew while its list still runs, and does the next time', async () => {
      const game = await meet({ list: [{ type: 'wait', ms: 1000 }] })
      const lamp = () => game.thing('lamp')
      game.put(game.me, [5, 5])
      expect(lamp()?.has(ActionRunComponent)).toBe(true)
      game.put(game.me, FAR)
      game.put(game.me, [5, 5])
      expect(game.visits()).toBe(1)
      game.frame(80)
      expect([lamp()?.has(ActionRunComponent), game.visits()]).toStrictEqual([false, 1])
      game.put(game.me, FAR)
      game.put(game.me, [5, 5])
      expect(game.visits()).toBe(2)
    })

    await it('waits for a list that holds the game up, and is then for whoever still is near', async () => {
      const scene = { id: 'scene', at: [1, 10] as const }
      const slow = [
        { type: 'trigger', on: 'action-button' },
        { type: 'actions', actions: [{ id: 'w', type: 'wait', ms: 300 }] },
      ]
      for (const [end, visits] of [
        [[5, 5], 1],
        [FAR, 0],
      ] as const) {
        const game = await meet({ things: [{ ...scene, components: slow }] })
        game.put(game.me, [1, 9])
        game.press(ME, scene.at)
        game.put(game.me, [5, 5])
        expect(game.visits()).toBe(0)
        game.put(game.me, end)
        game.frame(40)
        expect(game.visits()).toBe(visits)
      }
    })

    await it('goes off when it is what walks up to the hero', async () => {
      const game = await meet({ me: [10, 6], more: [{ type: 'movement', tilesPerSec: 6 }] })
      const lamp = game.thing('lamp') as Actor
      startMoveRoute(game.scene(), lamp, [{ kind: 'walk', dir: 'right', tiles: 3 }])
      game.frame(60)
      expect(game.visits()).toBe(1)
    })

    await it('is not near a hero it goes along with', async () => {
      const game = await meet()
      game
        .thing('lamp')
        ?.addComponent(
          new CompanionComponent({ mapId: 'room', entityId: 'lamp' } as never, 'Lamp', 0, { tileX: 6, tileY: 6 }, ME),
        )
      game.put(game.me, [5, 5])
      expect(game.visits()).toBe(0)
    })

    await it('knows after a load who was near already, and hears the others', async () => {
      const game = await meet()
      game.engine.setSaveStore(memorySaves())
      const saved = async () => {
        game.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        const content = await game.engine.saveStore?.read('1')
        if (!content || !('file' in content)) throw new Error('nothing was saved')
        return content.file
      }
      game.put(game.me, [5, 5])
      const near = await saved()
      game.put(game.me, FAR)
      const away = await saved()
      const visitsAfter = async (file: SaveFile) => {
        expect(await game.engine.loadSave(file)).toBe(null)
        game.frame(5)
        return game.visits()
      }
      expect(await visitsAfter(near)).toBe(1)
      expect(game.thing('lamp')?.has(HeroNearComponent)).toBe(true)
      expect(await visitsAfter(away)).toBe(1)
      expect(game.thing('lamp')?.has(HeroNearComponent)).toBe(false)
    })

    await it('goes off anew in the next run, for a hero who begins beside it', async () => {
      const game = await meet({ me: [5, 5] })
      expect(game.visits()).toBe(1)
      game.engine.setRuntimeMode(false)
      game.frame(2)
      game.engine.setRuntimeMode(true)
      game.frame(5)
      // The counter goes on from the run before.
      expect(game.visits()).toBe(2)
    })
  })
}
