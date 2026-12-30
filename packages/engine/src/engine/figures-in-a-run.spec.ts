/**
 * People and enemies turn and move their feet, in a played project: the real
 * scene, systems and spawn, with sprites that only know their number.
 */

import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Animation, type Entity, Graphic } from 'excalibur'
import { FigureComponent, NpcWalkComponent, PlacementIdComponent, PlayerActorComponent } from '../components/index.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { startMoveRoute } from '../services/move-route.ts'
import { turnFigure, walkFigure } from '../services/figure-picture.ts'
import { mirrorSide } from '../utils/mirrored-side.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import type { CharacterAnimation, EntityDefinition, Facing } from '../types/data/index.ts'
import type { MoveStep } from '../types/data/move-route.ts'
import { EngineEvent } from '../types/index.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'

/** A sprite without an image. */
class NumberedPicture extends Graphic {
  constructor(public readonly id: number) {
    super({ width: 16, height: 16 })
  }
  clone(): NumberedPicture {
    return Object.assign(new NumberedPicture(this.id), this.cloneGraphicOptions())
  }
  protected _drawImage(): void {}
}
const role = (id: string, ...spriteIds: number[]): CharacterAnimation => ({
  id,
  frames: spriteIds.map((spriteId) => ({ spriteId, duration: 100 })),
})
/** Standing 0 1 2 3, walking 10 up, 20 down, 30 left, 40 right; 50 is somebody asleep. */
const WHOLE = [
  role('idle-up', 0),
  role('idle-down', 1),
  role('idle-left', 2),
  role('idle-right', 3),
  role('walk-up', 10, 11),
  role('walk-down', 20, 21),
  role('walk-left', 30, 31),
  role('walk-right', 40, 41),
  role('asleep', 50, 51),
]
const sheet = (id: string, characterAnimations: CharacterAnimation[] | undefined) =>
  ({
    data: { id, sprites: [], characterAnimations },
    sprites: Object.fromEntries(Array.from({ length: 60 }, (_, i) => [i, new NumberedPicture(i)])),
    animations: {},
  }) as unknown as SpriteSetResource

interface Cast {
  roles?: CharacterAnimation[]
  look?: Record<string, unknown>
  components?: Record<string, unknown>[]
  states?: unknown[]
  /** Cells of the ground that are walls. */
  walls?: readonly (readonly [number, number])[]
  at?: readonly [number, number]
}

const DOWN = { spriteId: 1, animationId: 'idle-down' }
const route = (...waypoints: [number, number][]) => ({
  type: 'npc-route',
  behavior: 'route',
  waypoints: waypoints.map(([tileX, tileY]) => ({ tileX, tileY })),
})
const enemy = (behaviour: string) => ({ type: 'hostile', behaviour, aggroTiles: 20, contactDamage: 0, respawn: true })

/** A field of 12 × 12 with the figure `ann` on it and the hero in the lower right corner. */
async function play(cast: Cast = {}) {
  const { roles = WHOLE, look = DOWN, components = [], states, walls = [], at = [5, 5] } = cast
  const game = await open((maps) => {
    for (const map of Object.values(maps)) {
      Object.assign(map, { columns: 12, rows: 12 })
      map.layers[0].sprites = walls.map(([x, y]) => ({ x, y, spriteSetId: 'tiles', spriteId: 0 }))
    }
  })
  const { engine } = game
  const sets = (engine as unknown as { loader: { resource: { spriteSetResources: Map<string, unknown> } } }).loader
    .resource.spriteSetResources
  sets.set('figure', sheet('figure', roles))
  sets.set('other', sheet('other', WHOLE))
  sets.set('tiles', { data: { id: 'tiles', sprites: [{ id: 0, solid: true }] }, sprites: {}, animations: {} })
  applyEntityUpsert(game.data, {
    id: 'spawn',
    name: 'spawn',
    components: [{ type: 'spawn-point', spawnId: 'player' }],
  } as unknown as EntityDefinition)
  applyEntityUpsert(game.data, {
    id: 'ann',
    name: 'Ann',
    components: [
      { type: 'visual', spriteSetId: 'figure', ...look },
      { type: 'movement', tilesPerSec: 4 },
      ...components,
    ],
    states,
  } as unknown as EntityDefinition)
  applyGameSystemsSet(game.data, { 'combat-action': { enabled: true } })
  for (const map of Object.values(game.maps)) {
    map.objectPlacements = [
      { ...place('spawn', 11), tileY: 11 },
      { ...place('ann', at[0]), tileY: at[1] },
    ]
  }
  await engine.loadMap('room')
  engine.setRuntimeMode(true)
  game.frame()
  const ann = () =>
    game.entities().find((entity: Entity) => entity.get(PlacementIdComponent)?.id === 'ann' && entity.isActive) as Actor
  return {
    ...game,
    ann,
    picture: () => pictureOf(ann()),
    walk: (...steps: MoveStep[]) => startMoveRoute(game.scene(), ann(), steps),
    /** Every picture shown over `times` frames, each named once while it stays. */
    shown(times: number, each?: () => void) {
      const seen: string[] = []
      for (let i = 0; i < times; i++) {
        game.frame()
        each?.()
        const now = pictureOf(ann())
        if (seen.at(-1) !== now) seen.push(now)
      }
      return seen
    },
  }
}

/** The sprites a figure shows, in order, `m` for one turned round; those of a placement's own picture in brackets. */
function pictureOf(actor: Actor): string {
  const { current } = actor.graphics
  const name = (graphic: Graphic | undefined): string =>
    graphic instanceof Animation
      ? graphic.frames.map((frame) => name(frame.graphic)).join()
      : `${(graphic as NumberedPicture | undefined)?.id}${graphic?.flipHorizontal ? 'm' : ''}`
  const members = (current as unknown as { members?: { graphic: Graphic }[] } | undefined)?.members
  return members ? `[${members.map(({ graphic }) => name(graphic)).join()}]` : name(current)
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('somebody who walks a round', async () => {
    await it('looks each way it goes, without a stand in between', async () => {
      const game = await play({ components: [route([7, 5], [7, 7], [5, 7], [5, 5])] })
      expect(game.shown(125)).toStrictEqual(['40,41', '20,21', '30,31', '10,11'])
    })

    await it('stands still in front of a wall and still looks at it', async () => {
      const game = await play({ components: [route([8, 5])], walls: [[7, 5]] })
      expect(game.shown(60)).toStrictEqual(['40,41', '3'])
    })

    await it('follows the hero, stands beside them and goes on when they do', async () => {
      const game = await play({ components: [{ type: 'npc-route', behavior: 'follow' }], at: [7, 11] })
      expect(game.shown(100)).toStrictEqual(['40,41', '3'])
      const [hero] = game.heroes()
      // Straight above the one who follows.
      ;(hero as Actor).pos.x -= 16
      ;(hero as Actor).pos.y -= 5 * 16
      expect(game.shown(120)).toStrictEqual(['3', '10,11', '0'])
    })

    await it('does not touch the picture while nothing changes', async () => {
      const game = await play({ components: [route([10, 5])] })
      const picture = game.ann().graphics.current
      let swaps = 0
      const { graphics } = game.ann()
      const use = graphics.use.bind(graphics) as (...args: unknown[]) => never
      graphics.use = ((...args: unknown[]) => {
        swaps++
        return use(...args)
      }) as typeof graphics.use
      game.shown(60)
      expect(game.ann().graphics.current === picture).toBe(true)
      expect(swaps).toBe(0)
    })

    await it('builds nothing for somebody who only stands', async () => {
      const game = await play()
      game.frame(30)
      expect(game.ann().has(FigureComponent)).toBe(false)
      expect(game.picture()).toBe('[1]')
    })

    await it('stands still in a pause', async () => {
      const game = await play({ components: [route([10, 5])] })
      game.frame(5)
      game.engine.pauseRun()
      const { x } = game.ann().pos
      expect(game.shown(20)).toStrictEqual(['40,41'])
      expect(game.ann().pos.x).toBe(x)
    })
  })

  await describe('a scene', async () => {
    await it('turns somebody on the spot, each way', async () => {
      const game = await play()
      const seen: string[] = []
      for (const dir of ['left', 'up', 'right', 'down'] as Facing[]) {
        game.walk({ kind: 'face', dir }, { kind: 'pause', ms: 50 })
        game.frame(2)
        seen.push(game.picture())
        game.frame(10)
        expect(game.picture()).toBe(seen.at(-1))
      }
      expect(seen).toStrictEqual(['2', '0', '3', '1'])
    })

    await it('walks and stops somebody', async () => {
      const game = await play()
      game.walk({ kind: 'walk', dir: 'left', tiles: 2 })
      expect(game.shown(60)).toStrictEqual(['30,31', '2'])
    })

    await it('leaves the hero to the hero', async () => {
      const game = await play()
      const hero = game.heroes()[0] as Actor
      startMoveRoute(game.scene(), hero, [{ kind: 'walk', dir: 'up', tiles: 1 }])
      game.frame(3)
      expect(hero.has(FigureComponent)).toBe(false)
      expect(hero.get(PlayerActorComponent)?.currentRole).toBe('walk-up')
    })
  })

  await describe('a picture the author chose', async () => {
    await it('comes back whenever the person stands, and makes way for a turn in a scene', async () => {
      const game = await play({ look: { spriteId: 1, animationId: 'asleep' } })
      expect(game.picture()).toBe('[50,51]')
      game.walk({ kind: 'walk', dir: 'left', tiles: 1 })
      expect(game.shown(40)).toStrictEqual(['30,31', '[50,51]'])
      game.walk({ kind: 'face', dir: 'up' })
      expect(game.shown(10)).toStrictEqual(['0'])
      game.walk({ kind: 'walk', dir: 'up', tiles: 1 })
      expect(game.shown(40)).toStrictEqual(['10,11', '[50,51]'])
    })

    await it('is a single picture too, if it is none of those to walk with', async () => {
      const own = await play({ look: { spriteId: 55 } })
      own.walk({ kind: 'walk', dir: 'left', tiles: 1 })
      expect(own.shown(40)).toStrictEqual(['30,31', '[55]'])
      const plain = await play({ look: { spriteId: 1 } })
      plain.walk({ kind: 'walk', dir: 'left', tiles: 1 })
      expect(plain.shown(40)).toStrictEqual(['30,31', '2'])
    })

    await it('does not march on when it was a walking one', async () => {
      const game = await play({ look: { spriteId: 1, animationId: 'walk-down' } })
      expect(game.picture()).toBe('[20,21]')
      game.walk({ kind: 'walk', dir: 'down', tiles: 1 })
      expect(game.shown(40)).toStrictEqual(['20,21', '1'])
    })
  })

  await describe('a sheet', async () => {
    const steps: MoveStep[] = [
      { kind: 'walk', dir: 'left', tiles: 1 },
      { kind: 'walk', dir: 'down', tiles: 1 },
    ]
    const shows = async (roles: CharacterAnimation[] | undefined, look?: Record<string, unknown>) => {
      const game = await play({ look, ...(roles ? { roles } : { roles: [] }) })
      game.walk(...steps)
      return game.shown(60)
    }

    await it('without pictures to walk with keeps the one it has', async () => {
      expect(await shows([])).toStrictEqual(['[1]'])
      expect(await shows([role('asleep', 50)])).toStrictEqual(['[1]'])
    })

    await it('that was only imported keeps the one it has', async () => {
      const seeded = WHOLE.slice(0, 8).map(({ id }) => role(id, 0))
      expect(await shows(seeded, { spriteId: 7 })).toStrictEqual(['[7]'])
    })

    await it('with one direction filled in shows that one and its own picture for the rest', async () => {
      const half = WHOLE.slice(0, 8).map((own) => (own.id.endsWith('down') ? own : role(own.id, 0)))
      expect(await shows(half)).toStrictEqual(['[1]', '20,21', '1'])
      expect(await shows([role('walk-down', 20, 21)])).toStrictEqual(['[1]', '20,21', '20'])
    })

    await it('with one drawing turns it round to the side that was mirrored', async () => {
      const oneDrawing = WHOLE.slice(0, 8).map(({ id }) => role(id, 7))
      const game = await play({ look: { spriteId: 7 }, roles: mirrorSide(oneDrawing, 'left') ?? [] })
      game.walk(
        { kind: 'walk', dir: 'left', tiles: 2 },
        { kind: 'walk', dir: 'right', tiles: 2 },
        { kind: 'walk', dir: 'left', tiles: 1 },
      )
      expect(game.shown(80)).toStrictEqual(['7m', '[7]', '7m'])
    })

    await it('with only standing pictures turns without moving the feet', async () => {
      expect(await shows(WHOLE.slice(0, 4))).toStrictEqual(['2', '1'])
    })

    await it('that has one walk for all directions moves the feet', async () => {
      const round = WHOLE.slice(0, 8).map(({ id }) => (id.startsWith('idle') ? role(id, 7) : role(id, 8, 9)))
      expect(await shows(round, { spriteId: 7 })).toStrictEqual(['8,9', '7'])
    })

    await it('that is not there leaves nobody without a picture', async () => {
      const game = await play({ look: { spriteSetId: 'gone', spriteId: 1 } })
      const before = game.ann().graphics.current
      walkFigure(game.ann(), game.scene().mapResource, 'left')
      turnFigure(game.ann(), game.scene().mapResource, 'up')
      expect(before !== undefined && game.ann().graphics.current === before).toBe(true)
    })
  })

  await describe('an enemy', async () => {
    await it('looks where it goes on its round', async () => {
      const game = await play({ components: [enemy('patrol'), route([7, 5], [7, 7], [5, 7], [5, 5])] })
      expect(game.shown(110)).toStrictEqual(['[1]', '40,41', '20,21', '30,31', '10,11'])
    })

    await it('looks along the wall it slides along, and stands where it cannot go on', async () => {
      const walls = Array.from({ length: 12 }, (_, y) => [7, y] as const)
      const game = await play({ components: [enemy('chase')], walls, at: [6, 5] })
      // The hero is down on the right.
      const seen = game.shown(140)
      expect(seen.slice(-2)).toStrictEqual(['20,21', '1'])
      expect(seen.length <= 4).toBe(true)
    })

    await it('stands and keeps looking the same way while it is pushed', async () => {
      const game = await play({ components: [enemy('patrol'), route([10, 5], [1, 5])] })
      game.frame(20)
      expect(game.picture()).toBe('40,41')
      const [hero] = game.heroes()
      ;(hero as Actor).pos.x = game.ann().pos.x + 20
      ;(hero as Actor).pos.y = game.ann().pos.y
      const { x } = game.ann().pos
      game.engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, {
        target: named(game.ann()),
        amount: 0,
        source: named(hero),
      })
      expect(game.shown(7)).toStrictEqual(['3'])
      expect(game.ann().pos.x < x).toBe(true)
      expect(game.shown(20)).toStrictEqual(['3', '40,41'])
    })

    await it('goes on looking where a scene left it', async () => {
      const game = await play({ components: [enemy('stationary')] })
      game.walk({ kind: 'walk', dir: 'left', tiles: 1 }, { kind: 'face', dir: 'up' })
      expect(game.shown(60)).toStrictEqual(['30,31', '0'])
      expect(game.ann().get(FigureComponent)?.moving).toBe(false)
    })

    await it('comes back as it was placed', async () => {
      const game = await play({ components: [enemy('patrol'), route([9, 5]), { type: 'stats', maxHp: 1, hp: 1 }] })
      game.frame(30)
      const before = game.ann()
      game.engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, { target: named(before), amount: 99 })
      game.frame(3)
      expect(game.ann()).toBeUndefined()
      for (let i = 0; i < 4000 && !game.ann(); i++) game.frame()
      expect(game.ann() === before).toBe(false)
      expect(game.picture()).toBe('[1]')
    })
  })

  await describe('the end of a run and a door', async () => {
    await it('gives the editor its picture back, and a new run starts with it', async () => {
      const game = await play({ components: [route([10, 5])] })
      const authored = () => (game.ann().graphics.current as unknown as { members: unknown[] }).members.length
      game.frame(10)
      expect(game.picture()).toBe('40,41')
      game.engine.setRuntimeMode(false)
      // The frame around the cell, and the picture in it.
      expect(authored()).toBe(2)
      expect(game.ann().has(FigureComponent)).toBe(false)
      game.engine.setRuntimeMode(true)
      expect(game.picture()).toBe('[1]')
      game.frame()
      expect(game.picture()).toBe('40,41')
    })

    await it('starts afresh there and back', async () => {
      const game = await play({ components: [route([10, 5])] })
      game.frame(10)
      for (const map of ['cave', 'room']) {
        await game.engine.loadMap(map, { keepRuntimeMode: true })
        expect(game.picture()).toBe('[1]')
        game.frame(2)
        expect(game.picture()).toBe('40,41')
        expect(game.ann().get(NpcWalkComponent)?.moving).toBe(true)
      }
    })
  })

  await describe('another look by a flag', async () => {
    await it('walks on in it at once, the same way', async () => {
      const game = await play({
        components: [route([10, 5])],
        roles: WHOLE.map(({ id, frames }) => role(id, ...frames.map(({ spriteId }) => spriteId + 1))),
        states: [
          {
            id: 'angry',
            name: 'Angry',
            when: { type: 'counter', flag: 'count', op: '≥', value: 1 },
            components: [{ type: 'visual', spriteSetId: 'other', ...DOWN }],
          },
        ],
      })
      game.frame(3)
      expect(game.picture()).toBe('41,42')
      game.engine.setFlag('count', 1)
      game.frame()
      expect(game.picture()).toBe('40,41')
    })
  })

  await describe('somebody who faces a side from the start', async () => {
    const facing = (side: Facing, more: Record<string, unknown> = {}) => ({ type: 'npc-route', facing: side, ...more })
    /** The picture in the editor, without the frame around the cell. */
    const inEditor = (game: Awaited<ReturnType<typeof play>>) => {
      game.engine.setRuntimeMode(false)
      return game.picture().split(',').pop()
    }

    await it('stands that way in a run and in the editor', async () => {
      for (const [side, picture] of [
        ['up', '0'],
        ['left', '2'],
        ['right', '3'],
      ] as const) {
        const game = await play({ components: [facing(side)] })
        expect(game.picture()).toBe(`[${picture}]`)
        expect(inEditor(game)).toBe(`${picture}]`)
      }
    })

    await it('turns to where they walk', async () => {
      const game = await play({
        components: [facing('up', { behavior: 'route', waypoints: route([10, 5]).waypoints })],
      })
      expect(game.shown(5).at(-1)).toBe('40,41')
      const enemyLook = await play({ components: [enemy('stationary'), facing('left')] })
      expect(enemyLook.shown(5)).toStrictEqual(['[2]'])
    })

    await it('keeps a pose of its own, and the authored picture where the sheet has none for that side', async () => {
      const asleep = await play({ look: { spriteId: 50, animationId: 'asleep' }, components: [facing('left')] })
      expect(asleep.picture()).toBe('[50,51]')
      const flat = await play({ roles: [role('idle-down', 1)], components: [facing('left')] })
      expect(flat.picture()).toBe('[1]')
    })

    await it('looks as authored without a side', async () => {
      expect((await play({ components: [{ type: 'npc-route' }] })).picture()).toBe('[1]')
    })
  })
}
