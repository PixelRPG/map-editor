/**
 * Which building a tile of a map belongs to. A map keeps tiles and no houses, so
 * a house is found by its drawing: the place and the size in which it fits what
 * lies there. Two that stand wall to wall are two, for each has its own edges.
 */

import {
  type BuildingPlan,
  type BuildingSize,
  type DrawnSize,
  drawnSize,
  NO_TILE,
  smallestSize,
  tilesOfBuilding,
} from '../resource/building.ts'
import { type NamedBuilding, nameInColours } from '../resource/sheet-building.ts'
import type { PictureAt } from './tile-surface.ts'

/** What a {@link BuildingFinder} asks of a map. */
export interface PaintedMap {
  /** What is painted at a tile, the topmost first. */
  picturesAt(x: number, y: number): Iterable<PictureAt>
  /** The buildings that are made of the tiles of a sheet. */
  buildingsOf(spriteSetId: string): readonly NamedBuilding[]
}

/** One picture on one tile of the map. */
export interface BuildingCell extends PictureAt {
  readonly x: number
  readonly y: number
}

export interface FoundBuilding {
  /** With its colours, as somebody would ask for it: "House, grey wall". */
  readonly name: string
  readonly plan: BuildingPlan
  readonly spriteSetId: string
  readonly area: { readonly x: number; readonly y: number; readonly columns: number; readonly rows: number }
  /** The pictures on the map that are it: walls, roof, windows and, where one is inside, the floor. */
  readonly cells: readonly BuildingCell[]
}

/** What a tile is in a building, whatever colour it has. */
interface Role {
  /** The tile of the drawing it stands for. */
  readonly drawn: number
  readonly kind: 'wall' | 'floor' | 'window'
  /** Which of the parts that can have a colour it is of, and the colour it has. */
  readonly part?: number
  readonly colour: number
}

type Side = 'left' | 'right' | 'top' | 'bottom'

/** Walls that touch, and how many tiles in each of their columns and rows could be an edge of the building. */
type Region = Readonly<Record<Side, ReadonlyMap<number, number>>>

interface Box {
  readonly x: number
  readonly y: number
  readonly columns: number
  readonly rows: number
}

interface Match extends FoundBuilding {
  /** Tiles of it that are missing, painted over or of another colour. */
  readonly wrong: number
}

/** So many places are tried for each edge. */
const MOST_EDGES = 6

const SIDES: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]

const keyOf = (x: number, y: number) => `${x},${y}`

/** Looks at a map as it is now; after a change one takes a new one. */
export class BuildingFinder {
  private readonly cells = new Map<string, readonly BuildingCell[]>()
  private readonly regions = new Map<NamedBuilding, Map<string, Region>>()
  private readonly matches = new Map<NamedBuilding, Map<string, Match | null>>()
  private readonly parts = new Set<BuildingCell>()

  constructor(private readonly map: PaintedMap) {}

  /** The building at a tile, the one in front where two are; also from its floor, where one is inside. */
  at(x: number, y: number): FoundBuilding | null {
    for (const cell of this.cellsAt(x, y)) {
      const kinds = this.kindsOf(cell)
      const found = kinds.length > 0 ? this.buildingOf(cell) : null
      // Where a wall is no building any more, the one behind it is not meant.
      if (found || kinds.includes('wall')) return found
    }
    return null
  }

  /** Every building with a wall on one of `tiles`. */
  on(tiles: Iterable<{ readonly x: number; readonly y: number }>): FoundBuilding[] {
    const found: FoundBuilding[] = []
    for (const { x, y } of tiles) {
      for (const cell of this.cellsAt(x, y)) {
        if (this.parts.has(cell) || !this.kindsOf(cell).includes('wall')) continue
        const building = this.buildingOf(cell)
        if (!building) continue
        found.push(building)
        for (const part of building.cells) this.parts.add(part)
      }
    }
    return found
  }

  /** What is painted at a tile, the topmost first: the cells of the buildings {@link on} found are among them. */
  cellsAt(x: number, y: number): readonly BuildingCell[] {
    const key = keyOf(x, y)
    let there = this.cells.get(key)
    if (!there) {
      there = Array.from(this.map.picturesAt(x, y), (picture) => ({ ...picture, x, y }))
      this.cells.set(key, there)
    }
    return there
  }

  /** What a picture can be in a building of its sheet. */
  kindsOf({ spriteSetId, spriteId }: Pick<PictureAt, 'spriteSetId' | 'spriteId'>): Role['kind'][] {
    return this.map.buildingsOf(spriteSetId).flatMap(({ plan }) => rolesIn(plan).get(spriteId)?.kind ?? [])
  }

  private buildingOf(cell: BuildingCell): FoundBuilding | null {
    const fitting = this.map.buildingsOf(cell.spriteSetId).flatMap((building) => {
      const kind = rolesIn(building.plan).get(cell.spriteId)?.kind
      if (kind !== 'wall' && kind !== 'floor') return []
      const from = kind === 'wall' ? cell : this.wallLeftOf(cell, building)
      return from ? this.fits(building, this.regionOf(building, from), cell) : []
    })
    const size = ({ area }: Match) => area.columns * area.rows
    return fitting.toSorted((a, b) => a.wrong - b.wrong || size(b) - size(a))[0] ?? null
  }

  private wallLeftOf({ x, y }: BuildingCell, building: NamedBuilding): BuildingCell | undefined {
    for (let at = x - 1; this.cellsAt(at, y).length > 0; at--) {
      const wall = this.wallsAt(building, at, y)[0]
      if (wall) return wall
    }
    return undefined
  }

  private wallsAt({ plan }: NamedBuilding, x: number, y: number): BuildingCell[] {
    const roles = rolesIn(plan)
    return this.cellsAt(x, y).filter(
      (one) => roles.get(one.spriteId)?.kind === 'wall' && this.hasPlan(one.spriteSetId, plan),
    )
  }

  private hasPlan(spriteSetId: string, plan: BuildingPlan): boolean {
    return this.map.buildingsOf(spriteSetId).some((one) => one.plan === plan)
  }

  private regionOf(building: NamedBuilding, from: BuildingCell): Region {
    const known = this.regions.get(building) ?? new Map<string, Region>()
    this.regions.set(building, known)
    const before = known.get(keyOf(from.x, from.y))
    if (before) return before
    const { plan } = building
    const [roles, edges] = [rolesIn(plan), edgesOf(plan)]
    const counts = { left: new Map(), right: new Map(), top: new Map(), bottom: new Map() } satisfies Record<
      Side,
      Map<number, number>
    >
    const reached = new Map([[keyOf(from.x, from.y), from as { x: number; y: number }]])
    // Grows while it is read.
    for (const [key, { x, y }] of reached) {
      known.set(key, counts)
      const drawn = this.wallsAt(building, x, y).map(({ spriteId }) => roles.get(spriteId)?.drawn ?? NO_TILE)
      for (const side of ['left', 'right', 'top', 'bottom'] as const) {
        const at = side === 'left' || side === 'right' ? x : y
        if (drawn.some((tile) => edges[side].has(tile))) counts[side].set(at, (counts[side].get(at) ?? 0) + 1)
      }
      for (const [dx, dy] of SIDES) {
        const next = { x: x + dx, y: y + dy }
        if (this.wallsAt(building, next.x, next.y).length > 0) reached.set(keyOf(next.x, next.y), next)
      }
    }
    return counts
  }

  /** Every place and size in which `building` fits what lies there, with `cell` as a part of it. */
  private fits(building: NamedBuilding, region: Region, cell: BuildingCell): Match[] {
    const { x, y } = cell
    const lefts = likeliest(region.left, x, (at) => at <= x)
    const rights = likeliest(region.right, x, (at) => at >= x)
    const tops = likeliest(region.top, y, (at) => at <= y)
    const bottoms = likeliest(region.bottom, y, (at) => at >= y)
    const boxes = tops.flatMap((top) =>
      bottoms.flatMap((bottom) =>
        lefts.flatMap((left) =>
          rights.map((right) => ({ x: left, y: top, columns: right - left + 1, rows: bottom - top + 1 })),
        ),
      ),
    )
    return boxes.flatMap((box) => {
      const match = this.matchIn(building, box, cell.spriteSetId)
      return match?.cells.includes(cell) ? [match] : []
    })
  }

  private matchIn(building: NamedBuilding, box: Box, spriteSetId: string): Match | null {
    const known = this.matches.get(building) ?? new Map<string, Match | null>()
    this.matches.set(building, known)
    const key = `${spriteSetId} ${box.x},${box.y} ${box.columns}x${box.rows}`
    let match = known.get(key)
    if (match === undefined) {
      match = this.compare(building, box, spriteSetId)
      known.set(key, match)
    }
    return match
  }

  /** Whether two of its corners are there. Most boxes that are none fail here, and quickly. */
  private hasCorners(plan: BuildingPlan, { across, down }: DrawnSize, { x, y }: Box): boolean {
    const roles = rolesIn(plan)
    const corners = [0, down.length - 1].flatMap((row) => [0, across.length - 1].map((column) => ({ row, column })))
    const there = corners.filter(({ row, column }) => {
      const wanted = plan.tiles.map((layer) => roles.get(layer[down[row]][across[column]])?.drawn)
      return this.cellsAt(x + column, y + row).some(({ spriteId }) =>
        wanted.includes(roles.get(spriteId)?.drawn ?? NaN),
      )
    })
    return there.length >= 2
  }

  /** `building` in this box beside what lies there; `null` where too little of it does, or a part of another one. */
  private compare(building: NamedBuilding, box: Box, spriteSetId: string): Match | null {
    const { plan } = building
    const drawing = drawingOf(plan, box)
    if (drawing.columns !== box.columns || drawing.rows !== box.rows) return null
    if (!this.hasCorners(plan, drawing, box)) return null
    const roles = rolesIn(plan)
    const [cells, walls]: [BuildingCell[], { x: number; y: number; isWrong: boolean; own: BuildingCell[] }[]] = [[], []]
    // Where two stand side by side, a whole column or row of edges lies in the middle.
    const most = Math.floor(Math.min(box.columns, box.rows) / 3)
    let others = 0
    for (let i = 0; i < box.columns * box.rows; i++) {
      const [column, row] = [i % box.columns, Math.floor(i / box.columns)]
      const [x, y] = [box.x + column, box.y + row]
      const isOpen = plan.inside && column === drawing.door?.x && row === drawing.door.y
      const isAbove = drawing.down[row] < (plan.above ?? 0)
      const wanted = (isOpen ? plan.tiles.slice(0, 1) : plan.tiles)
        .map((layer) => layer[drawing.down[row]][drawing.across[column]])
        .filter((tile) => tile !== NO_TILE)
        .map((tile) => roles.get(tile) as Role)
      if (wanted.length === 0) continue
      const there = this.cellsAt(x, y).filter(
        (one) => one.spriteSetId === spriteSetId && roles.has(one.spriteId) && (isAbove || one.plane !== 'overlay'),
      )
      const roleOf = ({ spriteId }: BuildingCell) => roles.get(spriteId) as Role
      const own = wanted.flatMap(({ drawn }) => there.find((one) => roleOf(one).drawn === drawn) ?? [])
      const wall = wanted.filter(({ kind }) => kind === 'wall')
      const ownWall = own.filter((one) => roleOf(one).kind === 'wall')
      const isWrong = ownWall.length < wall.length
      const hasOther = there.some((one) => roleOf(one).kind === 'wall' && !own.includes(one))
      if (hasOther && (isWrong || wall.length === 0)) others++
      if (others > most) return null
      cells.push(...own)
      if (ownWall.length > 0) cells.push(...there.filter((one) => roleOf(one).kind === 'window'))
      if (wall.length > 0) walls.push({ x, y, isWrong, own: ownWall })
    }
    const colours = coloursOf(building, cells)
    const isOther = ({ spriteId }: BuildingCell) => {
      const { part, colour } = roles.get(spriteId) as Role
      return part !== undefined && colour !== colours[part]
    }
    const isGone = (line: readonly { readonly isWrong: boolean }[]) => line.every(({ isWrong }) => isWrong)
    const lines = [...Map.groupBy(walls, ({ x }) => x).values(), ...Map.groupBy(walls, ({ y }) => y).values()]
    const wrong = walls.filter(({ isWrong, own }) => isWrong || own.some(isOther)).length
    if (lines.some(isGone) || walls.filter(({ isWrong }) => isWrong).length * 3 > walls.length) return null
    return { name: nameInColours(building, colours), plan, spriteSetId, area: box, cells: [...new Set(cells)], wrong }
  }
}

const knownDrawings = new WeakMap<BuildingPlan, Map<string, DrawnSize>>()

function drawingOf(plan: BuildingPlan, { columns, rows }: BuildingSize): DrawnSize {
  const known = knownDrawings.get(plan) ?? new Map<string, DrawnSize>()
  knownDrawings.set(plan, known)
  const key = `${columns}x${rows}`
  const drawing = known.get(key) ?? drawnSize(plan, { columns, rows })
  known.set(key, drawing)
  return drawing
}

/** The colour most tiles of each part have. */
function coloursOf({ plan }: NamedBuilding, cells: readonly BuildingCell[]): number[] {
  const roles = rolesIn(plan)
  return (plan.colours ?? []).map((_, part) => {
    const own = cells.flatMap(({ spriteId }) => {
      const role = roles.get(spriteId)
      return role?.part === part ? [role.colour] : []
    })
    const [most] = [...Map.groupBy(own, (colour) => colour)].toSorted(([, a], [, b]) => b.length - a.length)
    return most?.[0] ?? 0
  })
}

function likeliest(counts: ReadonlyMap<number, number>, near: number, isIn: (at: number) => boolean): number[] {
  return [...counts]
    .filter(([at]) => isIn(at))
    .toSorted(([a, often], [b, oftener]) => oftener - often || Math.abs(a - near) - Math.abs(b - near))
    .slice(0, MOST_EDGES)
    .map(([at]) => at)
}

const knownRoles = new WeakMap<BuildingPlan, ReadonlyMap<number, Role>>()

function rolesIn(plan: BuildingPlan): ReadonlyMap<number, Role> {
  const before = knownRoles.get(plan)
  if (before) return before
  const { colours = [], windows, mixed = [], inside } = plan
  const floor = new Set(inside ? plan.tiles[0].flat() : [])
  const shown = new Set([...plan.tiles.flat(2), ...mixed])
  const inColour = new Map<number, Pick<Role, 'drawn' | 'part' | 'colour'>>()
  for (const [part, { tiles }] of colours.entries()) {
    for (const [colour, look] of tiles.entries()) {
      for (const [i, tile] of look.entries()) {
        if (!inColour.has(tile)) inColour.set(tile, { drawn: tiles[0][i], part, colour })
      }
    }
  }
  const roles = new Map(
    tilesOfBuilding(plan).map((tile): [number, Role] => {
      const one = inColour.get(tile) ?? { drawn: tile, colour: 0 }
      const kind = floor.has(one.drawn)
        ? 'floor'
        : windows?.tiles.includes(tile) && !shown.has(tile)
          ? 'window'
          : 'wall'
      // Those that take turns are one.
      return [tile, { ...one, kind, drawn: mixed.includes(one.drawn) ? mixed[0] : one.drawn }]
    }),
  )
  knownRoles.set(plan, roles)
  return roles
}

const knownEdges = new WeakMap<BuildingPlan, Readonly<Record<Side, ReadonlySet<number>>>>()

/** The tiles of the drawing that can be in the first and the last column and row. */
function edgesOf(plan: BuildingPlan): Readonly<Record<Side, ReadonlySet<number>>> {
  const before = knownEdges.get(plan)
  if (before) return before
  const roles = rolesIn(plan)
  const least = smallestSize(plan)
  const sizes = [
    least,
    { columns: least.columns + (plan.wider?.length ?? 0), rows: least.rows + (plan.taller?.length ?? 0) },
  ].map((size) => drawnSize(plan, size))
  const wallsIn = (isIn: (row: number, column: number) => boolean) =>
    new Set(
      plan.tiles.flatMap((layer) =>
        layer.flatMap((tiles, row) =>
          tiles.flatMap((tile, column) => {
            const role = roles.get(tile)
            return role?.kind === 'wall' && isIn(row, column) ? [role.drawn] : []
          }),
        ),
      ),
    )
  const edges = {
    left: wallsIn((_, column) => sizes.some(({ across }) => across[0] === column)),
    right: wallsIn((_, column) => sizes.some(({ across }) => across.at(-1) === column)),
    top: wallsIn((row) => sizes.some(({ down }) => down[0] === row)),
    bottom: wallsIn((row) => sizes.some(({ down }) => down.at(-1) === row)),
  }
  knownEdges.set(plan, edges)
  return edges
}
