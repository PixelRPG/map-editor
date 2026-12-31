/**
 * People who look at a hero who comes near (`npc-route.looksUp`), in a played
 * project: the real scene, systems and spawn, for one hero and for two. What
 * a guest sees of it is in `play-line/looking-on.spec.ts`.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Graphic } from 'excalibur'
import { FigureComponent, LookingUpComponent, NpcWalkComponent, TileTransformComponent } from '../components/index.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { lift, putDown } from '../services/carrying.ts'
import { startMoveRoute } from '../services/move-route.ts'
import { arriveAt } from '../services/hero-arrival.ts'
import { LOOK_BACK_MS, LookUpSystem } from '../systems/look-up.system.ts'
import type { CharacterAnimation } from '../types/data/index.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { ME, type Tile, twoHeroes } from './two-heroes-rig.ts'

const FRAME_MS = 16
/** Longer than somebody looks where the hero was. */
const GONE = Math.ceil(LOOK_BACK_MS / FRAME_MS) + 5
const ANN: Tile = [6, 6]
const FAR: Tile = [1, 1]

class Picture extends Graphic {
  constructor(public readonly id: number) {
    super({ width: 16, height: 16 })
  }
  clone(): Picture {
    return Object.assign(new Picture(this.id), this.cloneGraphicOptions())
  }
  protected _drawImage(): void {}
}
const role = (id: string, spriteId: number): CharacterAnimation => ({ id, frames: [{ spriteId, duration: 100 }] })
const WHOLE = ['up', 'down', 'left', 'right'].flatMap((side, i) => [role(`idle-${side}`, i), role(`walk-${side}`, i)])

type Route = Record<string, unknown>
interface Person {
  route?: Route
  roles?: CharacterAnimation[]
  look?: Route
  more?: readonly unknown[]
}

const LOOKS: Route = { behavior: 'still', looksUp: true }
const SAYS = [
  { type: 'actions', actions: [{ id: 't', type: 'show-text', text: 'Hello!' }] },
  { type: 'trigger', on: 'action-button' },
]

/** A field with Ann in the middle of it and both heroes far from her. */
async function meet({ route = LOOKS, roles = WHOLE, look = {}, more = [] }: Person = {}) {
  const figure = {
    data: { id: 'figure', sprites: [], characterAnimations: roles },
    sprites: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i, new Picture(i)])),
    animations: {},
  } as unknown as SpriteSetResource
  const game = await twoHeroes({
    sheets: { figure },
    me: FAR,
    ana: [10, 1],
    things: [
      {
        id: 'ann',
        at: ANN,
        components: [
          { type: 'visual', spriteSetId: 'figure', spriteId: 1, animationId: 'idle-down', ...look },
          { type: 'movement', tilesPerSec: 4 },
          { type: 'npc-route', ...route },
          ...more,
        ],
      },
    ],
  })
  const ann = () => game.thing('ann') as Actor
  const put = (hero: Actor, [tileX, tileY]: Tile) => {
    const { mapResource, mapEvents: events } = game.scene()
    arriveAt({ scene: game.scene(), mapResource, events }, hero, { tileX, tileY })
    game.frame(2)
  }
  return {
    ...game,
    ann,
    /** `hero` stands on this tile now. */
    put,
    looks: () => ann().get(FigureComponent)?.facing ?? null,
    isLooking: () => ann().has(LookingUpComponent),
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('somebody who looks at whoever comes near', async () => {
    await it('turns to the hero, turns with them and looks back when they are gone', async () => {
      const game = await meet({ route: { ...LOOKS, facing: 'right' } })
      expect(game.looks()).toBe(null)
      game.put(game.me, [6, 3])
      expect(game.looks()).toBe(null)
      const seen = (
        [
          [6, 4],
          [8, 6],
          [6, 8],
          [4, 6],
        ] as const
      ).map((tile) => {
        game.put(game.me, tile)
        return game.looks()
      })
      expect(seen).toStrictEqual(['up', 'right', 'down', 'left'])
      game.put(game.me, FAR)
      expect(game.looks()).toBe('left')
      game.frame(GONE)
      expect(game.looks()).toBe('right')
      expect(game.isLooking()).toBe(false)
    })

    await it('looks at nobody from over a head, and does again once they stand', async () => {
      const game = await meet({ more: [{ type: 'carriable' }] })
      const { scene } = game
      const map = scene().mapResource
      game.put(game.me, [5, 6])
      expect(game.looks()).toBe('left')
      lift(scene(), map, game.me, game.ann())
      game.put(game.ana, [6, 5])
      const seen = new Set<string | null>()
      for (let i = 0; i < GONE; i++) {
        game.frame()
        seen.add(game.looks())
      }
      expect([[...seen], game.isLooking()]).toStrictEqual([['left'], false])
      putDown(map, game.me)
      game.put(game.ana, [6, 7])
      expect(game.looks()).not.toBe('left')
    })

    await it('hears the steps of a hero who walks by', async () => {
      const game = await meet()
      game.put(game.me, [6, 2])
      expect(game.isLooking()).toBe(false)
      const seen: (string | null)[] = []
      const go = (wish: { moveX?: number; moveY?: number }, frames: number) => {
        game.ask(ME, { moveX: 0, moveY: 0, ...wish })
        for (let i = 0; i < frames; i++) {
          game.frame()
          if (seen.at(-1) !== game.looks()) seen.push(game.looks())
        }
      }
      go({ moveY: 1 }, 30)
      go({ moveX: 1 }, 25)
      go({ moveY: 1 }, 25)
      go({}, 1)
      expect(seen).toStrictEqual([null, 'up', 'right'])
    })

    await it('does nothing of the kind in a game that does not say so', async () => {
      const game = await meet({ route: { behavior: 'still' } })
      game.put(game.me, [6, 5])
      game.frame(5)
      expect(game.ann().has(FigureComponent)).toBe(false)
      expect(game.isLooking()).toBe(false)
    })

    await it('is asked nothing while nobody is near, however long that is', async () => {
      const game = await meet()
      const system = game.scene().world.systemManager.get(LookUpSystem) as unknown as Record<string, unknown>
      let asked = 0
      const isInScene = system.isInScene as () => boolean
      system.isInScene = () => {
        asked++
        return isInScene.call(system)
      }
      game.frame(120)
      expect(asked).toBe(0)
      expect(game.ann().has(FigureComponent)).toBe(false)
    })

    await it('stays with the first of two heroes and takes the other when that one goes', async () => {
      const game = await meet()
      game.put(game.ana, [4, 6])
      expect(game.looks()).toBe('left')
      game.put(game.me, [7, 6])
      expect(game.looks()).toBe('left')
      game.put(game.ana, [10, 1])
      expect(game.looks()).toBe('right')
    })

    await it('looks at whoever speaks to them, and goes on with that', async () => {
      const game = await meet({ more: SAYS })
      game.put(game.ana, [6, 4])
      expect(game.looks()).toBe('up')
      game.put(game.me, [5, 6])
      game.press(ME, [5, 6])
      game.frame(2)
      expect(game.looks()).toBe('left')
      expect(game.ann().get(LookingUpComponent)?.playerId).toBe(ME)
    })

    await it('forgets a hero who has left the map', async () => {
      const game = await meet()
      game.put(game.me, [5, 6])
      game.me.kill()
      game.frame(GONE)
      expect(game.isLooking()).toBe(false)
      expect(game.looks()).toBe('down')
    })

    await it('stands as before in the next run', async () => {
      const game = await meet()
      game.put(game.me, [5, 6])
      game.engine.setRuntimeMode(false)
      expect(game.isLooking()).toBe(false)
      game.engine.setRuntimeMode(true)
      game.frame(3)
      expect(game.isLooking()).toBe(false)
    })
  })

  await describe('looking up and pictures', async () => {
    await it('leaves whoever has one side only', async () => {
      const game = await meet({ roles: [role('idle-down', 1), role('walk-down', 1)] })
      game.put(game.me, [5, 6])
      expect(game.isLooking()).toBe(false)
    })

    await it('leaves whoever has a pose of their own, like somebody asleep', async () => {
      const game = await meet({ roles: [...WHOLE, role('asleep', 7)], look: { spriteId: 7, animationId: 'asleep' } })
      game.put(game.me, [5, 6])
      expect(game.isLooking()).toBe(false)
      expect(game.looks()).toBe(null)
    })
  })

  await describe('looking up on the way', async () => {
    const round = {
      ...LOOKS,
      behavior: 'route',
      waypoints: [
        { tileX: 10, tileY: 6 },
        { tileX: 2, tileY: 6 },
      ],
    }
    const tileOfAnn = (actor: Actor) => actor.get(TileTransformComponent)?.tileX

    await it('stops once for a hero, looks and goes on with the round', async () => {
      const game = await meet({ route: round, more: [{ type: 'collision' }] })
      game.put(game.me, [7, 4])
      let stood = 0
      let looked: string | null = null
      for (let i = 0; i < 90; i++) {
        game.frame()
        if (game.ann().get(NpcWalkComponent)?.moving) continue
        stood++
        looked = game.looks()
      }
      expect(looked).toBe('up')
      // A little more than a second, and not a second time while the hero stays.
      expect(stood > 60 && stood < 85).toBe(true)
      game.frame(120)
      expect(tileOfAnn(game.ann()) !== 6 && tileOfAnn(game.ann()) !== 7).toBe(true)
      expect(game.looks() === 'left' || game.looks() === 'right').toBe(true)
    })

    await it('lets a move route win, and what it turned them to', async () => {
      const game = await meet()
      game.put(game.me, [5, 6])
      expect(game.looks()).toBe('left')
      startMoveRoute(game.scene(), game.ann(), [
        { kind: 'walk', dir: 'down', tiles: 1 },
        { kind: 'face', dir: 'right' },
      ])
      game.frame(3)
      expect(game.looks()).toBe('down')
      game.frame(60)
      expect(game.looks()).toBe('right')
      // The next step near them is a new meeting.
      game.put(game.me, [5, 7])
      expect(game.looks()).toBe('left')
    })

    await it('turns nobody while a list holds the game up', async () => {
      const wait = { type: 'actions', actions: [{ id: 'w', type: 'wait', ms: 400 }] }
      const game = await meet({ more: [wait, { type: 'trigger', on: 'action-button' }] })
      game.put(game.me, [5, 6])
      game.press(ME, [5, 6])
      game.frame(2)
      game.put(game.me, [6, 4])
      expect(game.looks()).toBe('left')
      game.frame(40)
      expect(game.looks()).toBe('up')
    })
  })
}
