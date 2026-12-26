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
      for (const history of [here, there]) history.cover('tom-1', [{ ...at, sprites: tile(1), ground: tile(0) }])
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
