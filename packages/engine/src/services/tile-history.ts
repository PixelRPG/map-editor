import type { TileSprite } from './map-editor-shadow.service.ts'
import { parseShadowCoordKey, shadowCoordKey } from './map-editor-shadow.service.ts'
import type { MapData } from '../types/data/index.ts'
import { type Lay, layOf, type NewGround } from './new-ground.ts'

export type Sprites = readonly TileSprite[]

/** What one edit put on a cell. */
export interface Mark {
  readonly edit: string
  readonly sprites: Sprites
  /** `false` while the edit is undone here. */
  isOn: boolean
}

export interface HistoryCell {
  /** What lay there before all marks. Absent while that is not known: what the cell or its layer comes back with. */
  ground?: Sprites
  /** Oldest first, in the order the host has them in. */
  marks: Mark[]
}

/**
 * New ground that a map got at once, on cells somebody painted and on others. An edit
 * done again on cells it never had is there once more for these: other new ground may
 * have come to them in between, which it lies on top of.
 */
export interface Cover {
  readonly edit: string
  readonly ground: NewGround
  /** The cells, by whether the ground counts there. */
  readonly cells: ReadonlyMap<string, boolean>
  readonly lay: Lay
}

/** Where new ground goes among the others when nothing is known of it yet; on top without a word. */
export interface GroundPlace {
  /** Below these edits. */
  readonly below?: ReadonlySet<string>
}

type Place = { readonly x: number; readonly y: number }

/** All that a history knows, see `tile-history-copy.ts`. */
export interface HistoryState {
  readonly layers: ReadonlyMap<string, ReadonlyMap<string, HistoryCell>>
  /** The edits somebody may still undo or do again. */
  readonly open: ReadonlySet<string>
  readonly covers: readonly Cover[]
}

/** How some new ground lay at a moment, see {@link TileHistory.putBack}. */
export interface GroundState {
  readonly marks: ReadonlyMap<object, boolean>
  readonly cells: ReadonlyMap<string, boolean> | undefined
}

export interface CellAddress {
  readonly layerId: string
  readonly tileX: number
  readonly tileY: number
}

/** A cell an edit writes. */
export interface EditedCell extends CellAddress {
  readonly sprites: Sprites
  /** What to take for the ground if nothing is known of the cell yet. */
  readonly ground: Sprites | undefined
}

/**
 * Who painted what on the cells of one map, over what was there before.
 *
 * A cell shows the topmost edit that is not undone, or its ground. So an undo
 * takes away one edit wherever it lies, and never puts an old tile back: once
 * everybody has undone everything the ground is left, in whatever order they
 * did it. Only the person who made an edit switches it off and on, so these
 * switches need no order between two people. Where a new edit lies among the
 * others does: the host's order counts (`below`).
 */
export class TileHistory {
  private readonly layers = new Map<string, Map<string, HistoryCell>>()
  /** The edits somebody may still undo or do again, each with its cells. */
  private readonly edits = new Map<string, readonly HistoryCell[]>()
  /** Those of them that are new ground, see {@link cover}. In the order of the host, like marks. */
  private covers: Cover[] = []
  /** Edits made here that the host has not put in its order yet, see {@link awaitOrder}. */
  private unordered: ReadonlySet<string> = new Set()
  /** Those of them that are given up already. */
  private readonly givenUp = new Set<string>()
  /** The edits there were before {@link takeOver}. */
  private readonly lost = new Set<string>()

  /** For who joins; to be read at once. */
  get state(): HistoryState {
    return { layers: this.layers, open: new Set(this.edits.keys()), covers: this.covers }
  }

  /**
   * Know what another history knows, and nothing else: the map came as a copy.
   * An edit known only here is lost with that, see {@link isLost}.
   */
  takeOver({ layers, open, covers }: HistoryState = { layers: new Map(), open: new Set(), covers: [] }): void {
    for (const edit of this.edits.keys()) this.lost.add(edit)
    this.edits.clear()
    this.layers.clear()
    const cells = new Map<string, HistoryCell[]>([...open].map((edit) => [edit, []]))
    for (const [layerId, known] of layers) {
      this.layers.set(layerId, new Map(known))
      for (const cell of known.values()) for (const { edit } of cell.marks) cells.get(edit)?.push(cell)
    }
    for (const [edit, its] of cells) this.edits.set(edit, its)
    this.covers = [...covers]
  }

  /** Put an edit on its cells, on top, or below the edits named in `below`. Doing it twice is the same as once. */
  record(edit: string, cells: readonly EditedCell[], below: ReadonlySet<string> = new Set()): void {
    if (this.edits.has(edit)) {
      this.switch(edit, cells, true)
      return
    }
    const written = cells.map(({ sprites, ground, ...address }) => {
      const cell = this.cellAt(address, ground)
      const at = cell.marks.findIndex((mark) => below.has(mark.edit))
      cell.marks.splice(at < 0 ? cell.marks.length : at, 0, { edit, sprites, isOn: true })
      return cell
    })
    this.edits.set(edit, written)
  }

  /** It was on this map, which was then replaced by a copy without it: an undo would bring back tiles from before. */
  isLost(edit: string): boolean {
    return this.lost.has(edit) && !this.knows(edit)
  }

  /** Whether somebody may still undo this edit, or do it again. */
  knows(edit: string): boolean {
    return this.edits.has(edit)
  }

  /** Undo (`false`) an edit on these cells, or do it again. */
  switch(edit: string, cells: readonly CellAddress[], isOn: boolean): void {
    for (const address of cells) {
      const mark = this.markOf(edit, address)
      if (mark) mark.isOn = isOn
    }
  }

  /**
   * New ground on `places`, which are new on the map or are so again. It is
   * switched on where it lies already, and laid on top of the rest. On a cell nobody
   * painted yet it lies below whatever comes there later: every side has it in
   * the same place then, whenever that side heard of the cell.
   */
  cover(edit: string, places: readonly Place[], ground: NewGround, { below = new Set() }: GroundPlace = {}): void {
    const known = this.edits.get(edit) ?? []
    this.switchGround(edit, places, true)
    const lay = this.layGround(edit, places, ground, below)
    const cells = this.paintedAt(places).filter((address) => !this.markOf(edit, address))
    this.edits.delete(edit)
    this.record(
      edit,
      cells.map((address) => ({ ...address, sprites: lay(address), ground: undefined })),
      below,
    )
    const now = this.edits.get(edit)
    this.edits.set(edit, [...known, ...(now ?? [])])
  }

  /** Undo new ground on these places. One that it never came to is none of its own, and is to know nothing of it. */
  uncover(edit: string, places: readonly Place[]): void {
    this.switchGround(edit, places, false)
  }

  /** As if this new ground had never been laid. */
  takeOff(edit: string): void {
    this.putBack(edit, { marks: new Map(), cells: undefined })
  }

  private switchGround(edit: string, places: readonly Place[], isOn: boolean): void {
    const wanted = new Set(places.map(({ x, y }) => shadowCoordKey(x, y)))
    this.covers = this.covers.map((cover) => {
      if (cover.edit !== edit) return cover
      return { ...cover, cells: new Map([...cover.cells].map(([key, was]) => [key, wanted.has(key) ? isOn : was])) }
    })
    this.switch(edit, this.paintedAt(places), isOn)
  }

  /** On those of `places` where it never lay, above all other new ground but `below`. */
  private layGround(
    edit: string,
    places: readonly Place[],
    ground: NewGround,
    below: ReadonlySet<string>,
  ): Cover['lay'] {
    const lay = layOf(ground)
    const known = this.groundCells(edit)
    const fresh = places.map(({ x, y }) => shadowCoordKey(x, y)).filter((key) => !known?.has(key))
    if (fresh.length > 0) {
      const next = this.covers.findIndex((other) => below.has(other.edit))
      const cover: Cover = { edit, cells: new Map(fresh.map((key) => [key, true])), ground, lay }
      this.covers.splice(next < 0 ? this.covers.length : next, 0, cover)
    }
    return lay
  }

  /** All the cells new ground came to, and whether it counts there. */
  private groundCells(edit: string): ReadonlyMap<string, boolean> | undefined {
    const its = this.covers.filter((cover) => cover.edit === edit)
    return its.length > 0 ? new Map(its.flatMap(({ cells }) => [...cells])) : undefined
  }

  /** How new ground lies now, for {@link putBack}. */
  groundState(edit: string): GroundState {
    const marks = new Map<object, boolean>()
    for (const [, cell] of this.allCells()) {
      const mark = cell.marks.find((candidate) => candidate.edit === edit)
      if (mark) marks.set(cell, mark.isOn)
    }
    return { marks, cells: this.groundCells(edit) }
  }

  /**
   * Let new ground lie as it did. It goes from cells it came to since, to come
   * on top there again. It stays on those that it had and that nobody had
   * painted then.
   */
  putBack(edit: string, { marks, cells }: GroundState): void {
    for (const [key, cell] of this.allCells()) {
      const isOn = marks.get(cell) ?? cells?.get(key)
      if (isOn === undefined) cell.marks = cell.marks.filter((mark) => mark.edit !== edit)
      for (const mark of cell.marks) if (mark.edit === edit && isOn !== undefined) mark.isOn = isOn
    }
    this.covers = this.covers.flatMap((cover) => {
      if (cover.edit !== edit) return cover
      const lay = new Map(
        [...cover.cells.keys()].flatMap((key) => (cells?.has(key) ? [[key, cells.get(key) === true]] : [])),
      )
      return lay.size > 0 ? { ...cover, cells: lay } : []
    })
  }

  /** What the cell shows, or would without the edit `without`; `undefined` when nothing is known of it. */
  shown(address: CellAddress, without?: string): Sprites | undefined {
    const cell = this.find(address)
    return cell && (cell.marks.findLast(({ isOn, edit }) => isOn && edit !== without)?.sprites ?? cell.ground)
  }

  /** What lay on the cell before anybody painted it, or `undefined` while that is not known. */
  groundOf(address: CellAddress): Sprites | undefined {
    return this.find(address)?.ground
  }

  /** The cell or its layer came back with these sprites. What lies under new ground is not among them. */
  setMissingGround(address: CellAddress, sprites: Sprites): void {
    const cell = this.find(address)
    const isCovered = cell?.marks.some(({ edit, isOn }) => isOn && this.covers.some((cover) => cover.edit === edit))
    if (cell && !isCovered) cell.ground ??= sprites
  }

  /**
   * These edits stay as they are for good. An undone one is forgotten, and so
   * is one that is covered for good. An edit somebody can still do again keeps
   * its place even there: the others may not have heard yet who is gone, and
   * where it lies must not depend on that. One that waits for the host's order
   * waits with this too.
   */
  settle(edits: Iterable<string>): void {
    const touched = new Set<HistoryCell>()
    const [waiting, ready] = [new Set<string>(), new Set<string>()]
    for (const name of edits) (this.unordered.has(name) ? waiting : ready).add(name)
    for (const name of waiting) this.givenUp.add(name)
    for (const name of [...ready].flatMap((edit) => [edit, undoNameOf(edit)])) {
      for (const cell of this.edits.get(name) ?? []) touched.add(cell)
      this.edits.delete(name)
    }
    // Ground that stays hides what is older, also on a cell somebody paints only later.
    const oldest = this.covers.findIndex(({ edit }) => this.knows(edit))
    this.covers = this.covers.filter(({ edit }, at) => this.knows(edit) || (oldest >= 0 && at > oldest))
    for (const cell of touched) {
      const floor = cell.marks.findLastIndex(({ isOn, edit }) => isOn && !this.knows(edit))
      cell.marks = cell.marks.filter(({ isOn, edit }, at) => this.knows(edit) || (isOn && at >= floor))
    }
  }

  /**
   * All the edits made here that the host has not put in its order yet. What an
   * edit of a friend changes below them can change what they do: the undo of a
   * new size leaves an edge alone that has moved. So none is settled before.
   */
  awaitOrder(edits: ReadonlySet<string>): void {
    this.unordered = edits
    const ready = [...this.givenUp].filter((name) => !edits.has(name))
    for (const name of ready) this.givenUp.delete(name)
    if (ready.length > 0) this.settle(ready)
  }

  /** The cells of a layer that somebody painted. */
  cellsOf(layerId: string): CellAddress[] {
    return [...(this.layers.get(layerId)?.keys() ?? [])].map((key) => ({ layerId, ...parseShadowCoordKey(key) }))
  }

  /** The layers somebody painted on, also those that are not on the map now. A new layer must not get such an id. */
  layerIds(): string[] {
    return [...this.layers.keys()]
  }

  private paintedAt(places: readonly Place[]): CellAddress[] {
    const wanted = new Set(places.map(({ x, y }) => shadowCoordKey(x, y)))
    const isWanted = ({ tileX, tileY }: CellAddress) => wanted.has(shadowCoordKey(tileX, tileY))
    return this.layerIds().flatMap((layerId) => this.cellsOf(layerId).filter(isWanted))
  }

  private allCells(): [string, HistoryCell][] {
    return [...this.layers.values()].flatMap((cells) => [...cells])
  }

  private markOf(edit: string, address: CellAddress): Mark | undefined {
    return this.find(address)?.marks.find((mark) => mark.edit === edit)
  }

  private mark(cell: HistoryCell, mark: Mark): void {
    cell.marks.push(mark)
    const known = this.edits.get(mark.edit)
    if (known) this.edits.set(mark.edit, [...known, cell])
  }

  private find({ layerId, tileX, tileY }: CellAddress): HistoryCell | undefined {
    return this.layers.get(layerId)?.get(shadowCoordKey(tileX, tileY))
  }

  private cellAt(address: CellAddress, ground: Sprites | undefined): HistoryCell {
    const { layerId, tileX, tileY } = address
    const cells = this.layers.get(layerId) ?? new Map<string, HistoryCell>()
    this.layers.set(layerId, cells)
    const key = shadowCoordKey(tileX, tileY)
    const known = cells.get(key)
    if (known) return known
    // What is under new ground only a cut can say that took it. Undone, that ground hides nothing any more.
    const cell: HistoryCell = {
      ground: this.covers.some(({ cells }) => cells.get(key)) ? undefined : ground,
      marks: [],
    }
    cells.set(key, cell)
    for (const { edit, cells: covered, lay } of this.covers) {
      const isOn = covered.get(key)
      if (isOn || (isOn === false && this.knows(edit))) this.mark(cell, { edit, sprites: lay(address), isOn })
    }
    return cell
  }
}

const histories = new WeakMap<MapData, TileHistory>()

/** The history of a map. It belongs to the map's data, so it is the same with and without an engine. */
export function tileHistoryOf(map: MapData): TileHistory {
  const history = histories.get(map) ?? new TileHistory()
  histories.set(map, history)
  return history
}

/** Two apps never give two edits one name. */
const OWN = `${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 6)}-`
let made = 0
const names = new WeakMap<object, string>()

/** The name of the edit a command stands for, the same on every side and after every undo. */
export function editNameOf(command: object): string {
  const name = names.get(command) ?? `${OWN}${(made++).toString(36)}`
  names.set(command, name)
  return name
}

/** What the undo of a new size lays on cells is an edit of its own. It is given up with the size. */
export function undoNameOf(edit: string): string {
  return `${edit}~`
}

/** `command` is a part or a copy of the edit called `name`. */
export function nameEdit(command: object, name: string): void {
  names.set(command, name)
}
