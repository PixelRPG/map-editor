import { describe, expect, it } from '@gjsify/unit'
import {
  editNameOf,
  MapFormat,
  PaintCellsCommand,
  RemoveObjectCommand,
  RenameLayerCommand,
  tileHistoryOf,
} from '@pixelrpg/engine'
import { DOM_AVAILABLE } from '@pixelrpg/engine/played-project'

import { type Rig, type Side, twoGames, wait } from './two-games.test-data.ts'

const settle = () => wait(20)

/** Both on one map, with nothing on it. */
async function together(options?: { steps: number }): Promise<Rig> {
  const rig = await twoGames(options)
  await rig.host.openMap('room')
  await rig.join()
  await rig.guest.openMap('room')
  return rig
}

const TILES = { 0: 1, 1: 1, 2: 1, 3: 1 }

/** The same, and the map came with {@link TILES} that nobody painted here. */
async function onTiles(): Promise<Rig> {
  const rig = await twoGames()
  const cells = Object.entries(TILES).map(([x, spriteId]) => ({ x: Number(x), y: 0, spriteSetId: 'terrain', spriteId }))
  rig.host.map('room').layers[0].sprites = cells
  await rig.host.openMap('room')
  await rig.join()
  await rig.guest.openMap('room')
  return rig
}

/** What a stroke does: it knows what lay there before. */
function draw(side: Side, columns: readonly number[], sprite: number, layerId = 'ground'): PaintCellsCommand {
  const row = side.row('room', layerId)
  const cell = (id: number | undefined) => (id ? [{ spriteSetId: 'terrain', spriteId: id }] : [])
  const cells = columns.map((tileX) => ({
    tileX,
    tileY: 0,
    sprites: cell(sprite),
    previousSprites: cell(row[tileX]),
  }))
  const stroke = new PaintCellsCommand({ layerId, cells })
  side.engine?.executeCommand(stroke)
  return stroke
}

const both = ({ host, guest }: Rig) => [host.row('room'), guest.row('room')]

function rename(side: Side, name: string): void {
  const previousName = side.layerName('room')
  side.engine?.executeCommand(new RenameLayerCommand({ layerId: 'ground', name, previousName }))
}

const names = ({ host, guest }: Rig) => [host.layerName('room'), guest.layerName('room')]

async function anyOrder(rig: Rig): Promise<void> {
  let seed = 7
  const pick = (below: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return Math.floor((seed / 2147483648) * below)
  }
  const act = (side: Side) => {
    const what = pick(6)
    if (what < 2) side.engine?.undo()
    else if (what === 2) side.engine?.redo()
    else if (what === 3) rename(side, ['A', 'B', 'C'][pick(3)])
    else draw(side, [[0], [1], [0, 1]][pick(3)], pick(4))
  }
  const differing: number[] = []
  for (let round = 0; round < 120; round++) {
    for (let i = 0; i < 6; i++) {
      act(pick(2) ? rig.host : rig.guest)
      if (pick(4) === 0) await wait()
    }
    await wait(2)
    const [host, guest] = both(rig)
    const [hostName, guestName] = names(rig)
    if (hostName !== guestName || JSON.stringify(host) !== JSON.stringify(guest)) differing.push(round)
  }
  expect(differing).toStrictEqual([])
  await rig.close()
}

export default async () => {
  await describe('undo while two people draw on one map', async () => {
    if (!DOM_AVAILABLE) return

    await it('leaves what the friend drew on the stroke since', async () => {
      const rig = await together()
      draw(rig.host, [0, 1, 2, 3], 1)
      await settle()
      draw(rig.guest, [1, 2], 2)
      await settle()
      rig.host.engine?.undo()
      await settle()
      expect(both(rig)).toStrictEqual(Array(2).fill({ 1: 2, 2: 2 }))
      await rig.close()
    })

    await it('and so does redo', async () => {
      const rig = await together()
      draw(rig.host, [0, 1, 2], 1)
      rig.host.engine?.undo()
      await settle()
      draw(rig.guest, [1], 2)
      await settle()
      rig.host.engine?.redo()
      await settle()
      expect(both(rig)).toStrictEqual(Array(2).fill({ 0: 1, 1: 2, 2: 1 }))
      await rig.close()
    })

    await it('ends equal when it crosses a stroke of the friend, whoever undoes', async () => {
      for (const who of ['host', 'guest'] as const) {
        const rig = await together()
        const [me, friend] = [rig[who], rig[who === 'host' ? 'guest' : 'host']]
        draw(me, [0, 1, 2], 1)
        await settle()
        me.engine?.undo()
        draw(friend, [1], 2)
        await settle()
        expect(both(rig)).toStrictEqual(Array(2).fill({ 1: 2 }))
        me.engine?.redo()
        draw(friend, [2], 3)
        await settle()
        expect(both(rig)).toStrictEqual(Array(2).fill({ 0: 1, 1: 2, 2: 3 }))
        await rig.close()
      }
    })

    await it('ends equal when both undo in the same moment', async () => {
      const rig = await together()
      draw(rig.host, [0], 1)
      await settle()
      draw(rig.guest, [0], 2)
      await settle()
      rig.host.engine?.undo()
      rig.guest.engine?.undo()
      await settle()
      const [host, guest] = both(rig)
      expect(guest).toStrictEqual(host)
      await rig.close()
    })

    await it('leaves the name the friend gave the layer since', async () => {
      const rig = await together()
      rename(rig.host, 'Meadow')
      await settle()
      rename(rig.guest, 'Forest')
      await settle()
      rig.host.engine?.undo()
      await settle()
      expect(names(rig)).toStrictEqual(['Forest', 'Forest'])
      await rig.close()
    })

    await it('gives a layer one name when both undo theirs in the same moment', async () => {
      const rig = await together()
      rename(rig.host, 'Meadow')
      await settle()
      rename(rig.guest, 'Forest')
      await settle()
      rig.host.engine?.undo()
      rig.guest.engine?.undo()
      await settle()
      const [host, guest] = names(rig)
      expect(guest).toBe(host)
      await rig.close()
    })

    await it('knows after a visit elsewhere what it may still take back', async () => {
      const rig = await together()
      draw(rig.guest, [0, 1], 1)
      await settle()
      rig.guest.closeMap()
      draw(rig.host, [1], 2)
      await settle()
      await rig.guest.openMap('room')
      expect(rig.guest.engine?.undo()).toBe(true)
      await settle()
      expect(both(rig)).toStrictEqual(Array(2).fill({ 1: 2 }))
      await rig.close()
    })

    await it('leaves nothing once both took everything back, whoever goes first', async () => {
      for (const first of ['host', 'guest'] as const) {
        const rig = await together()
        const [me, friend] = [rig[first], rig[first === 'host' ? 'guest' : 'host']]
        draw(rig.host, [0, 1, 2, 3], 1)
        await settle()
        draw(rig.guest, [1, 2], 2)
        await settle()
        draw(rig.host, [2], 3)
        await settle()
        for (const side of [me, friend]) while (side.engine?.undo()) await wait()
        await settle()
        expect(both(rig)).toStrictEqual([{}, {}])
        for (const side of [friend, me]) while (side.engine?.redo()) await wait()
        await settle()
        expect(both(rig)).toStrictEqual(Array(2).fill({ 0: 1, 1: 2, 2: 3, 3: 1 }))
        await rig.close()
      }
    })

    await it('comes back to the first tiles after any strokes, undos and redos, once both undid all', async () => {
      const wrong: string[] = []
      for (const start of [11, 12, 13, 14]) {
        let seed = start
        const pick = (below: number) => {
          seed = (seed * 48271) % 2147483647
          return seed % below
        }
        const anyStroke = (side: Side) => {
          const from = pick(5)
          draw(side, [0, 1, 2, 3, 4].slice(from, from + 1 + pick(3)), pick(4))
        }
        const rig = await twoGames()
        await rig.host.openMap('room')
        // The friend gets these tiles without knowing who painted what.
        for (let i = 0; i < 4; i++) anyStroke(rig.host)
        await rig.join()
        await rig.guest.openMap('room')
        const act = async (side: Side) => {
          const what = pick(24)
          if (what < 7) side.engine?.undo()
          else if (what < 11) side.engine?.redo()
          else if (what === 11 && side.map('room').layers.length > 0) side.engine?.removeLayer('ground')
          else if (what === 12) {
            await side.openMap('cave')
            await side.openMap('room')
          } else if (side.map('room').layers.length > 0) anyStroke(side)
        }
        const same = (when: string) => {
          if (rig.host.digest('room') !== rig.guest.digest('room')) wrong.push(`${start} ${when}: not equal`)
        }
        for (let round = 0; round < 12; round++) {
          for (let i = 0; i < 10; i++) {
            await act(pick(2) ? rig.host : rig.guest)
            if (pick(3) === 0) await wait()
          }
          await wait(2)
          same(`round ${round}`)
          for (let left = true; left; ) {
            const undone = pick(2)
              ? [rig.host.engine?.undo(), rig.guest.engine?.undo()]
              : [rig.guest.engine?.undo(), rig.host.engine?.undo()]
            left = undone.some(Boolean)
            if (pick(2)) await wait()
          }
          await wait(2)
          same(`undone ${round}`)
          const row = JSON.stringify(rig.host.row('room'))
          if (row !== '{}') wrong.push(`${start} undone ${round}: ${row}`)
          for (let i = pick(6); i > 0; i--) {
            rig.host.engine?.redo()
            rig.guest.engine?.redo()
          }
        }
        expect([rig.host.differs, rig.guest.differs]).toStrictEqual([0, 0])
        await rig.close()
      }
      expect(wrong).toStrictEqual([])
    })

    await it('gives a layer back without the stroke that was undone while it was gone', async () => {
      const rig = await together()
      draw(rig.host, [0, 1], 1)
      await settle()
      rig.guest.engine?.removeLayer('ground')
      await settle()
      rig.host.engine?.undo()
      await settle()
      rig.guest.engine?.undo()
      await settle()
      expect(both(rig)).toStrictEqual([{}, {}])
      await rig.close()
    })

    await it('gives back the tiles of the map also where somebody painted on a layer that was gone', async () => {
      const rig = await onTiles()
      // The last layer of a map stays.
      rig.host.engine?.addLayer({ id: 'air', name: 'Air', visible: true })
      await settle()
      for (const [column, side] of [rig.host, rig.guest].entries()) {
        expect(side.engine?.removeLayer('ground')).toBe(true)
        draw(side, [column], 2)
        side.engine?.undo()
        side.engine?.undo()
        await settle()
        expect(both(rig)).toStrictEqual([TILES, TILES])
      }
      await rig.close()
    })

    await it('gives back the tiles of the map also where somebody painted beyond its edge', async () => {
      const rig = await onTiles()
      for (const [column, side] of [
        [0, rig.host],
        [3, rig.guest],
      ] as const) {
        const { columns, rows } = side.map('room')
        const cut = side.resize('room', { columns: 2, rows, origin: { x: 1, y: 0 } })
        draw(side, [column], 2)
        side.engine?.undo()
        await settle()
        expect(both(rig)).toStrictEqual([
          { 1: 1, 2: 1 },
          { 1: 1, 2: 1 },
        ])
        if (cut) side.undoResize('room', cut)
        await settle()
        expect(both(rig)).toStrictEqual([TILES, TILES])
        expect(side.map('room').columns).toBe(columns)
      }
      await rig.close()
    })

    await it('gives back the tile of the map when a cut and a stroke beyond the edge are undone in the same moment', async () => {
      const rig = await onTiles()
      for (const [cutter, painter] of [
        [rig.host, rig.guest],
        [rig.guest, rig.host],
      ]) {
        const { rows } = cutter.map('room')
        const cut = cutter.resize('room', { columns: 3, rows, origin: { x: 0, y: 0 } })
        await settle()
        draw(painter, [3], 2)
        await settle()
        const letGo = [rig.hold('host'), rig.hold('guest')]
        painter.engine?.undo()
        if (cut) cutter.undoResize('room', cut)
        await settle()
        for (const release of letGo) release()
        await settle()
        expect(both(rig)).toStrictEqual([TILES, TILES])
      }
      await rig.close()
    })

    await it('brings no thing back with the undo of a cut that an undo of the friend had taken away', async () => {
      // Which side makes the thing, and whether the one who cuts undoes the cut before hearing of it.
      for (const [isHost, isSoon] of [
        [true, false],
        [true, true],
        [false, false],
        [false, true],
      ]) {
        const rig = await together()
        const [maker, cutter] = isHost ? [rig.host, rig.guest] : [rig.guest, rig.host]
        const things = () => [rig.host, rig.guest].map((side) => side.map('room').objectPlacements?.map(({ id }) => id))
        const before = things()
        maker.engine?.placeObjectAt('counter', 'ground', 0, 3)
        await settle()
        const letGo = rig.hold(isHost ? 'host' : 'guest')
        maker.engine?.undo()
        const { columns, rows } = cutter.map('room')
        const cut = cutter.resize('room', { columns: columns - 1, rows, origin: { x: 1, y: 0 } })
        await settle()
        if (!isSoon) {
          letGo()
          await settle()
        }
        if (cut) cutter.undoResize('room', cut)
        letGo()
        await settle()
        expect(things()).toStrictEqual(before)
        await rig.close()
      }
    })

    await it('brings no thing back with the undo of a cut that the friend had deleted', async () => {
      for (const [isHost, isSoon] of [
        [true, false],
        [true, true],
        [false, false],
        [false, true],
      ]) {
        const rig = await together()
        const [maker, cutter] = isHost ? [rig.host, rig.guest] : [rig.guest, rig.host]
        const isThere = () =>
          [rig.host, rig.guest].map((side) => side.map('room').objectPlacements?.some(({ id }) => id === thing?.id))
        const before = maker.map('room').objectPlacements?.map(({ id }) => id)
        maker.engine?.placeObjectAt('counter', 'ground', 0, 3)
        await settle()
        const thing = maker.map('room').objectPlacements?.find(({ id }) => !before?.includes(id))
        expect(isThere()).toStrictEqual([true, true])
        const letGo = rig.hold(isHost ? 'host' : 'guest')
        if (thing) maker.engine?.executeCommand(new RemoveObjectCommand({ placement: thing }))
        const { columns, rows } = cutter.map('room')
        const cut = cutter.resize('room', { columns: columns - 1, rows, origin: { x: 1, y: 0 } })
        await settle()
        if (!isSoon) {
          letGo()
          await settle()
        }
        if (cut) cutter.undoResize('room', cut)
        letGo()
        await settle()
        expect(isThere()).toStrictEqual([false, false])
        // Whoever deleted it can still have it back.
        maker.engine?.undo()
        await settle()
        expect(isThere()).toStrictEqual([true, true])
        await rig.close()
      }
    })

    await it('leaves a new layer the friend painted on, and takes it once the friend took that back', async () => {
      const rig = await together()
      const layers = () =>
        [rig.host, rig.guest].map((side) => {
          side.collect()
          return side.map('room').layers.map(({ sprites }) => sprites?.length ?? 0)
        })
      rig.host.engine?.addLayer({ id: 'air', name: 'Air', visible: true })
      await settle()
      draw(rig.guest, [0, 1], 1, 'air')
      await wait()
      draw(rig.guest, [2], 1, 'air')
      await settle()
      rig.host.engine?.undo()
      await settle()
      expect(layers()).toStrictEqual(Array(2).fill([0, 3]))
      rig.host.engine?.redo()
      rig.guest.engine?.undo()
      rig.guest.engine?.undo()
      await settle()
      expect(layers()).toStrictEqual(Array(2).fill([0, 0]))
      rig.host.engine?.undo()
      await settle()
      expect(layers()).toStrictEqual([[0], [0]])
      rig.guest.engine?.redo()
      await settle()
      expect(layers()).toStrictEqual(Array(2).fill([0, 2]))
      await rig.close()
    })

    await it('forgets on both sides what nobody can take back any more', async () => {
      const rig = await together({ steps: 2 })
      const strokes: string[] = []
      for (let i = 0; i < 5; i++) {
        strokes.push(editNameOf(draw(rig.host, [i], 1)))
        await settle()
      }
      for (const side of [rig.host, rig.guest]) {
        const history = tileHistoryOf(side.map('room'))
        expect(strokes.map((edit) => history.knows(edit))).toStrictEqual([false, false, false, true, true])
      }
      await rig.close()
    })

    await it('ends equal in any order of strokes, undos and redos', async () => {
      // With so few steps, most strokes soon stay for good.
      for (const steps of [3, 200]) await anyOrder(await together({ steps }))
    })

    await it('puts two new layers in one order when both add one in the same moment', async () => {
      const rig = await together()
      rig.host.engine?.addLayer({ id: 'theirs', name: 'Layer 2', visible: true })
      rig.guest.engine?.addLayer({ id: 'mine', name: 'Layer 2', visible: true })
      await settle()
      const order = (side: Side) => side.map('room').layers.map(({ id }) => id)
      expect([order(rig.host), order(rig.guest)]).toStrictEqual(Array(2).fill(['ground', 'theirs', 'mine']))
      await rig.close()
    })

    await it('leaves a map that opens again when both delete one of the last two layers in one moment', async () => {
      const rig = await together()
      rig.host.engine?.addLayer({ id: 'air', name: 'Air', visible: true })
      await settle()
      expect(rig.host.engine?.removeLayer('air')).toBe(true)
      expect(rig.guest.engine?.removeLayer('ground')).toBe(true)
      await settle()
      const saved = () => [rig.host, rig.guest].map((side) => MapFormat.deserialize(JSON.stringify(side.map('room'))))
      expect(saved().map(({ layers }) => layers)).toStrictEqual([[], []])
      rig.guest.engine?.addLayer({ id: 'new', name: 'Layer 1', visible: true })
      await settle()
      expect(saved().map(({ layers }) => layers.map(({ id }) => id))).toStrictEqual([['new'], ['new']])
      await rig.close()
    })

    // The layer is gone here when its coming is undone, so the undo cannot say what was on it.
    await it('leaves no thing without a layer when an undone layer had come back at the friend', async () => {
      const rig = await together()
      rig.guest.engine?.addLayer({ id: 'air', name: 'Air', visible: true })
      await settle()
      expect(rig.host.engine?.removeLayer('air')).toBe(true)
      await settle()
      const release = rig.hold('host')
      rig.host.engine?.undo()
      expect(rig.host.engine?.placeObjectAt('counter', 'air', 1, 1)).toBeTruthy()
      rig.guest.engine?.undo()
      await settle()
      release()
      await settle()
      const saved = [rig.host, rig.guest].map((side) => {
        side.collect()
        const { layers, objectPlacements } = side.map('room')
        return [layers.map(({ id }) => id), objectPlacements?.filter(({ layerId }) => layerId === 'air')]
      })
      expect(saved).toStrictEqual(Array(2).fill([['ground'], []]))
      await rig.close()
    })

    await it('ends with the same layers whatever both do to them at once', async () => {
      const wrong: string[] = []
      for (const start of [21, 22, 23, 24]) {
        let seed = start
        const pick = (below: number) => {
          seed = (seed * 48271) % 2147483647
          return seed % below
        }
        let made = 0
        const act = (side: Side) => {
          const { engine } = side
          const { layers } = side.map('room')
          const fresh = { id: `l${made++}`, name: 'Layer' }
          if (layers.length === 0) return void engine?.addLayer({ ...fresh, visible: true })
          const { id } = layers[pick(layers.length)]
          const edits = [
            () => engine?.addLayer({ ...fresh, visible: true }),
            () => engine?.duplicateLayer(id, fresh),
            () => engine?.removeLayer(id),
            () => engine?.reorderLayer(id, pick(layers.length)),
            () => engine?.setLayerPlane(id, (['ground', 'hero', 'overlay'] as const)[pick(3)], pick(layers.length)),
            () => engine?.renameLayer(id, `Name ${pick(4)}`),
            () => draw(side, [pick(4)], 1 + pick(3), id),
            () => engine?.undo(),
            () => engine?.redo(),
          ]
          edits[pick(edits.length)]()
        }
        const rig = await together()
        for (let round = 0; round < 40; round++) {
          for (let i = 0; i < 5; i++) {
            act(pick(2) ? rig.host : rig.guest)
            if (pick(4) === 0) await wait()
          }
          await wait(2)
          if (rig.host.digest('room') !== rig.guest.digest('room')) wrong.push(`${start}, round ${round}`)
        }
        await rig.close()
      }
      expect(wrong).toStrictEqual([])
    })
  })
}
