import { describe, expect, it } from '@gjsify/unit'
import {
  type Command,
  EngineEvent,
  executeCommandOnScene,
  type FriendsWork,
  type LostEdit,
  PaintCellsCommand,
  PlaceObjectCommand,
  writtenOverOnMap,
} from '@pixelrpg/engine'
import { DOM_AVAILABLE } from '@pixelrpg/engine/played-project'

import { type Rig, type Side, twoGames, wait } from './two-games.test-data.ts'

const settle = () => wait(20)
const STONE = { id: 'stone', name: 'Stone', components: [] }

type Who = 'host' | 'guest'

interface Two {
  rig: Rig
  me: Side
  friend: Side
  /** What the undoer heard later than the undo itself. */
  later: FriendsWork[]
}

async function together(who: Who): Promise<Two> {
  const rig = await twoGames()
  await rig.host.openMap('room')
  await rig.join()
  await rig.guest.openMap('room')
  const me = rig[who]
  const later: FriendsWork[] = []
  me.engine?.events.on(EngineEvent.FRIENDS_WORK_KEPT, ({ work }) => later.push(work))
  return { rig, me, friend: rig[who === 'host' ? 'guest' : 'host'], later }
}

function draw(side: Side, tileX: number, sprite: number, layerId: string): void {
  const cell = (id: number | undefined) => (id ? [{ spriteSetId: 'terrain', spriteId: id }] : [])
  const previousSprites = cell(side.row('room', layerId)[tileX])
  const cells = [{ tileX, tileY: 0, sprites: cell(sprite), previousSprites }]
  side.engine?.executeCommand(new PaintCellsCommand({ layerId, cells }))
}

const layers = (side: Side) => side.map('room').layers.map(({ id }) => id)
const thing = (side: Side, id: string) => side.map('room').objectPlacements?.find((one) => one.id === id)

function expectSame({ host, guest }: Rig): void {
  expect(guest.digest('room')).toBe(host.digest('room'))
  expect([host.differs, guest.differs]).toStrictEqual([0, 0])
}

/** Tiles and a thing as one step, as a copied piece of the map is laid. */
function layPiece(side: Side, tileX: number, sprite: number, layerId: string, id: string): void {
  const { engine } = side
  const scene = engine?.excalibur?.currentScene
  if (!engine || !scene) throw new Error('no map')
  const cell = (spriteId: number | undefined) => (spriteId ? [{ spriteSetId: 'terrain', spriteId }] : [])
  const previousSprites = cell(side.row('room', layerId)[tileX])
  const tiles = new PaintCellsCommand({
    layerId,
    cells: [{ tileX, tileY: 0, sprites: cell(sprite), previousSprites }],
  })
  engine.executeCommand(tiles)
  const placement = { id, layerId, tileX, tileY: 0, inline: STONE }
  executeCommandOnScene(scene, engine.events, new PlaceObjectCommand({ placement }), undefined, tiles)
}

/** When the friend's work and the undo reach the other side. */
type Order = 'the friend was first' | 'they cross' | 'they cross, my line is slow' | 'they cross, their line is slow'
const ORDERS: readonly Order[] = [
  'the friend was first',
  'they cross',
  'they cross, my line is slow',
  'they cross, their line is slow',
]

/** Runs `work` of the friend and an undo in every order, by host and guest. */
async function everyOrder(
  prepare: (two: Two) => void | Promise<void>,
  work: (two: Two) => void,
  kept: FriendsWork,
  check: (two: Two) => void,
  isHeard: (who: Who, order: Order) => boolean = () => true,
): Promise<void> {
  for (const who of ['host', 'guest'] as const) {
    for (const order of ORDERS) {
      const two = await together(who)
      const { rig, me, later } = two
      await prepare(two)
      await settle()
      const mine = order.includes('my line') ? rig.hold(who) : null
      const theirs = order.includes('their line') ? rig.hold(who === 'host' ? 'guest' : 'host') : null
      work(two)
      if (order === 'the friend was first') await settle()
      const step = me.engine?.stepByHand('undo')
      await settle()
      mine?.()
      theirs?.()
      await settle()
      const said = [step?.kept ?? [], later].flat()
      if (String(said) !== (isHeard(who, order) ? kept : '')) throw new Error(`${who}, ${order}: said ${said}`)
      check(two)
      expectSame(rig)
      me.engine?.redo()
      await settle()
      check(two)
      expectSame(rig)
      await rig.close()
    }
  }
}

export default async () => {
  await describe('undo beside a friend', async () => {
    if (!DOM_AVAILABLE) return

    await it('leaves a new layer the friend drew on', async () => {
      await everyOrder(
        ({ me }) => void me.engine?.addLayer({ id: 'air', name: 'Air', visible: true }),
        ({ friend }) => draw(friend, 1, 2, 'air'),
        'layer-drawn',
        ({ rig }) => {
          for (const side of [rig.host, rig.guest]) {
            expect(layers(side)).toStrictEqual(['ground', 'air'])
            expect(side.row('room', 'air')).toStrictEqual({ 1: 2 })
          }
        },
      )
    })

    await it('takes back what is ours on that layer, one step each', async () => {
      const two = await together('host')
      two.me.engine?.addLayer({ id: 'air', name: 'Air', visible: true })
      draw(two.me, 0, 1, 'air')
      await settle()
      draw(two.friend, 1, 2, 'air')
      await settle()
      two.me.engine?.undo()
      await settle()
      expect(two.friend.row('room', 'air')).toStrictEqual({ 1: 2 })
      expect(two.me.engine?.canUndo()).toBe(true)
      expect(two.me.engine?.stepByHand('undo')?.kept).toBe('layer-drawn')
      expect(two.me.engine?.canUndo()).toBe(false)
      expectSame(two.rig)
      await two.rig.close()
    })

    await it('leaves a new layer the friend put a thing on', async () => {
      await everyOrder(
        ({ me }) => void me.engine?.addLayer({ id: 'air', name: 'Air', visible: true }),
        ({ friend }) => void friend.engine?.placeInlineObjectAt(STONE, 'air', 1, 0),
        'layer-filled',
        ({ rig }) => {
          for (const side of [rig.host, rig.guest]) {
            const there = side.map('room').objectPlacements?.filter(({ layerId }) => layerId === 'air')
            expect([layers(side), there?.length]).toStrictEqual([['ground', 'air'], 1])
          }
        },
      )
    })

    await it('leaves a copy of a layer the friend worked on', async () => {
      await everyOrder(
        async ({ me }) => {
          draw(me, 0, 1, 'ground')
          me.engine?.duplicateLayer('ground', { id: 'copy', name: 'Copy' })
        },
        ({ friend }) => {
          const id = friend.map('room').objectPlacements?.find(({ layerId }) => layerId === 'copy')?.id ?? ''
          friend.engine?.movePlacement(id, 1, 0)
        },
        'layer-changed',
        ({ rig }) =>
          expect([layers(rig.host), rig.host.row('room', 'copy')]).toStrictEqual([['ground', 'copy'], { 0: 1 }]),
      )
    })

    await it('leaves a thing the friend changed', async () => {
      let id = ''
      await everyOrder(
        ({ me }) => {
          id = me.engine?.placeInlineObjectAt(STONE, 'ground', 2, 0) ?? ''
        },
        ({ friend }) => void friend.engine?.movePlacement(id, 1, 0),
        'thing-changed',
        ({ rig }) => expect([thing(rig.host, id)?.tileX, thing(rig.guest, id)?.tileX]).toStrictEqual([1, 1]),
      )
    })

    await it('leaves a thing where the friend moved it', async () => {
      const put = async ({ me }: Two) => {
        const placement = { id: 'post', layerId: 'ground', tileX: 0, tileY: 0, inline: STONE }
        me.engine?.executeCommand(new PlaceObjectCommand({ placement }))
        await settle()
        me.engine?.movePlacement('post', 2, 0)
      }
      await everyOrder(
        put,
        ({ friend }) => void friend.engine?.movePlacement('post', 1, 0),
        'thing-changed',
        ({ rig }) => expect([thing(rig.host, 'post')?.tileX, thing(rig.guest, 'post')?.tileX]).toStrictEqual([1, 1]),
        // The host's undo was first then, and the friend moved the thing after it.
        (who, order) => who === 'guest' || order === 'the friend was first',
      )
    })

    await it('leaves the place that counted when both moved a thing at once, and says so to the one who lost', async () => {
      for (const isSame of [false, true]) {
        const { rig } = await together('host')
        const { host, guest } = rig
        const placement = { id: 'post', layerId: 'ground', tileX: 0, tileY: 0, inline: STONE }
        host.engine?.executeCommand(new PlaceObjectCommand({ placement }))
        await settle()
        const heard: string[] = []
        for (const [who, side] of Object.entries({ host, guest })) {
          if (side.session) side.session.onMapOverruled = (all) => heard.push(`${who} ${all.length > 0}`)
        }
        host.engine?.movePlacement('post', 2, 0)
        guest.engine?.movePlacement('post', isSame ? 2 : 1, 0)
        await settle()
        expect(heard).toStrictEqual(isSame ? [] : ['host true'])
        expect(host.engine?.stepByHand('undo')?.kept).toBe(isSame ? undefined : 'thing-changed')
        await settle()
        expect([thing(host, 'post')?.tileX, thing(guest, 'post')?.tileX]).toStrictEqual(isSame ? [0, 0] : [1, 1])
        expectSame(rig)
        await rig.close()
      }
    })

    await it('leaves the thing of a copied piece the friend changed, and takes its tiles', async () => {
      await everyOrder(
        ({ me }) => layPiece(me, 2, 1, 'ground', 'chest'),
        ({ friend }) => void friend.engine?.movePlacement('chest', 1, 0),
        'thing-changed',
        ({ rig }) => expect([thing(rig.host, 'chest')?.tileX, thing(rig.guest, 'chest')?.tileX]).toStrictEqual([1, 1]),
      )
      const { rig, me, friend } = await together('guest')
      layPiece(me, 2, 1, 'ground', 'chest')
      await settle()
      friend.engine?.movePlacement('chest', 1, 0)
      await settle()
      me.engine?.undo()
      await settle()
      expect([rig.host.row('room', 'ground')[2], thing(rig.host, 'chest')?.tileX]).toStrictEqual([undefined, 1])
      expectSame(rig)
      await rig.close()
    })

    await it('leaves a thing on another map that belongs to the step and the friend changed', async () => {
      for (const who of ['host', 'guest'] as const) {
        for (const isCrossing of [false, true]) {
          const { rig, me, friend } = await together(who)
          const door = new PlaceObjectCommand({
            placement: { id: 'back', layerId: 'ground', tileX: 0, tileY: 0, inline: STONE },
          })
          await me.openMap('cave')
          me.engine?.executeCommand(door)
          await me.openMap('room')
          draw(me, 0, 1, 'ground')
          me.engine?.joinNewestStep('cave', door)
          await settle()
          friend.change('cave', 'back', (one) => ({ ...one, tileX: 1 }))
          if (!isCrossing) await settle()
          const step = me.engine?.stepByHand('undo')
          await settle()
          if (!isCrossing) expect([who, step?.kept]).toStrictEqual([who, 'thing-changed'])
          for (const side of [rig.host, rig.guest]) {
            const back = side.map('cave').objectPlacements?.find(({ id }) => id === 'back')?.tileX
            expect([who, isCrossing, back, side.row('room', 'ground')[0]]).toStrictEqual([
              who,
              isCrossing,
              1,
              undefined,
            ])
          }
          expect(rig.guest.digest('cave')).toBe(rig.host.digest('cave'))
          expectSame(rig)
          await rig.close()
        }
      }
    })

    await it('leaves the thing and the layer it is on', async () => {
      let id = ''
      for (const who of ['host', 'guest'] as const) {
        const { rig, me, friend } = await together(who)
        me.engine?.addLayer({ id: 'air', name: 'Air', visible: true })
        id = me.engine?.placeInlineObjectAt(STONE, 'air', 2, 0) ?? ''
        await settle()
        me.engine?.undo()
        me.engine?.undo()
        friend.engine?.movePlacement(id, 1, 0)
        await settle()
        expect([layers(rig.host), thing(rig.host, id)?.tileX]).toStrictEqual([['ground', 'air'], 1])
        expectSame(rig)
        await rig.close()
      }
    })

    await it('takes away the thing once the friend has undone the change', async () => {
      const { rig, me, friend } = await together('guest')
      const id = me.engine?.placeInlineObjectAt(STONE, 'ground', 2, 0) ?? ''
      await settle()
      friend.engine?.movePlacement(id, 1, 0)
      await settle()
      friend.engine?.undo()
      await settle()
      expect(me.engine?.stepByHand('undo')?.kept).toBe(undefined)
      await settle()
      expect([thing(me, id), thing(friend, id)]).toStrictEqual([undefined, undefined])
      expectSame(rig)
      await rig.close()
    })

    await it('leaves a layer where the friend moved it', async () => {
      const three = ({ me }: Two) => {
        for (const id of ['a', 'b', 'c']) me.engine?.addLayer({ id, name: id, visible: true })
        me.engine?.reorderLayer('a', 2)
      }
      await everyOrder(
        three,
        ({ friend }) => void friend.engine?.reorderLayer('a', 0),
        'layer-moved',
        ({ rig }) => expect(layers(rig.host)).toStrictEqual(['a', 'ground', 'b', 'c']),
        // The host's undo was first then, and the friend moved the layer after it.
        (who, order) => who === 'guest' || order === 'the friend was first',
      )
    })

    await it('puts a moved layer beside the one it was beside, wherever that is now', async () => {
      for (const who of ['host', 'guest'] as const) {
        for (const slow of [false, true]) {
          const { rig, me, friend } = await together(who)
          for (const id of ['a', 'b', 'c']) me.engine?.addLayer({ id, name: id, visible: true })
          me.engine?.reorderLayer('a', 3)
          await settle()
          const release = slow ? rig.hold(who === 'host' ? 'guest' : 'host') : null
          friend.engine?.addLayer({ id: 'new', name: 'New', visible: true })
          friend.engine?.reorderLayer('new', 0)
          if (!slow) await settle()
          me.engine?.undo()
          await settle()
          release?.()
          await settle()
          expect(layers(rig.host)).toStrictEqual(['new', 'ground', 'a', 'b', 'c'])
          expectSame(rig)
          me.engine?.redo()
          await settle()
          expect(layers(rig.host)).toStrictEqual(['new', 'ground', 'b', 'c', 'a'])
          expectSame(rig)
          await rig.close()
        }
      }
    })

    await it('gives a name back that the friend knowingly wrote over', async () => {
      for (const who of ['host', 'guest'] as const) {
        const { rig, me, friend } = await together(who)
        me.engine?.renameLayer('ground', 'Forest')
        await settle()
        const told: Command[] = []
        const [mine, theirs] = [me.session, friend.session]
        if (!mine || !theirs) throw new Error('no session')
        mine.onMapWrittenOver = (_mapId, command) => told.push(command)
        friend.engine?.renameLayer('ground', 'Grass')
        await settle()
        expect(told).toStrictEqual([])
        theirs.isWritingOver = () => true
        friend.engine?.renameLayer('ground', 'Meadow')
        await settle()
        const over = told[0] && writtenOverOnMap(told[0])
        expect(over?.changes.map(({ was, next }) => [was, next])).toStrictEqual([['Grass', 'Meadow']])
        expect([mine.wroteOnMap('Forest'), mine.wroteOnMap('Grass')]).toStrictEqual([true, false])
        if (over) me.engine?.executeCommand(over.back)
        await settle()
        expect([rig.host.layerName('room'), rig.guest.layerName('room')]).toStrictEqual(['Grass', 'Grass'])
        expectSame(rig)
        await rig.close()
      }
    })

    // A page may write what was there already.
    const touch = (side: Side, id: string) => expect(side.change('room', id, (one) => ({ ...one }))).toBe(true)

    await it('leaves a deleted thing deleted when the friend wrote the same on it in that moment', async () => {
      for (const who of ['host', 'guest'] as const) {
        for (const isOpen of [true, false]) {
          const { rig, me, friend } = await together(who)
          const id = me.engine?.placeObjectAt('counter', 'ground', 1, 1) ?? ''
          await settle()
          if (!isOpen) friend.closeMap()
          const release = [rig.hold('host'), rig.hold('guest')]
          touch(friend, id)
          expect(me.engine?.removeObject(id)).toBe(true)
          for (const go of release) go()
          await settle()
          expect([thing(me, id), thing(friend, id)]).toStrictEqual([undefined, undefined])
          expectSame(rig)
          await rig.close()
        }
      }
    })

    await it('and also when it was moved by a cut of the map before', async () => {
      const { rig } = await together('host')
      const { host, guest } = rig
      const { columns, rows } = host.map('room')
      const toGuest = rig.hold('host')
      const id = guest.engine?.placeObjectAt('counter', 'ground', 0, 1) ?? ''
      expect(host.resize('room', { columns: columns - 1, rows, origin: { x: 1, y: 0 } })).not.toBeNull()
      await settle()
      expect(thing(host, id)?.tileX).toBe(1)
      const toHost = rig.hold('guest')
      touch(guest, id)
      expect(host.engine?.removeObject(id)).toBe(true)
      toGuest()
      await settle()
      toHost()
      await settle()
      expect([thing(host, id), thing(guest, id)]).toStrictEqual([undefined, undefined])
      expectSame(rig)
      await rig.close()
    })

    await it('keeps a thing when an edit is undone that changed nothing on it', async () => {
      const { rig, me } = await together('host')
      const id = me.engine?.placeObjectAt('counter', 'ground', 1, 1) ?? ''
      touch(me, id)
      me.engine?.undo()
      await settle()
      expect([rig.host, rig.guest].map((side) => thing(side, id)?.tileX)).toStrictEqual([1, 1])
      await rig.close()
    })

    const named = (side: Side, name: string) =>
      void side.change('room', 'post', (one) => ({ ...one, overrides: { ...one.overrides, name } }))
    /** What I do, what the friend removes, and what I hear: the changes, first to last. */
    const cases: [string, (me: Side) => void, (friend: Side) => void, unknown[] | null][] = [
      ['a thing', (me) => named(me, 'Gate'), (friend) => void friend.engine?.removeObject('post'), ['Gate']],
      ['a thing on a layer', (me) => named(me, 'Gate'), (friend) => void friend.engine?.removeLayer('air'), ['Gate']],
      ['a drawn layer', (me) => draw(me, 1, 2, 'air'), (friend) => void friend.engine?.removeLayer('air'), []],
      [
        'the name of a layer',
        (me) => void me.engine?.renameLayer('air', 'Sky'),
        (friend) => void friend.engine?.removeLayer('air'),
        ['Sky'],
      ],
      ['another layer', (me) => draw(me, 1, 2, 'ground'), (friend) => void friend.engine?.removeLayer('air'), null],
    ]
    for (const [what, change, remove, changes] of cases) {
      await it(`tells who changed something that the friend removed in the same moment: ${what}`, async () => {
        for (const who of ['host', 'guest'] as const) {
          for (const slow of [null, 'host', 'guest'] as const) {
            const { rig, me, friend } = await together(who)
            me.engine?.addLayer({ id: 'air', name: 'Air', visible: true })
            me.engine?.executeCommand(
              new PlaceObjectCommand({ placement: { id: 'post', layerId: 'air', tileX: 1, tileY: 0, inline: STONE } }),
            )
            await settle()
            const [lost, wrong]: LostEdit[][] = [[], []]
            if (!me.session || !friend.session) throw new Error('no session')
            me.session.onMapEditLost = (one) => lost.push(one)
            friend.session.onMapEditLost = (one) => wrong.push(one)
            const letGo = slow && rig.hold(slow)
            change(me)
            remove(friend)
            await settle()
            letGo?.()
            await settle()
            const heard = lost.flatMap((one) =>
              one.changes.map(({ after }) => {
                const { name, overrides } = after as { name?: string; overrides?: { name?: string } }
                return overrides?.name ?? name
              }),
            )
            const where = `${what}, ${who}, slow: ${slow}`
            expect([where, lost.length, heard]).toStrictEqual([where, changes ? 1 : 0, changes ?? []])
            expect(wrong).toStrictEqual([])
            expectSame(rig)
            await rig.close()
          }
        }
      })
    }
  })

  await describe('two people edit one map at random', async () => {
    for (const start of [1091, 1119, 31, 32, 33, 34]) {
      const title = `ends with the same map whatever both do at once: ${start}`
      // The engine needs a document, and the guest's copy of the game a folder.
      if (!DOM_AVAILABLE) {
        await it.skip(`needs GJS: ${title}`)
        continue
      }
      await it(title, async () => {
        const wrong: string[] = []
        let seed = start
        const pick = (below: number) => {
          seed = (seed * 48271) % 2147483647
          return seed % below
        }
        let made = 0
        const act = (side: Side) => {
          const { engine } = side
          const list = layers(side)
          const fresh = { id: `l${made++}`, name: 'Layer' }
          if (list.length === 0) return void engine?.addLayer({ ...fresh, visible: true })
          const id = list[pick(list.length)]
          const things = side.map('room').objectPlacements ?? []
          const one = things[pick(things.length || 1)]?.id ?? ''
          const edits = [
            () => engine?.addLayer({ ...fresh, visible: true }),
            () => engine?.duplicateLayer(id, fresh),
            () => engine?.reorderLayer(id, pick(list.length)),
            () => engine?.setLayerPlane(id, (['ground', 'hero', 'overlay'] as const)[pick(3)], pick(list.length)),
            () => draw(side, pick(3), 1 + pick(3), id),
            () => draw(side, pick(3), 1 + pick(3), id),
            () => engine?.placeInlineObjectAt(STONE, id, pick(3), 0),
            () => layPiece(side, pick(3), 1 + pick(3), id, `p${made++}`),
            () => engine?.movePlacement(one, pick(3), 0),
            () => engine?.removeObject(one),
            () => (list.length > 3 ? engine?.removeLayer(id) : null),
            () => engine?.undo(),
            () => engine?.undo(),
            () => engine?.undo(),
            () => engine?.redo(),
          ]
          edits[pick(edits.length)]()
        }
        const { rig } = await together('host')
        // Beside an older app, which takes back whatever an undo says.
        if (start > 32 && start < 100) for (const side of [rig.host, rig.guest]) side.engine?.setFriendKeepsWork(false)
        for (let round = 0; round < 40; round++) {
          const slow = pick(3) === 0 ? rig.hold(pick(2) ? 'host' : 'guest') : null
          for (let i = 0; i < 6; i++) {
            act(pick(2) ? rig.host : rig.guest)
            if (pick(4) === 0) await wait()
          }
          slow?.()
          await wait(3)
          if (rig.host.digest('room') !== rig.guest.digest('room')) {
            wrong.push(`${start}, round ${round}`)
            break
          }
        }
        await rig.close()
        expect(wrong).toStrictEqual([])
      })
    }
  })
}
