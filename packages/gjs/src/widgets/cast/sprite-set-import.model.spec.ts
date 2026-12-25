import { describe, expect, it } from '@gjsify/unit'

import {
  cellOrigin,
  colliderBound,
  figureAnimations,
  fitPicture,
  gridDimensions,
  isUsableGrid,
  otherGuesses,
  slugifySpriteSetName,
  walkFrameMs,
} from './sprite-set-import.model.ts'
import { FigureLayout, figureLayoutFor, figureRoles } from './figure-guess.ts'

export default async () => {
  await describe('sprite-set-import.model', async () => {
    await describe('slugifySpriteSetName', async () => {
      await it('lowercases and hyphenates', async () => {
        expect(slugifySpriteSetName('Hero Sheet!')).toBe('hero-sheet')
      })

      await it('trims leading and trailing separators', async () => {
        expect(slugifySpriteSetName('  --Forest--  ')).toBe('forest')
      })

      await it('collapses a run of separators into one hyphen', async () => {
        expect(slugifySpriteSetName('Hero   Sheet__v2')).toBe('hero-sheet-v2')
      })

      await it('falls back for an empty name', async () => {
        expect(slugifySpriteSetName('')).toBe('sprite-set')
        expect(slugifySpriteSetName('   ')).toBe('sprite-set')
      })

      await it('keeps digits', async () => {
        expect(slugifySpriteSetName('Tileset 42')).toBe('tileset-42')
      })

      await it('falls back for a name with nothing usable in it', async () => {
        expect(slugifySpriteSetName('!!!')).toBe('sprite-set')
        expect(slugifySpriteSetName('')).toBe('sprite-set')
      })
    })

    await describe('gridDimensions', async () => {
      await it('divides the image into whole sprites', async () => {
        expect(gridDimensions(96, 80, { spriteWidth: 16, spriteHeight: 16 })).toStrictEqual({ columns: 6, rows: 5 })
      })

      await it('drops a partial trailing cell', async () => {
        expect(gridDimensions(100, 80, { spriteWidth: 16, spriteHeight: 16 })).toStrictEqual({ columns: 6, rows: 5 })
      })

      await it('fits exactly at the boundary — no phantom extra column', async () => {
        expect(gridDimensions(64, 64, { spriteWidth: 64, spriteHeight: 64 })).toStrictEqual({ columns: 1, rows: 1 })
      })

      await it('reports the "doesn\'t fit" grid for a zero sprite size', async () => {
        // A zero divisor used to yield Infinity columns, which
        // `isUsableGrid` happily called usable.
        expect(gridDimensions(64, 64, { spriteWidth: 0, spriteHeight: 16 })).toStrictEqual({ columns: 0, rows: 0 })
        expect(gridDimensions(64, 64, { spriteWidth: 16, spriteHeight: 0 })).toStrictEqual({ columns: 0, rows: 0 })
      })

      await it('reports the "doesn\'t fit" grid for a negative sprite size', async () => {
        expect(gridDimensions(64, 64, { spriteWidth: -16, spriteHeight: 16 })).toStrictEqual({ columns: 0, rows: 0 })
      })

      await it('is empty for a zero-size image', async () => {
        expect(gridDimensions(0, 0, { spriteWidth: 16, spriteHeight: 16 })).toStrictEqual({ columns: 0, rows: 0 })
      })

      await it('reports a zero grid when the sprite is larger than the image', async () => {
        expect(isUsableGrid(gridDimensions(16, 16, { spriteWidth: 32, spriteHeight: 32 }))).toBe(false)
      })

      await it('counts the last cell, which has no gutter after it', async () => {
        // 3 cells of 16 px with 1 px between them need 50 px, not 51.
        expect(gridDimensions(50, 50, { spriteWidth: 16, spriteHeight: 16, spacing: 1 })).toStrictEqual({
          columns: 3,
          rows: 3,
        })
      })

      await it('slices the Kenney roguelike sheet as 57 × 31', async () => {
        // 968 × 526, 16 px tiles, 1 px spacing. Sliced as a tight grid
        // this reported 60 × 32 and sheared every row after the first.
        expect(gridDimensions(968, 526, { spriteWidth: 16, spriteHeight: 16, spacing: 1 })).toStrictEqual({
          columns: 57,
          rows: 31,
        })
      })

      await it('subtracts the margin on both sides', async () => {
        expect(gridDimensions(70, 70, { spriteWidth: 16, spriteHeight: 16, spacing: 1, margin: 2 })).toStrictEqual({
          columns: 3,
          rows: 3,
        })
      })
    })

    await describe('cellOrigin', async () => {
      const grid = { columns: 6, rows: 5 }

      await it('walks the grid row-major', async () => {
        expect(cellOrigin(0, grid, { spriteWidth: 16, spriteHeight: 16 })).toStrictEqual([0, 0])
        expect(cellOrigin(7, grid, { spriteWidth: 16, spriteHeight: 16 })).toStrictEqual([16, 16])
      })

      await it('returns the origin for a grid with no cells instead of NaN', async () => {
        // Reachable the moment a caller forgets the `isUsableGrid` guard;
        // NaN coordinates reach the preview and paint nothing at all.
        expect(cellOrigin(0, { columns: 0, rows: 0 }, { spriteWidth: 16, spriteHeight: 16 })).toStrictEqual([0, 0])
        expect(cellOrigin(5, { columns: 4, rows: 0 }, { spriteWidth: 16, spriteHeight: 16 })).toStrictEqual([0, 0])
      })

      await it('puts cell 0 at the image origin', async () => {
        expect(cellOrigin(0, { columns: 4, rows: 3 }, { spriteWidth: 16, spriteHeight: 24 })).toStrictEqual([0, 0])
      })

      await it('wraps to the next row at the last column', async () => {
        expect(cellOrigin(3, { columns: 4, rows: 3 }, { spriteWidth: 16, spriteHeight: 24 })).toStrictEqual([48, 0])
        expect(cellOrigin(4, { columns: 4, rows: 3 }, { spriteWidth: 16, spriteHeight: 24 })).toStrictEqual([0, 24])
      })

      await it('lands on the LAST cell, not one past it', async () => {
        expect(cellOrigin(11, { columns: 4, rows: 3 }, { spriteWidth: 16, spriteHeight: 24 })).toStrictEqual([48, 48])
      })

      await it('clamps a negative index to the first cell', async () => {
        expect(cellOrigin(-4, { columns: 4, rows: 3 }, { spriteWidth: 16, spriteHeight: 24 })).toStrictEqual([0, 0])
      })

      await it('clamps a selection past the last cell', async () => {
        expect(cellOrigin(999, grid, { spriteWidth: 16, spriteHeight: 16 })).toStrictEqual([80, 64])
      })

      await it('steps by tile + spacing, offset by the margin', async () => {
        const slicing = { spriteWidth: 16, spriteHeight: 16, spacing: 1, margin: 2 }
        expect(cellOrigin(0, grid, slicing)).toStrictEqual([2, 2])
        expect(cellOrigin(1, grid, slicing)).toStrictEqual([19, 2])
        expect(cellOrigin(6, grid, slicing)).toStrictEqual([2, 19])
      })
    })

    await describe('colliderBound', async () => {
      await it('keeps an in-range value', async () => {
        expect(colliderBound(4, 16)).toStrictEqual({ value: 4, upper: 16 })
      })

      await it('clamps a value left over from a larger cell', async () => {
        expect(colliderBound(30, 16)).toStrictEqual({ value: 16, upper: 16 })
      })

      await it('clamps a negative value to zero', async () => {
        expect(colliderBound(-5, 32).value).toBe(0)
      })

      await it('keeps a value sitting exactly on the bound', async () => {
        expect(colliderBound(32, 32)).toStrictEqual({ value: 32, upper: 32 })
      })

      await it('never lets the upper bound collapse to zero', async () => {
        expect(colliderBound(0, 0)).toStrictEqual({ value: 0, upper: 1 })
      })
    })

    await describe('figureAnimations', async () => {
      await it('walks a guessed figure with more than one picture in every walk', async () => {
        const animations = figureAnimations(figureRoles(FigureLayout.FourRowsOfThree, ['down', 'left', 'right', 'up']))
        expect(animations.length).toBe(8)
        const walks = animations.filter(({ id }) => id.startsWith('walk-'))
        expect(walks.length).toBe(4)
        expect(walks.every(({ frames }) => new Set(frames.map((f) => f.spriteId)).size > 1)).toBe(true)
        expect(walks.every(({ frames }) => frames.every((f) => f.duration === 100))).toBe(true)
        expect(animations.find(({ id }) => id === 'walk-left')?.frames.map((f) => f.spriteId)).toStrictEqual([
          3, 4, 5, 4,
        ])
      })
    })

    await describe('figureLayoutFor', async () => {
      await it('names the layout a grid set by hand stands for', async () => {
        expect(figureLayoutFor(20, 1)?.layout).toBe(FigureLayout.RowOfTwenty)
        expect(figureLayoutFor(1, 1)?.layout).toBe(FigureLayout.Single)
        expect(figureLayoutFor(6, 4)).toBeNull()
      })
    })

    await describe('otherGuesses', async () => {
      const guess = (size: number) => ({ slicing: { spriteWidth: size, spriteHeight: size, spacing: 0, margin: 0 } })

      await it('leaves out the cut shown and keeps at most three', async () => {
        const all = [16, 32, 48, 64, 8].map(guess)
        expect(otherGuesses(all, guess(32).slicing).map((g) => g.slicing.spriteWidth)).toStrictEqual([16, 48, 64])
      })

      await it('keeps one of the same cut that takes the picture for something else', async () => {
        const all = [guess(16), guess(16)]
        expect(otherGuesses(all, all[0].slicing, (g) => g === all[1])).toStrictEqual([all[1]])
      })
    })

    await it('lets few pictures of a walk stay longer, so two drawings step and do not flicker', async () => {
      expect([1, 2, 3, 4, 8].map(walkFrameMs)).toStrictEqual([200, 200, 130, 100, 100])
    })

    await describe('fitPicture', async () => {
      await it('shows a small picture whole', async () => {
        expect(fitPicture({ width: 48, height: 96 }, { width: 328, height: 300 })).toStrictEqual({
          width: 48,
          height: 96,
          scale: 3.125,
        })
      })

      await it('shows only the corner of a sheet whose cells would be too small', async () => {
        const fit = fitPicture({ width: 2048, height: 2048 }, { width: 320, height: 320 }, { cell: 16, minCell: 8 })
        expect(fit).toStrictEqual({ width: 640, height: 640, scale: 0.5 })
      })

      await it('takes an empty picture', async () => {
        expect(fitPicture({ width: 0, height: 0 }, { width: 100, height: 100 }).scale).toBe(0)
      })
    })
  })
}
