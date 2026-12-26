import { describe, expect, it } from '@gjsify/unit'
import type { MapData } from '../types/data/index.ts'
import type { TileSprite } from './map-editor-shadow.service.ts'
import { editNameOf, TileHistory, tileHistoryOf } from './tile-history.ts'

const at = { layerId: 'ground', tileX: 1, tileY: 1 }
const tile = (spriteId: number): TileSprite[] => [{ spriteSetId: 'terrain', spriteId }]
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
      // Below the last one, so it changes nothing.
      history.setGround(at, tile(9))
      expect(shown(history)).toBe(2)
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
      history.cover('size', [{ x: 1, y: 1 }], () => tile(2))
      const after = history.groundState('size')
      history.putBack('size', before)
      expect([shown(history), depth(history)]).toStrictEqual([1, 1])
      history.cover('size', [{ x: 1, y: 1 }], () => tile(2))
      history.uncover('size', [{ x: 1, y: 1 }], () => tile(2))
      expect(shown(history)).toBe(1)
      history.putBack('size', after)
      expect(shown(history)).toBe(2)
    })

    await it('has new ground in one place, whenever a side heard of the cell', async () => {
      const [early, late, copied] = [new TileHistory(), new TileHistory(), new TileHistory()]
      const place = [{ x: 1, y: 1 }]
      // One side had the stroke already when the ground came, which lies below it.
      paint(early, 'tom', 1)
      early.cover('size', place, () => tile(2), { below: new Set(['tom']) })
      late.cover('size', place, () => tile(2))
      paint(late, 'tom', 1)
      // The copy was made in between.
      paint(copied, 'tom', 1)
      for (const history of [early, late, copied]) {
        history.uncover('size', place, () => tile(2))
        history.cover('size', place, () => tile(2))
        expect(shown(history)).toBe(1)
        history.switch('tom', [at], false)
        expect(shown(history)).toBe(2)
      }
    })

    await it('has ground that stays for good above older ground, also on a cell that is painted later', async () => {
      const [early, late] = [new TileHistory(), new TileHistory()]
      const place = [{ x: 1, y: 1 }]
      const both = [early, late]
      for (const history of both) history.cover('first', place, () => tile(1))
      paint(early, 'tom', 3)
      for (const history of both) {
        history.cover('second', place, () => tile(2), { below: new Set(['tom']) })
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

    await it('puts ground that is older than the copy here in its place, whichever is done again first', async () => {
      const place = [{ x: 1, y: 1 }]
      for (const order of [
        [5, 7],
        [7, 5],
      ]) {
        const history = new TileHistory()
        paint(history, 'eva', 1)
        for (const old of order) history.cover(`old-${old}`, place, () => tile(old), { old })
        history.cover('new', place, () => tile(9))
        const seen = [shown(history)]
        for (const edit of ['new', 'eva', 'old-7']) {
          history.switch(edit, [at], false)
          seen.push(shown(history))
        }
        expect(seen).toStrictEqual([9, 1, 7, 5])
      }
    })

    await it('says what a copy shows that knows only the edits made since', async () => {
      const history = new TileHistory()
      paint(history, 'mia-1', 1)
      paint(history, 'mia-2', 2)
      history.share('first')
      paint(history, 'tom-1', 3)
      history.share('second')
      expect(['first', 'second'].map((copy) => history.isShared('mia-2', copy))).toStrictEqual([false, false])
      expect(['first', 'second'].map((copy) => history.isShared('tom-1', copy))).toStrictEqual([true, false])
      expect(history.shownInCopy(at, 'first')).toStrictEqual(tile(2))
      history.switch('mia-2', [at], false)
      expect(history.shownInCopy(at, 'first')).toStrictEqual(tile(1))
      expect([history.shownInCopy(at, 'second'), history.shown(at)]).toStrictEqual([tile(3), tile(3)])
    })

    await it('forgets whose edits they were when a friend is gone', async () => {
      const history = new TileHistory()
      paint(history, 'tom-1', 1)
      paint(history, 'eva-1', 2)
      history.leave('first', new Set(['tom-1']))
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
      here.leave('first', new Set(['ben-1']))
      for (const history of [here, there]) history.cover('tom-1', [{ x: at.tileX, y: at.tileY }], () => tile(1))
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
