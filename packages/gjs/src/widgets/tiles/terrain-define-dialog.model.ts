import {
  defaultTerrainLayout,
  markedId,
  isNormalisedTerrainMask,
  resolveTerrainTile,
  type TerrainLayout,
  type TerrainLayoutPart,
  type TerrainPreset,
  terrainPresetSpec,
  type TerrainData,
  terrainSampleMasks,
  terrainSpriteIds,
  terrainTilesForPreset,
} from '@pixelrpg/engine'

import type { SheetFrame, SheetSpan } from '../editor/tile-sheet.geometry.ts'
import { SURFACE_KEYS, type SurfaceKey } from './surface-choices.ts'

// The GTK-free half of the terrain definition dialog's placement page
// (TERRAIN.md § 5.2): where a preset's parts sit on the sheet, which of
// them a tap moves, and whether the result could be written at all.
//
// Apart from the widget because this is the half that can be wrong in a
// way a screenshot does not show — a part half off the sheet still
// draws, it just silently loses tiles when `terrainTilesForPreset`
// skips them.

/** The sheet a block is being placed on, in cells. */
export interface PlacementSheet {
  readonly columns: number
  readonly rows: number
}

/** Where every part of a preset currently sits, and which one is active. */
export interface TerrainPlacement {
  readonly preset: TerrainPreset
  readonly parts: Record<string, TerrainLayoutPart>
  /** The part a tap or an arrow key moves. */
  readonly activePart: string
}

/** Why a placement cannot be written. */
export type PlacementProblem =
  | { readonly kind: 'off-sheet'; readonly part: string }
  | { readonly kind: 'overlap'; readonly part: string; readonly other: string }

/**
 * Drop `preset` on the sheet, as close to the top-left as it fits.
 *
 * Not at `0, 0`: `patch-13`'s corners sit two columns LEFT of its block,
 * so the block at column 0 would put them off the sheet, and the dialog
 * would open on an invalid placement the author never made. The offsets
 * are the preset's own, so this stays right for a preset added later.
 */
export function startPlacement(preset: TerrainPreset, sheet: PlacementSheet): TerrainPlacement {
  const spec = terrainPresetSpec(preset)
  const parts = spec?.parts ?? []
  const col = -Math.min(0, ...parts.map((part) => part.dc))
  const row = -Math.min(0, ...parts.map((part) => part.dr))
  const layout = defaultTerrainLayout(preset, col, row)
  return clampToSheet({ preset, parts: layout.parts, activePart: parts[0]?.id ?? '' }, sheet)
}

/** Reopen on a terrain's stored layout, so the frames land where they were left. */
export function placementFromLayout(layout: TerrainLayout): TerrainPlacement {
  const spec = terrainPresetSpec(layout.preset)
  const first = spec?.parts[0]?.id ?? ''
  const parts: Record<string, TerrainLayoutPart> = {}
  // Through the spec rather than over `layout.parts`, so a layout
  // written by an older version (or by hand) gains the parts it lacks
  // at their default offsets instead of leaving frames unplaced.
  for (const part of spec?.parts ?? []) {
    const stored = layout.parts[part.id]
    const anchor = layout.parts[first]
    parts[part.id] = stored ?? {
      col: (anchor?.col ?? 0) + part.dc,
      row: (anchor?.row ?? 0) + part.dr,
    }
  }
  return { preset: layout.preset, parts, activePart: first }
}

/** Move the active part's top-left to this cell (what a tap on the sheet does). */
export function placeActivePart(state: TerrainPlacement, col: number, row: number): TerrainPlacement {
  const origin = state.parts[state.activePart]
  if (!origin) return state
  return movePart(state, state.activePart, col - origin.col, row - origin.row)
}

/** Nudge the active part by whole cells (what an arrow key does). */
export function nudgeActivePart(state: TerrainPlacement, dc: number, dr: number): TerrainPlacement {
  return movePart(state, state.activePart, dc, dr)
}

/**
 * Shift one part by `dc, dr`.
 *
 * The FIRST part carries the others with it; any later part moves
 * alone. That is the difference between the two things an author does
 * here: "the block is over there" moves the whole arrangement, and
 * "this pack's corners sit a row lower" (§2.2, the case that made parts
 * exist) adjusts one piece of it. Were the first part to move alone, the
 * preset's defaults would be thrown away by the first tap.
 */
export function movePart(state: TerrainPlacement, partId: string, dc: number, dr: number): TerrainPlacement {
  const spec = terrainPresetSpec(state.preset)
  const first = spec?.parts[0]?.id
  const moved = partId === first ? Object.keys(state.parts) : [partId]
  const parts: Record<string, TerrainLayoutPart> = {}
  for (const [id, origin] of Object.entries(state.parts)) {
    parts[id] = moved.includes(id) ? { col: origin.col + dc, row: origin.row + dr } : origin
  }
  return { ...state, parts }
}

/** Switch which part a tap moves. Unknown ids are ignored. */
export function setActivePart(state: TerrainPlacement, partId: string): TerrainPlacement {
  if (!state.parts[partId]) return state
  return { ...state, activePart: partId }
}

/** Pull every part back inside the sheet, keeping their relative offsets where it can. */
export function clampToSheet(state: TerrainPlacement, sheet: PlacementSheet): TerrainPlacement {
  const parts: Record<string, TerrainLayoutPart> = {}
  for (const span of partSpans(state)) {
    parts[span.part] = {
      col: clamp(span.col, 0, sheet.columns - span.columns),
      row: clamp(span.row, 0, sheet.rows - span.rows),
    }
  }
  return { ...state, parts }
}

/** One part's block on the sheet. */
export interface PlacementSpan extends SheetSpan {
  readonly part: string
}

/** Every part's block, in the preset's own order. */
export function partSpans(state: TerrainPlacement): PlacementSpan[] {
  const spec = terrainPresetSpec(state.preset)
  const spans: PlacementSpan[] = []
  for (const part of spec?.parts ?? []) {
    const origin = state.parts[part.id]
    if (!origin) continue
    spans.push({ part: part.id, col: origin.col, row: origin.row, columns: part.columns, rows: part.rows })
  }
  return spans
}

/**
 * What is wrong with this placement, if anything — an empty list means
 * "Create" is live.
 *
 * Two things only. A part hanging off the sheet would quietly drop its
 * tiles, and two parts on the same cells would hand one sprite two
 * meanings, with whichever came last winning. Sharing tiles with ANOTHER
 * brush is deliberately not checked: two brushes sharing a shoreline is
 * a thing a sheet may really do, and deciding whether it is an error is
 * a design question this step does not answer.
 */
export function placementProblems(state: TerrainPlacement, sheet: PlacementSheet): PlacementProblem[] {
  const spans = partSpans(state)
  const problems: PlacementProblem[] = []
  for (const span of spans) {
    if (span.col < 0 || span.row < 0 || span.col + span.columns > sheet.columns || span.row + span.rows > sheet.rows) {
      problems.push({ kind: 'off-sheet', part: span.part })
    }
  }
  for (let i = 0; i < spans.length; i++) {
    for (let j = i + 1; j < spans.length; j++) {
      if (!spansOverlap(spans[i], spans[j])) continue
      problems.push({ kind: 'overlap', part: spans[j].part, other: spans[i].part })
    }
  }
  return problems
}

/** The outlines to draw on the sheet: active on top, the broken ones red. */
export function placementFrames(state: TerrainPlacement, sheet: PlacementSheet): SheetFrame[] {
  const broken = new Set(placementProblems(state, sheet).map((problem) => problem.part))
  return partSpans(state).map((span) => ({
    span: { col: span.col, row: span.row, columns: span.columns, rows: span.rows },
    tone: broken.has(span.part) ? 'error' : span.part === state.activePart ? 'active' : 'idle',
  }))
}

/** The `tiles` table this placement writes. */
export function placementTiles(state: TerrainPlacement, sheet: PlacementSheet): Record<string, number> {
  return terrainTilesForPreset(state.preset, state.parts, sheet)
}

/** The layout to store alongside it, so the dialog reopens on these frames. */
export function placementLayout(state: TerrainPlacement): TerrainLayout {
  return { preset: state.preset, parts: { ...state.parts } }
}

/**
 * Every sprite id the placement covers, in sheet order — what the
 * walkable switch writes collision for, and what the overlay flag is
 * derived from.
 *
 * The placement rather than the `tiles` table, because a preset may
 * cover a cell it has no mask for (`ground-29`'s last cell is empty),
 * and "can the hero walk here" is about the picture, not the table.
 */
export function placementSpriteIds(state: TerrainPlacement, sheet: PlacementSheet): number[] {
  const ids = new Set<number>()
  for (const span of partSpans(state)) {
    for (let row = span.row; row < span.row + span.rows; row++) {
      for (let col = span.col; col < span.col + span.columns; col++) {
        if (col < 0 || row < 0 || col >= sheet.columns || row >= sheet.rows) continue
        ids.add(row * sheet.columns + col)
      }
    }
  }
  return [...ids].sort((a, b) => a - b)
}

/**
 * The sprite ids the TABLE uses, which is the set the overlay flag is
 * read from: a block's empty corner cell says nothing about whether the
 * brush keeps the floor beneath it.
 */
export function placementTableSpriteIds(state: TerrainPlacement, sheet: PlacementSheet): number[] {
  return [...new Set(Object.values(placementTiles(state, sheet)))].sort((a, b) => a - b)
}

/**
 * A name no other brush of the set has: "Brush", then "Brush 2"…
 *
 * Numbered rather than "Brush (1)" because the number is read aloud by
 * the people this dialog is for.
 */
export function nextBrushName(taken: readonly string[], base: string): string {
  const used = new Set(taken.map((name) => name.trim().toLowerCase()))
  if (!used.has(base.toLowerCase())) return base
  for (let n = 2; n < 1000; n++) {
    const name = `${base} ${n}`
    if (!used.has(name.toLowerCase())) return name
  }
  return base
}

/** A terrain id no other brush of the set has, derived from its name; `mark` as in the engine's `markedId`. */
export function terrainIdFor(name: string, taken: readonly string[], mark?: string): string {
  const base =
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'terrain'
  const slug = markedId(base, mark)
  const used = new Set(taken)
  if (!used.has(slug)) return slug
  for (let n = 2; n < 1000; n++) {
    if (!used.has(`${slug}-${n}`)) return `${slug}-${n}`
  }
  return slug
}

/**
 * One cell of the fix-up page's sample: the piece it asks for, and the
 * piece it actually got (TERRAIN.md § 5.3).
 *
 * `exact` is the distinction the whole page rests on. A cell the table
 * answers itself is a piece the author placed; a cell that merely
 * BORROWED the nearest match looks placed too — same picture, same
 * sprite — and the dashed ring is the only thing that tells them apart
 * before the brush is used on a real map.
 */
export interface FixupCell {
  /** The 8-neighbour mask this cell asks for; `null` on bare floor. */
  readonly mask: number | null
  /** The sprite drawn there: `null` on floor, and for a table with no usable entry. */
  readonly spriteId: number | null
  /** Whether the table answers this mask itself rather than lending a neighbour's piece. */
  readonly exact: boolean
}

/**
 * Resolve the fixed sample shape against a `tiles` table, cell by cell.
 *
 * The same pair the painter runs through, so what the page shows is
 * what the brush will do — the page fixes by looking at a RESULT, which
 * only works while the result is the real one.
 */
export function fixupCells(tiles: Readonly<Record<string, number>>): FixupCell[] {
  const terrain = { id: 'draft', name: 'draft', tiles: { ...tiles } }
  return terrainSampleMasks().map((mask) => {
    if (mask == null) return { mask: null, spriteId: null, exact: false }
    const own = tiles[String(mask)]
    return {
      mask,
      spriteId: own ?? resolveTerrainTile(terrain, mask),
      exact: own !== undefined,
    }
  })
}

/**
 * The cells a tap on `index` selects: every cell asking for the SAME
 * PIECE — the same mask, which is the same row of the table.
 *
 * By mask rather than by the tile drawn there, because the highlight is
 * a promise about what the next tap on the sheet changes, and one row
 * is what it changes. Two cells showing the same tile because one of
 * them BORROWED it are not one piece: assigning to the borrower adds a
 * row and leaves the other alone. Tile by tile is the case that settles
 * it — it starts with every cell borrowing the first entry, so by drawn
 * tile the first fix would claim the whole shape.
 */
export function cellsUsingPiece(cells: readonly FixupCell[], index: number): number[] {
  const picked = cells[index]
  if (!picked || picked.mask == null) return []
  const using: number[] = []
  for (let at = 0; at < cells.length; at++) {
    if (cells[at]?.mask === picked.mask) using.push(at)
  }
  return using
}

/** Cells the table has no entry of their own for — the dashed ones. */
export function missingCells(cells: readonly FixupCell[]): number[] {
  const missing: number[] = []
  for (let at = 0; at < cells.length; at++) {
    if (cells[at]?.mask != null && !cells[at]?.exact) missing.push(at)
  }
  return missing
}

/**
 * Point `mask` at `spriteId`, adding the entry when the table lacked
 * one — which is how a borrowed piece becomes a placed one.
 *
 * A denormalised or out-of-range mask is refused rather than written:
 * the resolver drops such keys ({@link terrainMasks}), so writing one
 * would be an edit the author watches do nothing.
 */
export function assignPiece(
  tiles: Readonly<Record<string, number>>,
  mask: number,
  spriteId: number,
): Record<string, number> {
  if (!Number.isInteger(mask) || !isNormalisedTerrainMask(mask)) return { ...tiles }
  if (!Number.isInteger(spriteId) || spriteId < 0) return { ...tiles }
  return { ...tiles, [String(mask)]: spriteId }
}

/**
 * Add or remove a sprite from "Also counts as this" — one tap on the
 * sheet, both ways, because the only way to see what is in the list is
 * the sheet itself.
 *
 * Kept sorted so two authors who add the same two tiles in opposite
 * orders write identical bytes.
 */
export function toggleTerrainMember(members: readonly number[], spriteId: number): number[] {
  if (!Number.isInteger(spriteId) || spriteId < 0) return [...members]
  const next = members.filter((member) => member !== spriteId)
  if (next.length === members.length) next.push(spriteId)
  return next.sort((a, b) => a - b)
}

/** A tile's surface: `null` for none, `undefined` for a tile the set does not describe. */
export type SurfaceReader = (spriteId: number) => string | null | undefined

/** What the tiles of a brush say they are; `mixed` when no single answer is true for all. */
export type BrushSurface = { readonly mixed: true } | { readonly mixed: false; readonly value: SurfaceKey }

/**
 * The one surface all of `spriteIds` carry. A value no picker lists counts
 * as mixed, so the dialog never shows it as "None".
 */
export function brushSurface(spriteIds: readonly number[], surfaceOf: SurfaceReader): BrushSurface {
  const found = new Set(spriteIds.map(surfaceOf).filter((surface) => surface !== undefined))
  if (found.size > 1) return { mixed: true }
  const [only = null] = found
  const value = SURFACE_KEYS.find((key) => key === only)
  return value === undefined ? { mixed: true } : { mixed: false, value }
}

/** What a tile does to the hero: `shape` blocks with a part of it; `undefined` for a tile the set does not describe. */
export type TileWalk = 'free' | 'wall' | 'shape'

export type WalkReader = (spriteId: number) => TileWalk | undefined

/** Where the walk switch stands for a brush, and whether it can say so for every tile. */
export interface BrushWalk {
  /** No tile blocks. */
  readonly walkable: boolean
  /** Some tiles block and some do not. */
  readonly mixed: boolean
}

export function brushWalk(spriteIds: readonly number[], walkOf: WalkReader): BrushWalk {
  const found = new Set(spriteIds.map(walkOf).filter((walk) => walk !== undefined))
  const free = found.has('free')
  const blocking = found.has('wall') || found.has('shape')
  return { walkable: !blocking, mixed: free && blocking }
}

/**
 * The brushes among `others` with one of the tiles an answer would change.
 * What a tile is and whether it blocks belong to the tile, so a shared one
 * changes for every brush that draws it.
 */
export function brushesChangedBy(
  spriteIds: readonly number[],
  others: readonly TerrainData[],
  changes: (spriteId: number) => boolean,
): TerrainData[] {
  const changing = spriteIds.filter(changes)
  return others.filter((other) => {
    const own = terrainSpriteIds(other)
    return changing.some((id) => own.has(id))
  })
}

function spansOverlap(a: SheetSpan, b: SheetSpan): boolean {
  return a.col < b.col + b.columns && b.col < a.col + a.columns && a.row < b.row + b.rows && b.row < a.row + a.rows
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value))
}
