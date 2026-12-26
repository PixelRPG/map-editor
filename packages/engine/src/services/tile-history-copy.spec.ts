import { describe, expect, it } from '@gjsify/unit'

import { historyCopyError, historyLength } from '../sync/received-history.ts'
import type { TileSprite } from './map-editor-shadow.service.ts'
import { packHistory, type TileHistoryCopy, unpackHistory } from './tile-history-copy.ts'
import { TileHistory } from './tile-history.ts'

const tile = (spriteId: number): TileSprite[] => [{ spriteSetId: 'terrain', spriteId }]
const floor = (spriteId: number) => ({ fill: { layerId: 'ground', sprite: tile(spriteId)[0] } })
const at = (tileX: number, tileY = 0) => ({ layerId: 'ground', tileX, tileY })
const row = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)

function paint(history: TileHistory, edit: string, columns: readonly number[], spriteId: number): void {
  history.record(
    edit,
    columns.map((x) => ({ ...at(x), sprites: tile(spriteId), ground: tile(0) })),
  )
}

/** Strokes, one of them undone, ground that came later and was undone in part, and a stroke that stays for good. */
function evening(): TileHistory {
  const history = new TileHistory()
  paint(history, 'for-good', row(0, 9), 1)
  paint(history, 'mia', row(0, 9), 2)
  paint(history, 'tom', row(3, 6), 3)
  history.settle(['for-good'])
  history.switch('tom', [at(3), at(4), at(5), at(6)], false)
  const places = row(8, 12).map((x) => ({ x, y: 0 }))
  history.cover('size', places, floor(4))
  history.uncover('size', places.slice(3), floor(4))
  // What lay under the new ground is not known here.
  paint(history, 'mia-2', [10], 6)
  history.record('mia-3', [{ ...at(1), layerId: 'roof', sprites: tile(7), ground: [] }])
  return history
}

const copyOf = (history: TileHistory) => JSON.parse(JSON.stringify(packHistory(history))) as TileHistoryCopy

function received(copy: TileHistoryCopy): TileHistory {
  const history = new TileHistory()
  history.takeOver(unpackHistory(copy))
  return history
}

const shown = (history: TileHistory) =>
  ['ground', 'roof'].map((layerId) =>
    row(0, 12).map((x) => history.shown({ ...at(x), layerId })?.[0]?.spriteId ?? null),
  )

export default async () => {
  await describe('the copy of a history', async () => {
    await it('knows the same as the history, whatever is undone, done or painted after it', async () => {
      const both = [evening(), received(copyOf(evening()))]
      const same = () => {
        expect(shown(both[1])).toStrictEqual(shown(both[0]))
        expect(copyOf(both[1])).toStrictEqual(copyOf(both[0]))
      }
      same()
      const steps: ((history: TileHistory) => void)[] = [
        (history) =>
          history.switch(
            'mia',
            row(0, 9).map((x) => at(x)),
            false,
          ),
        (history) => history.switch('tom', [at(3), at(4)], true),
        (history) => paint(history, 'eva', [2, 11], 5),
        (history) => history.uncover('size', [{ x: 8, y: 0 }], floor(4)),
        (history) => history.cover('size', [{ x: 11, y: 0 }], floor(4)),
        (history) => history.switch('mia-2', [at(10)], false),
        (history) => history.uncover('size', [{ x: 10, y: 0 }], floor(4)),
        (history) => history.setMissingGround(at(10), tile(8)),
        (history) => history.settle(['mia', 'size']),
        (history) => history.settle(['tom', 'eva']),
      ]
      for (const step of steps) {
        both.forEach(step)
        same()
      }
    })

    await it('is short, however many cells an edit has', async () => {
      const history = new TileHistory()
      for (let edit = 0; edit < 50; edit++) paint(history, `fill-${edit}`, row(0, 99), edit % 7)
      const { layers, stacks, open } = copyOf(history)
      expect([layers[0].runs.length, stacks.length, open]).toStrictEqual([1, 7, 50])
    })

    await it('names an edit only while somebody can undo it', async () => {
      const history = new TileHistory()
      for (let edit = 0; edit < 5; edit++) paint(history, `edit-${edit}`, [edit], edit)
      history.settle(['edit-0', 'edit-1', 'edit-2', 'edit-3'])
      expect([copyOf(history).edits, copyOf(history).open]).toStrictEqual([['edit-4', ''], 1])
      expect(packHistory(new TileHistory())).toBe(null)
    })

    await it('is refused when it is none', async () => {
      const good = copyOf(evening())
      const [layer] = good.layers
      const runs = (...all: unknown[]) => ({ ...good, layers: [{ ...layer, runs: all }] })
      expect(historyCopyError(good)).toBe(null)
      for (const bad of [
        null,
        'all',
        {},
        { ...good, stacks: [[{ spriteId: 1 }]] },
        { ...good, edits: [1] },
        { ...good, edits: ['a', 'a'] },
        { ...good, open: good.edits.length + 1 },
        { ...good, covers: [{ ...good.covers[0], edit: 99 }] },
        { ...good, covers: [{ ...good.covers[0], on: [[0, 5, 1]] }] },
        { ...good, covers: [{ ...good.covers[0], ground: { fill: { layerId: 3 } } }] },
        { ...good, layers: [layer, layer] },
        { ...good, layers: [null] },
        runs([0, 0]),
        runs([0, 0, 0, 99]),
        runs([0, 0, 0, 0, 99, 0, 1]),
        runs([0, 0, 0, 0, 0, 99, 1]),
        runs([0, 0, 0, 0, 0, 0, 2]),
        runs([0, 0, 1e12, 0]),
        runs([0, 0, 4, 0], [0, 4, 5, 0]),
        runs([0, 0, 0, 0, 0]),
      ]) {
        expect(typeof historyCopyError(bad)).toBe('string')
      }
      // Short to send, and without end to unpack.
      const [cover] = good.covers
      const whole = Array.from({ length: 5 }, (_, y) => [y, -1_000_000, 1_000_000])
      const pile = { layerId: 'ground', stacks: [tile(1)], runs: whole.map((run) => [0, ...run]) }
      for (const long of [
        runs([0, 0, 399, 0, ...Array.from({ length: 21_000 }, () => [0, 0, 1]).flat()]),
        { ...runs([0, -4000, 4000, good.stacks.length]), stacks: [...good.stacks, row(0, 999).flatMap(tile)] },
        { ...good, covers: [{ ...cover, on: whole }] },
        { ...good, covers: [{ ...cover, off: whole }] },
      ]) {
        expect(historyCopyError(long)).toBe('it is too long')
      }
      expect(
        typeof historyCopyError({ ...good, covers: [{ ...cover, ground: { ...cover.ground, ground: pile } }] }),
      ).toBe('string')
      expect(historyLength(good)).toBe(42)
    })
  })
}
