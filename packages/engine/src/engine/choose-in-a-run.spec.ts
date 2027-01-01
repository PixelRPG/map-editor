/** Somebody builds while a friend plays on: they choose what they see, where it is by now. */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, PointerType, Rectangle } from 'excalibur'
import {
  ActiveTileComponent,
  ActiveToolComponent,
  type EditorTool,
  PlacementIdComponent,
  SelectedPlacementsComponent,
} from '../components/index.ts'
import type { AwarenessManager } from '../sync/awareness.ts'
import { RemoteCursorRenderer } from '../sync/remote-cursor-renderer.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { buildWithFriend } from './hands-on-the-map.fixture.ts'
import type { Point } from './hand.fixture.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { GUEST } from './two-devices-rig.ts'
import { tileOf } from './two-heroes-rig.ts'

const TILE = 16
/** Where Olaf begins, and where his round leads. */
const HOME = { x: 17, y: 21 }
const ROUND = [
  { tileX: 23, tileY: 21 },
  { tileX: 17, tileY: 21 },
]
const OLAF = [
  { type: 'visual', spriteSetId: 'none', spriteId: 0 },
  { type: 'collision' },
  { type: 'movement', tilesPerSec: 2 },
  { type: 'npc-route', behavior: 'route', waypoints: ROUND },
]
const HIDDEN = [{ type: 'trigger', on: 'step' }]
const [MOUSE, FINGER] = [PointerType.Mouse, PointerType.Touch]

/** Olaf has walked two tiles or more off, and goes on. He is taller than a tile. */
async function olafIsAway() {
  const game = await buildWithFriend({
    things: [
      { id: 'olaf', at: [HOME.x, HOME.y], components: OLAF },
      { id: 'stone', at: [18, 24], components: [{ type: 'collision' }] },
      { id: 'hidden', at: [17, 23], components: HIDDEN },
    ],
    canPaint: true,
  })
  const { rig, scene, hand, engine } = game
  const body = (id: string, at = rig.leader) =>
    at.game.scene().world.entities.find((one) => one.isActive && one.get(PlacementIdComponent)?.id === id) as
      | Actor
      | undefined
  const olaf = body('olaf')
  const stone = body('stone')
  if (!olaf || !stone) throw new Error('nobody there')
  // The rig has no sheets, so they get their pictures here.
  olaf.graphics.use(new Rectangle({ width: TILE, height: 24 }))
  stone.graphics.use(new Rectangle({ width: TILE, height: TILE }))
  const asked: unknown[] = []
  engine.events.on(EngineEvent.PLACEMENT_MOVE_REQUESTED, (move) => void asked.push(move))
  const take = (tool: EditorTool) => SessionState.set(scene(), new ActiveToolComponent(tool))
  take('select')
  for (let i = 0; i < 60 && olaf.pos.x < (HOME.x + 2.5) * TILE; i++) await rig.pass(50)
  const middleOf = (x: number, y: number) => hand.seen({ x: (x + 0.5) * TILE, y: (y + 0.5) * TILE })
  return {
    ...game,
    olaf,
    body,
    asked,
    take,
    middleOf,
    /** Where he is on the canvas now, or so many pixels beside that. */
    at: (dx = 0, dy = 0): Point => {
      const [x, y] = hand.seen(olaf.pos)
      return [x + dx, y + dy]
    },
    chosen: () => SessionState.get(scene(), SelectedPlacementsComponent)?.placementIds ?? [],
    /** On which tile the mark of where a thing begins is. */
    mark: (id = 'olaf') => {
      const mark = scene().world.entities.find((one) => one.isActive && one.name === `home-mark:${id}`)
      return mark ? tileOf(mark as Actor) : null
    },
    ring: () => scene().world.entities.find((one) => one.name === 'selection-highlight:olaf') as Actor | undefined,
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('choosing while somebody builds and a friend plays', async () => {
    await it('takes somebody who walks by their picture, with the mouse and with a finger', async () => {
      for (const type of [MOUSE, FINGER]) {
        const { rig, hand, at, chosen, ring, olaf, mark } = await olafIsAway()
        // His head, which is over the tile above.
        hand.tap(at(3, -10), type)
        expect(chosen()).toStrictEqual(['olaf'])
        const before = olaf.pos.x
        await rig.pass(400)
        expect(olaf.pos.x === before).toBe(false)
        expect(ring()?.pos.x).toBe(olaf.pos.x)
        expect(mark()).toStrictEqual([HOME.x, HOME.y])
      }
    })

    await it('forgives a finger half a tile, and the mouse nothing', async () => {
      const { hand, at, chosen } = await olafIsAway()
      hand.tap(at(0, 18), MOUSE)
      expect(chosen()).toStrictEqual([])
      hand.tap(at(0, 18), FINGER)
      expect(chosen()).toStrictEqual(['olaf'])
      hand.tap(at(0, 23), FINGER)
      expect(chosen()).toStrictEqual([])
    })

    await it('takes by the tile it was placed on what is not seen anywhere there', async () => {
      const { rig, scene, hand, middleOf, chosen, mark } = await olafIsAway()
      for (const [id, x, y] of [
        ['stone', 18, 24],
        ['hidden', 17, 23],
        ['olaf', HOME.x, HOME.y],
      ] as const) {
        hand.tap(middleOf(x, y))
        expect(chosen()).toStrictEqual([id])
      }
      await rig.pass(50)
      expect(mark()).toStrictEqual([HOME.x, HOME.y])
      SessionState.set(scene(), new SelectedPlacementsComponent(['stone']))
      await rig.pass(50)
      expect([mark(), mark('stone')]).toStrictEqual([null, null])
    })

    await it('takes nothing of the map where a friend stands', async () => {
      const { rig, hand, engine, chosen, middleOf } = await olafIsAway()
      hand.tap(middleOf(18, 24))
      expect(chosen()).toStrictEqual(['stone'])
      const friend = rig.hero(rig.leader, GUEST)
      if (!friend) throw new Error('no friend')
      const [x, y] = tileOf(friend)
      expect(engine.movePlacement('stone', x, y)).toBe(true)
      hand.tap(hand.seen(friend.pos))
      expect(chosen()).toStrictEqual([])
    })

    await it('holds somebody who walks as long as they are pressed, and everybody sees it', async () => {
      for (const type of [MOUSE, FINGER]) {
        const { rig, hand, at, olaf, body, chosen } = await olafIsAway()
        const point = at()
        hand.down(point, type)
        await rig.pass(300)
        const held = olaf.pos.x
        await rig.pass(1500)
        expect(olaf.pos.x).toBe(held)
        expect(Math.abs((body('olaf', rig.guest)?.pos.x ?? 0) - held)).toBeLessThan(2)
        hand.up(point, type)
        expect(chosen()).toStrictEqual(['olaf'])
        const ways = new Set<number>()
        for (let i = 0; i < 40; i++) {
          await rig.pass(100)
          ways.add(Math.floor(olaf.pos.x / TILE))
          expect(olaf.pos.x).toBeGreaterThan(HOME.x * TILE)
          expect(olaf.pos.x).toBeLessThan(24 * TILE)
        }
        // He goes on with his round, all of it.
        expect(ways.size).toBeGreaterThan(3)
        expect(rig.along.problem).toBe(null)
      }
    })

    await it('moves where a thing begins, by its mark, and scrolls the map from anywhere else', async () => {
      const { rig, engine, scene, hand, at, olaf, asked, drag, middleOf, mark } = await olafIsAway()
      const ALONG = [
        [40, 24],
        [40, 24],
      ]
      // He is not chosen yet: the outline of his tile is quiet, and no handle.
      expect(await drag(MOUSE, middleOf(HOME.x, HOME.y))).toStrictEqual(ALONG)
      expect(asked).toStrictEqual([])
      // Both ends of that way are in the middle of the picture, where the view stays.
      scene().camera.y += 60
      // The sign of the hidden spot is as loud as outside a run.
      expect(await drag(MOUSE, middleOf(17, 23))).toStrictEqual([
        [0, 0],
        [0, 0],
      ])
      expect(asked.splice(0)).toMatchObject([{ placementId: 'hidden' }])
      // Taken at the lower edge and dragged out of the picture, the view goes along until it is let go.
      scene().camera.y -= 60
      const [, edge] = middleOf(17, 23)
      const { height } = scene().engine.screen.resolution
      expect([edge < height, edge + 24 > height]).toStrictEqual([true, true])
      const [atOnce, later] = await drag(MOUSE, middleOf(17, 23))
      expect(atOnce[1]).toBeLessThan(0)
      expect(later).toStrictEqual(atOnce)
      const row = 23 + Math.floor((8 + 24 - atOnce[1]) / TILE)
      expect(asked.splice(0)).toStrictEqual([{ placementId: 'hidden', coords: { x: 20, y: row } }])
      scene().camera.y += atOnce[1]
      engine.setSelectedPlacements([])
      for (let i = 0; i < 80 && olaf.pos.x < (HOME.x + 2.5) * TILE; i++) await rig.pass(50)
      expect(await drag(MOUSE, at())).toStrictEqual(ALONG)
      expect(asked).toStrictEqual([])
      hand.tap(at())
      await rig.pass(50)
      expect(mark()).toStrictEqual([HOME.x, HOME.y])
      hand.down(middleOf(HOME.x, HOME.y))
      hand.move(middleOf(HOME.x, HOME.y + 1))
      hand.move(middleOf(HOME.x, HOME.y + 3))
      hand.up(middleOf(HOME.x, HOME.y + 3))
      expect(asked).toStrictEqual([{ placementId: 'olaf', coords: { x: HOME.x, y: HOME.y + 3 } }])
    })

    await it('shows who belongs on an empty tile, and the way to them, under the pointer and while they are chosen', async () => {
      const { rig, scene, hand, at, middleOf, chosen } = await olafIsAway()
      const drawn = () => {
        const home = scene().world.entities.find((one) => one.isActive && one.name === 'home-mark:olaf')
        const way = scene().world.entities.find((one) => one.isActive && one.name === 'home-way') as Actor | undefined
        return home ? { hasFrame: home.children.length > 0, hasWay: way?.graphics.isVisible === true } : null
      }
      for (const over of [middleOf(HOME.x, HOME.y), at()]) {
        hand.move(over)
        await rig.pass(20)
        expect(drawn()).toStrictEqual({ hasFrame: false, hasWay: true })
        hand.move(middleOf(18, 25))
        await rig.pass(20)
        expect(drawn()).toBe(null)
      }
      hand.tap(middleOf(HOME.x, HOME.y))
      hand.move(middleOf(18, 25))
      await rig.pass(20)
      expect([chosen(), drawn()]).toStrictEqual([['olaf'], { hasFrame: true, hasWay: true }])
    })

    await it('means what lies there as the game begins while that is shown, and friends play on', async () => {
      const { rig, engine, hand, at, olaf, asked, drag, middleOf, chosen, ring, mark } = await olafIsAway()
      Object.assign(engine.excalibur, { showDebug: () => {} })
      engine.setShowBeginning(true)
      await rig.pass(50)
      const from = olaf.pos.x
      hand.tap(at())
      expect(chosen()).toStrictEqual([])
      hand.tap(middleOf(HOME.x, HOME.y))
      await rig.pass(200)
      const onTile = () => (ring() ? tileOf(ring() as Actor) : null)
      expect([chosen(), onTile(), mark()]).toStrictEqual([['olaf'], [HOME.x, HOME.y], null])
      // He goes on with his round, unseen, and nobody holds him.
      expect(olaf.pos.x === from).toBe(false)
      // A drag moves at once, as outside a run.
      engine.setSelectedPlacements([])
      await drag(MOUSE, middleOf(HOME.x, HOME.y))
      expect(asked).toMatchObject([{ placementId: 'olaf' }])
      const friend = rig.hero(rig.leader, GUEST)
      if (!friend) throw new Error('no friend')
      engine.setSelectedPlacements([])
      hand.tap(hand.seen(friend.pos))
      expect(chosen()).toStrictEqual([])
      // Back in the world as it is, the ring is around him again.
      hand.tap(middleOf(HOME.x, HOME.y))
      engine.setShowBeginning(false)
      await rig.pass(50)
      expect(ring()?.pos.x).toBe(olaf.pos.x)
      expect(rig.along.problem).toBe(null)
    })

    await it('has the frame of another who builds go along with him, too', async () => {
      const { rig, engine, olaf, scene } = await olafIsAway()
      Object.assign(engine.excalibur, { showDebug: () => {} })
      const tom = {
        peerId: 'tom',
        info: { displayName: 'Tom', color: '#3584e4' },
        cursor: null,
        selection: { placementIds: ['olaf'] },
      }
      let tell = (_peer: typeof tom) => {}
      const awareness = {
        on: (name: string, listener: typeof tell) => {
          if (name === 'peer-changed') tell = listener
          return () => {}
        },
        getPeers: () => [tom],
      }
      const renderer = new RemoteCursorRenderer(engine, awareness as unknown as AwarenessManager)
      const frame = () => scene().world.entities.find((one) => one.name === 'selection-highlight:olaf' && one.isActive)
      tell(tom)
      const before = olaf.pos.x
      await rig.pass(400)
      expect(olaf.pos.x === before).toBe(false)
      expect((frame() as Actor).pos.x).toBe(olaf.pos.x)
      engine.setShowBeginning(true)
      await rig.pass(100)
      expect(tileOf(frame() as Actor)).toStrictEqual([HOME.x, HOME.y])
      renderer.close()
    })

    await it('paints where somebody began who has walked off', async () => {
      const { scene, engine, hand, at, take, chosen, middleOf } = await olafIsAway()
      take('pencil')
      SessionState.set(scene(), new ActiveTileComponent(4))
      const painted: unknown[] = []
      engine.events.on(EngineEvent.TILE_PLACED, ({ coords }) => void painted.push(coords))
      hand.tap(middleOf(HOME.x, HOME.y))
      expect([chosen(), painted]).toStrictEqual([[], [HOME]])
      hand.tap(at())
      expect([chosen(), painted.length]).toStrictEqual([['olaf'], 1])
    })
  })
}
