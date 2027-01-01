import type { SpriteSetData } from '@pixelrpg/engine'

/** The sheet the ready-made houses and rooms are made of, as the starter calls it. */
export const READY_MADE_SHEET = 'roguelike'

/** The rows of a drawing, cell by cell. */
export const cellsOf = (drawing: string): string[][] =>
  drawing
    .trim()
    .split('\n')
    .map((row) => row.trim().split(/\s+/))

/** The tiles of a sheet by their `column,row`. */
export function spritesByCell({ sprites }: SpriteSetData): Map<string, number> {
  return new Map(sprites.map(({ id, col, row }) => [`${col},${row}`, id]))
}
