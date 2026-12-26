// Which factors a sheet of tiles can be drawn at. GTK-free, like `tile-sheet.geometry.ts`.

import { type SheetGrid, sheetScale } from './tile-sheet.geometry.ts'

/** What somebody wants to see: all of the sheet, or tiles of about this many px. */
export type SheetWish = 'all' | number

/** The place a sheet has on screen, in px. */
export interface SheetRoom {
  readonly width: number
  readonly height: number
}

/** Up to here a tile grows: two of them still stand side by side on a phone. */
const LARGEST_TILE = 128

/**
 * The factor at which all of the sheet is seen: the usual one or the largest whole one that
 * fits, else one part of a whole, so that every pixel still loses the same.
 */
function allScale(grid: SheetGrid, room: SheetRoom): number {
  const usual = sheetScale(grid.tileWidth, grid.tileHeight)
  const over = Math.max(grid.imageWidth / room.width, grid.imageHeight / room.height)
  if (!(over > 0) || !(room.width > 0 && room.height > 0)) return usual
  return Math.min(usual, over > 1 ? 1 / Math.ceil(over) : Math.floor(1 / over))
}

/** Every factor from "all of it" to the largest, in order: whole ones, and the usual one of a large drawing. */
export function sheetSteps(grid: SheetGrid, room: SheetRoom): readonly number[] {
  const all = allScale(grid, room)
  const usual = sheetScale(grid.tileWidth, grid.tileHeight)
  const largest = Math.max(1, usual, Math.floor(LARGEST_TILE / Math.min(grid.tileWidth, grid.tileHeight)))
  const whole = Array.from({ length: largest }, (_step, i) => i + 1)
  return [...new Set([all, usual, ...whole])].filter((step) => step >= all).sort((a, b) => a - b)
}

/** The factor that shows `wish` on this sheet. */
export function scaleForWish(grid: SheetGrid, room: SheetRoom, wish: SheetWish): number {
  const steps = sheetSteps(grid, room)
  if (wish === 'all') return steps[0]
  return nearestStep(steps, sheetScale(grid.tileWidth, grid.tileHeight, wish))
}

/** What is wanted once somebody chose `scale` here, in words that fit a sheet of other tiles too. */
export function wishOf(grid: SheetGrid, room: SheetRoom, scale: number): SheetWish {
  const isSmallest = scale === sheetSteps(grid, room)[0]
  if (isSmallest && scale < sheetScale(grid.tileWidth, grid.tileHeight)) return 'all'
  return scale * Math.min(grid.tileWidth, grid.tileHeight)
}

/** One step larger or smaller than `scale`, or the last one there is. */
export function stepFrom(steps: readonly number[], scale: number, direction: 1 | -1): number {
  if (direction > 0) return steps.find((step) => step > scale) ?? steps[steps.length - 1]
  return steps.findLast((step) => step < scale) ?? steps[0]
}

/** The step two fingers mean: as far apart in proportion, not in px. */
export function nearestStep(steps: readonly number[], scale: number): number {
  const distance = (step: number) => Math.abs(Math.log(step / scale))
  return steps.reduce((best, step) => (distance(step) < distance(best) ? step : best))
}
