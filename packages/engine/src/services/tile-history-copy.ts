import type { MapData, ZoneRun } from '../types/data/index.ts'
import type { TileSprite } from './map-editor-shadow.service.ts'
import { parseShadowCoordKey, shadowCoordKey } from './map-editor-shadow.service.ts'
import { layOf, type NewGround } from './new-ground.ts'
import {
  type Cover,
  type HistoryCell,
  type HistoryState,
  type Mark,
  type TileHistory,
  tileHistoryOf,
} from './tile-history.ts'
import { addCells } from './zone-cells.ts'

/**
 * Cells side by side with the same past:
 * `[row, first column, last column, ground, edit, stack, 1 | 0, edit, stack, 1 | 0, …]`.
 * `ground` and `stack` count in {@link TileHistoryCopy.stacks}, `edit` in
 * {@link TileHistoryCopy.edits}; the number says whether the edit counts.
 * `ground` is -1 where it is not known.
 */
export type PastRun = readonly number[]

/**
 * The history of a map as it travels to somebody who joins. An evening of
 * building is mostly strokes and fills, whose cells have the same past, so runs
 * make it small.
 */
export interface TileHistoryCopy {
  /** Each different pile of sprites once. */
  readonly stacks: readonly (readonly TileSprite[])[]
  readonly edits: readonly string[]
  /** So many of `edits`, from the first, can still be undone or done again. */
  readonly open: number
  readonly covers: readonly {
    readonly edit: number
    readonly ground: NewGround
    /** Where it counts, and where it is undone. */
    readonly on: readonly ZoneRun[]
    readonly off: readonly ZoneRun[]
  }[]
  readonly layers: readonly { readonly layerId: string; readonly runs: readonly PastRun[] }[]
}

/** Numbers things in the order they are first asked for. */
class Numbers<T> {
  readonly all: T[] = []
  private readonly known = new Map<string, number>()

  constructor(private readonly keyOf: (value: T) => string) {}

  of(value: T): number {
    const key = this.keyOf(value)
    const number = this.known.get(key) ?? this.all.push(value) - 1
    this.known.set(key, number)
    return number
  }
}

/** All that is known of the tiles of `map`, or `null` when nobody has painted. It is a copy of this moment. */
export function copyHistory(map: MapData): TileHistoryCopy | null {
  return packHistory(tileHistoryOf(map))
}

export function packHistory({ state }: TileHistory): TileHistoryCopy | null {
  const { layers, open, covers } = state
  if (layers.size + covers.length === 0) return null
  const stacks = new Numbers<readonly TileSprite[]>(JSON.stringify)
  const edits = new Numbers<string>(String)
  for (const edit of open) edits.of(edit)
  const places = covers.map(({ edit, ground, cells }) => ({
    edit: edits.of(edit),
    ground,
    on: runsWhere(cells, true),
    off: runsWhere(cells, false),
  }))
  const named = new Set(edits.all)
  // Nobody switches an edit again that stays for good, so its name can go.
  const pastOf = ({ ground, marks }: HistoryCell) => [
    ground ? stacks.of(ground) : -1,
    ...marks.flatMap(({ edit, sprites, isOn }) => [
      edits.of(named.has(edit) ? edit : ''),
      stacks.of(sprites),
      isOn ? 1 : 0,
    ]),
  ]
  return {
    layers: [...layers].map(([layerId, cells]) => ({ layerId, runs: runsOf(cells, pastOf) })),
    stacks: stacks.all,
    edits: edits.all,
    open: open.size,
    covers: places,
  }
}

function runsWhere(cells: ReadonlyMap<string, boolean>, isOn: boolean): ZoneRun[] {
  const wanted = [...cells].filter(([, on]) => on === isOn).map(([key]) => parseShadowCoordKey(key))
  return addCells(
    [],
    wanted.map(({ tileX, tileY }) => [tileY, tileX, tileX] as const),
  )
}

function runsOf(cells: ReadonlyMap<string, HistoryCell>, pastOf: (cell: HistoryCell) => number[]): PastRun[] {
  const sorted = [...cells]
    .map(([key, cell]) => ({ ...parseShadowCoordKey(key), past: pastOf(cell) }))
    .sort((a, b) => a.tileY - b.tileY || a.tileX - b.tileX)
  const runs: number[][] = []
  for (const { tileX, tileY, past } of sorted) {
    const last = runs.at(-1)
    const goesOn = last?.[0] === tileY && last[2] === tileX - 1 && last.length === past.length + 3
    if (last && goesOn && past.every((number, at) => number === last[at + 3])) last[2] = tileX
    else runs.push([tileY, tileX, tileX, ...past])
  }
  return runs
}

/** The other side of {@link packHistory}. `copy` has to be sound, see `historyCopyError`. */
export function unpackHistory({ stacks, edits, open, covers, layers }: TileHistoryCopy): HistoryState {
  return {
    open: new Set(edits.slice(0, open)),
    covers: covers.map(({ edit, ground, on, off }): Cover => {
      const cells = new Map([...cellsIn(on, true), ...cellsIn(off, false)])
      return { edit: edits[edit], ground, cells, lay: layOf(ground) }
    }),
    layers: new Map(
      layers.map(({ layerId, runs }) => [
        layerId,
        new Map(
          runs.flatMap(([row, first, last, ground, ...past]) =>
            [...columns(first, last)].map((x) => {
              const cell: HistoryCell = { ground: stacks[ground], marks: marksOf(past, stacks, edits) }
              return [shadowCoordKey(x, row), cell] as const
            }),
          ),
        ),
      ]),
    ),
  }
}

/** Anew for each cell: an undo writes into them. */
function marksOf(past: PastRun, stacks: TileHistoryCopy['stacks'], edits: TileHistoryCopy['edits']): Mark[] {
  return Array.from({ length: past.length / 3 }, (_, at) => ({
    edit: edits[past[3 * at]],
    sprites: stacks[past[3 * at + 1]],
    isOn: past[3 * at + 2] === 1,
  }))
}

function* columns(first: number, last: number): Generator<number> {
  for (let x = first; x <= last; x++) yield x
}

function cellsIn(runs: readonly ZoneRun[], isOn: boolean): [string, boolean][] {
  return runs.flatMap(([row, first, last]) =>
    [...columns(first, last)].map((x): [string, boolean] => [shadowCoordKey(x, row), isOn]),
  )
}
