import type { Colour } from './colour.ts'
import { rampAround } from './colour-ramps.ts'
import { CLEAR, type Drawing, type Size, sizeOf } from './drawing.ts'
import { cutOut, Legend, withPicture } from './edits.ts'
import { GROUND_PIECES, groundSheet, placeOfPiece } from './ground.ts'
import { commonest } from './pixel-map.ts'

/** What the edge of a ground looks like that the app draws around one tile. */
export enum GroundEdge {
  /** A little ragged and darker, as grass or sand. */
  Soft = 'soft',
  /** A row of stones, as around a bed. */
  Stones = 'stones',
  /** One dark line. */
  Line = 'line',
}

/** One pixel near the edge. */
interface Rim {
  /** How far it is from the edge, along the shortest way. */
  readonly depth: number
  /** Where it is along that edge, in its tile. */
  readonly along: number
  /** As long as `along` can get. */
  readonly length: number
  /** The shorter side of a tile. */
  readonly side: number
}

interface Look {
  /** How many pixels are missing at this place of a straight edge. */
  raggedness(along: number): number
  /** The colour of a pixel, or `null` for the one of the tile. `main` is the colour there is most of. */
  rim(rim: Rim, main: Colour): Colour | null
}

const RAGGED = [0, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 0, 1, 0]
const STONE = { light: '#cfccc2', grey: '#a9a7a0', joint: '#6f6d6a' } as const
/** About as long is a stone. */
const STONE_LENGTH = 5

const LOOKS: Readonly<Record<GroundEdge, Look>> = {
  [GroundEdge.Soft]: {
    raggedness: (along) => RAGGED[along % RAGGED.length],
    rim: ({ depth }, main) => (depth < 1 ? rampAround(main).colours[1] : null),
  },
  [GroundEdge.Stones]: {
    raggedness: () => 0,
    rim({ depth, along, length, side }) {
      const wide = Math.max(2, Math.round(side / 4))
      if (depth >= wide) return null
      const stones = Math.max(1, Math.round(length / STONE_LENGTH))
      const isJoint = Array.from({ length: stones }, (_, i) => Math.round((i * length) / stones)).includes(along)
      if (isJoint || depth >= wide - 0.5) return STONE.joint
      return depth < wide / 2 ? STONE.light : STONE.grey
    },
  },
  [GroundEdge.Line]: {
    raggedness: () => 0,
    rim: ({ depth }, main) => (depth < 1.3 ? rampAround(main).colours[0] : null),
  },
}

/** A ground of `tiles` tiles, one drawing, with its edge all around. */
export function withEdge(tile: Drawing, edge: GroundEdge, tiles: Size = { width: 2, height: 2 }): Drawing {
  const { width, height } = sizeOf(tile)
  const look = LOOKS[edge]
  const main = tile.colours[commonest(tile.rows.join('').replaceAll(CLEAR, '')) ?? ''] ?? STONE.grey
  const legend = new Legend(tile.colours)
  const side = Math.min(width, height)
  const round = Math.round(side * 0.375)
  const rows = Array.from({ length: tiles.height * height }, (_, y) =>
    Array.from({ length: tiles.width * width }, (_, x) => {
      // From the middle of the pixel, so that all four corners are alike.
      const across = Math.min(x, tiles.width * width - 1 - x) + 0.5 - look.raggedness(y % height)
      const down = Math.min(y, tiles.height * height - 1 - y) + 0.5 - look.raggedness(x % width)
      const isCorner = across < round && down < round
      const depth = isCorner ? round - Math.hypot(round - across, round - down) : Math.min(across, down)
      if (depth < 0) return CLEAR
      const [along, length] = across < down ? [y % height, height] : [x % width, width]
      const colour = look.rim({ depth, along, length, side }, main)
      return colour ? legend.letterOf(colour) : tile.rows[y % height][x % width]
    }).join(''),
  )
  return { rows, colours: { ...legend.colours } }
}

/** All 47 pieces of a ground out of the one tile that was drawn, as {@link groundSheet} puts them on a sheet. */
export const groundWithEdge = (tile: Drawing, edge: GroundEdge): Drawing => groundSheet(withEdge(tile, edge), tile)

/** A ground after its tile was drawn on. */
export interface ChangedGround {
  readonly sheet: Drawing
  /** The places of the pieces that are others now, in the order of {@link GROUND_PIECES}. */
  readonly changed: readonly number[]
}

/**
 * The pieces of `sheet` after its tile became `after`: the edge goes along. Which look it has is seen and not stored:
 * the one that makes the most of its pieces out of `before`. A piece that no longer is as the app made it was drawn on
 * by somebody, and stays.
 */
export function withTileChanged(sheet: Drawing, before: Drawing, after: Drawing): ChangedGround {
  const size = sizeOf(before)
  const pieceAt = (from: Drawing, at: number) => cutOut(from, { ...placeOfPiece(at, size), ...size })
  const middle = GROUND_PIECES.length - 1
  const looks = Object.values(GroundEdge).map((edge) => {
    const made = groundWithEdge(before, edge)
    return { edge, asMade: places.filter((at) => at !== middle && isSame(pieceAt(sheet, at), pieceAt(made, at))) }
  })
  const look = looks.reduce((best, next) => (next.asMade.length > best.asMade.length ? next : best))
  // An edge somebody drew is like one of ours in a few corners, and half of it may not change.
  const following = look.asMade.length > middle / 2 ? look.asMade : []
  const made = groundWithEdge(after, look.edge)
  const changed = [...following, middle]
  const clear = { ...sheet, rows: wiped(sheet.rows, changed, size) }
  return {
    sheet: changed.reduce<Drawing>((now, at) => withPicture(now, placeOfPiece(at, size), pieceAt(made, at)), clear),
    changed,
  }
}

const places = GROUND_PIECES.map((_, at) => at)

const isSame = (one: Drawing, other: Drawing): boolean =>
  one.rows.every((row, y) => [...row].every((letter, x) => one.colours[letter] === other.colours[other.rows[y][x]]))

/** The rows with nothing where these pieces are, for a clear pixel put on a picture lets stand what was there. */
function wiped(rows: readonly string[], pieces: readonly number[], size: Size): string[] {
  const at = pieces.map((piece) => placeOfPiece(piece, size))
  const isOfOne = (x: number, y: number) =>
    at.some(({ row, column }) => y >= row && y < row + size.height && x >= column && x < column + size.width)
  return rows.map((row, y) => [...row].map((letter, x) => (isOfOne(x, y) ? CLEAR : letter)).join(''))
}
