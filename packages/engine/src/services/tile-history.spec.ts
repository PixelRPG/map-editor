import { describe, expect, it } from '@gjsify/unit'
import type { MapData } from '../types/data/index.ts'
import type { TileSprite } from './map-editor-shadow.service.ts'
import { packHistory, unpackHistory } from './tile-history-copy.ts'
import { editNameOf } from './edit-names.ts'
import { TileHistory, tileHistoryOf } from './tile-history.ts'

const at = { layerId: 'ground', tileX: 1, tileY: 1 }
const tile = (spriteId: number): TileSprite[] => [{ spriteSetId: 'terrain', spriteId }]
const floor = (spriteId: number) => ({ fill: { layerId: 'ground', sprite: tile(spriteId)[0] } })
const paint = (history: TileHistory, edit: string, spriteId: number, below?: Set<string>) =>
  history.record(edit, [{ ...at, sprites: tile(spriteId), ground: tile(0) }], below)
const shown = (history: TileHistory) => history.shown(at)?.[0]?.spriteId

/** How many edits the cell remembers. */
function depth(history: TileHistory): number {
  const { layers } = history as unknown as { layers: Map<string, Map<string, { marks: unknown[] }>> }
  return layers.get('ground')?.get('1,1')?.marks.length ?? 0
}

export default async () => {
  await describe('TileHistory', async () => {
    await it('shows the topmost edit that is not undone, whatever is undone below it', async () => {
      const history = new TileHistory()
      paint(history, 'mia-1', 1)
      paint(history, 'tom-1', 2)
      paint(history, 'mia-2', 3)
      const seen = [shown(history)]
      for (const [edit, isOn] of [
        ['mia-2', false],
        ['mia-1', false],
        ['tom-1', false],
        ['mia-1', true],
        ['tom-1', true],
        ['mia-2', true],
      ] as const) {
        history.switch(edit, [at], isOn)
        seen.push(shown(history))
      }
      expect(seen).toStrictEqual([3, 2, 2, 0, 1, 2, 3])
    })

    await it('puts a crossing edit below the ones the host gets later, and an edit twice only once', async () => {
      const history = new TileHistory()
      paint(history, 'guest', 2)
      paint(history, 'host', 1, new Set(['guest']))
      paint(history, 'host', 1)
      expect([shown(history), depth(history)]).toStrictEqual([2, 2])
      history.switch('guest', [at], false)
      expect(shown(history)).toBe(1)
    })

    await it('forgets what nobody can bring back any more, and shows the same', async () => {
      const history = new TileHistory()
      for (let n = 1; n <= 5; n++) paint(history, `e${n}`, n)
      history.switch('e4', [at], false)
      history.settle(['e4', 'e1', 'e2'])
      expect([shown(history), depth(history)]).toStrictEqual([5, 3])
      history.switch('e5', [at], false)
      history.switch('e3', [at], false)
      expect(shown(history)).toBe(2)
      history.settle(['e5', 'e3'])
      expect([shown(history), depth(history)]).toStrictEqual([2, 1])
    })

    await it('forgets nothing of an edit whose place the host still has to say', async () => {
      const history = new TileHistory()
      paint(history, 'old', 1)
      paint(history, 'size', 2)
      history.awaitOrder(new Set(['size']))
      history.switch('size', [at], false)
      history.settle(['size', 'old'])
      expect([shown(history), depth(history)]).toStrictEqual([1, 2])
      history.switch('size', [at], true)
      expect(shown(history)).toBe(2)
      history.awaitOrder(new Set())
      expect([shown(history), depth(history)]).toStrictEqual([2, 1])
    })

    await it('lets new ground lie as it did, and on top again where it came since', async () => {
      const history = new TileHistory()
      paint(history, 'old', 1)
      const before = history.groundState('size')
      history.cover('size', [{ x: 1, y: 1 }], floor(2))
      const after = history.groundState('size')
      history.putBack('size', before)
      expect([shown(history), depth(history)]).toStrictEqual([1, 1])
      history.cover('size', [{ x: 1, y: 1 }], floor(2))
      history.uncover('size', [{ x: 1, y: 1 }])
      expect(shown(history)).toBe(1)
      history.putBack('size', after)
      expect(shown(history)).toBe(2)
    })

    await it('keeps new ground below a cell that was painted after the moment it goes back to', async () => {
      const place = [{ x: 1, y: 1 }]
      const lies = (isOn: boolean) => {
        const history = new TileHistory()
        history.cover('size', place, floor(2))
        if (!isOn) history.uncover('size', place)
        const before = history.groundState('size')
        paint(history, 'tom', 1)
        history.putBack('size', before)
        history.switch('tom', [at], false)
        return shown(history)
      }
      expect([lies(true), lies(false)]).toStrictEqual([2, 0])
    })

    await it('has new ground in one place, whenever a side heard of the cell', async () => {
      const [early, late] = [new TileHistory(), new TileHistory()]
      const place = [{ x: 1, y: 1 }]
      // One side had the stroke already when the ground came, which lies below it.
      paint(early, 'tom', 1)
      early.cover('size', place, floor(2), { below: new Set(['tom']) })
      late.cover('size', place, floor(2))
      paint(late, 'tom', 1)
      for (const history of [early, late]) {
        history.uncover('size', place)
        history.cover('size', place, floor(2))
        expect(shown(history)).toBe(1)
        history.switch('tom', [at], false)
        expect(shown(history)).toBe(2)
      }
    })

    await it('has a size that is done again on top of whatever new ground came between, whenever a side heard of the cell', async () => {
      const [early, late] = [new TileHistory(), new TileHistory()]
      const [elsewhere, place] = [[{ x: 0, y: 0 }], [{ x: 1, y: 1 }]]
      for (const history of [early, late]) {
        history.cover('size', elsewhere, floor(1))
        history.cover('other', place, floor(2))
        history.uncover('size', elsewhere)
      }
      // The map has another edge by now, so the size brings a cell it did not bring the first time.
      paint(early, 'tom', 3)
      early.cover('size', [...elsewhere, ...place], floor(1), { below: new Set(['tom']) })
      late.cover('size', [...elsewhere, ...place], floor(1))
      paint(late, 'tom', 3)
      expect([early, late].map(shown)).toStrictEqual([3, 3])
      for (const history of [early, late]) history.switch('tom', [at], false)
      expect([early, late].map(shown)).toStrictEqual([1, 1])
      // Undone and done once more it keeps its place, and a copy knows as much.
      for (const history of [early, late]) {
        history.uncover('size', place)
        expect(shown(history)).toBe(2)
        history.cover('size', place, floor(1))
        expect(shown(history)).toBe(1)
      }
      const copy = new TileHistory()
      const packed = packHistory(late)
      if (packed) copy.takeOver(unpackHistory(packed))
      expect(shown(copy)).toBe(1)
      copy.uncover('size', place)
      expect(shown(copy)).toBe(2)
    })

    await it('has the undo of a size leave no mark where that never laid any ground', async () => {
      const [early, late] = [new TileHistory(), new TileHistory()]
      const [elsewhere, place] = [[{ x: 0, y: 0 }], [{ x: 1, y: 1 }]]
      for (const history of [early, late]) history.cover('size', elsewhere, floor(1))
      paint(early, 'eva', 3)
      // The cell was on the map before the size as well, and goes with the undo all the same.
      for (const history of [early, late]) history.uncover('size', [...elsewhere, ...place])
      paint(late, 'eva', 3)
      for (const history of [early, late]) history.cover('size', place, floor(1))
      expect([early, late].map(shown)).toStrictEqual([1, 1])
    })

    await it('takes ground that came with a second time off again, and leaves that of the first', async () => {
      const history = new TileHistory()
      const [elsewhere, place] = [[{ x: 0, y: 0 }], [{ x: 1, y: 1 }]]
      history.cover('size', elsewhere, floor(1))
      const before = history.groundState('size')
      history.cover('size', place, floor(1))
      const after = history.groundState('size')
      history.putBack('size', before)
      expect(history.state.covers.map(({ cells }) => [...cells.keys()].length)).toStrictEqual([1])
      history.cover('size', place, floor(1))
      history.putBack('size', after)
      paint(history, 'tom', 3)
      history.switch('tom', [at], false)
      expect(shown(history)).toBe(1)
    })

    await it('has ground that stays for good above older ground, also on a cell that is painted later', async () => {
      const [early, late] = [new TileHistory(), new TileHistory()]
      const place = [{ x: 1, y: 1 }]
      const both = [early, late]
      for (const history of both) history.cover('first', place, floor(1))
      paint(early, 'tom', 3)
      for (const history of both) {
        history.cover('second', place, floor(2), { below: new Set(['tom']) })
        history.settle(['second'])
      }
      paint(late, 'tom', 3)
      for (const history of both) history.switch('tom', [at], false)
      expect(both.map(shown)).toStrictEqual([2, 2])
      for (const history of both) history.settle(['first', 'tom'])
      expect([both.map(shown), both.map(depth)]).toStrictEqual([
        [2, 2],
        [1, 1],
      ])
    })

    await it('forgets whose edits they were when a friend is gone', async () => {
      const history = new TileHistory()
      paint(history, 'tom-1', 1)
      paint(history, 'eva-1', 2)
      history.settle(new Set(['tom-1']))
      expect(['tom-1', 'eva-1'].map((edit) => history.knows(edit))).toStrictEqual([false, true])
      history.switch('eva-1', [at], false)
      expect(history.shown(at)).toStrictEqual(tile(1))
    })

    await it('keeps the place of an edit that can still be done again, also below one that stays for good', async () => {
      const [here, there] = [new TileHistory(), new TileHistory()]
      for (const history of [here, there]) {
        paint(history, 'tom-1', 1)
        paint(history, 'ben-1', 2)
        history.switch('tom-1', [at], false)
      }
      here.settle(new Set(['ben-1']))
      for (const history of [here, there]) history.cover('tom-1', [{ x: at.tileX, y: at.tileY }], floor(1))
      expect([here, there].map(shown)).toStrictEqual([2, 2])
    })

    await it('belongs to the map, and an edit keeps its name', async () => {
      const map = {} as MapData
      expect(tileHistoryOf(map)).toBe(tileHistoryOf(map))
      const command = {}
      expect(editNameOf(command)).toBe(editNameOf(command))
      expect(editNameOf(command) === editNameOf({})).toBe(false)
    })
  })
}
