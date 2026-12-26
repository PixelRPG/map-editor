import type { TileSprite } from './map-editor-shadow.service.ts'
import { parseShadowCoordKey, shadowCoordKey } from './map-editor-shadow.service.ts'
import type { MapData } from '../types/data/index.ts'

type Sprites = readonly TileSprite[]

/** What one edit put on a cell. */
interface Mark {
  readonly edit: string
  readonly sprites: Sprites
  /** `false` while the edit is undone here. */
  isOn: boolean
}

interface Cell {
  /** What lay there before all marks. Absent while that is not known: what the cell or its layer comes back with. */
  ground?: Sprites
  /** Oldest first, in the order the host has them in. */
  marks: Mark[]
}

/** New ground that a map got at once, on cells somebody painted and on others. */
interface Cover {
  readonly edit: string
  /** The cells, by whether the ground counts there. */
  readonly cells: ReadonlyMap<string, boolean>
  readonly lay: Lay
  /** See {@link GroundPlace}. */
  readonly old?: number
}

/** Where new ground goes among the others when nothing is known of it yet; on top without a word. */
export interface GroundPlace {
  /** Below these edits. */
  readonly below?: ReadonlySet<string>
  /** It is older than the copy of the map that is here, and so lies below all that is known: its number at the host. */
  readonly old?: number
}

/** What new ground puts on a cell. */
type Lay = (address: CellAddress) => Sprites

type Place = { readonly x: number; readonly y: number }

interface Edit {
  /** Counts up with every edit that is recorded. */
  readonly at: number
  readonly cells: readonly Cell[]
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
  private readonly layers = new Map<string, Map<string, Cell>>()
  /** The edits somebody may still undo or do again. */
  private readonly edits = new Map<string, Edit>()
  /** Those of them that are new ground, see {@link cover}. In the order of the host, like marks. */
  private covers: Cover[] = []
  /** Edits made here that the host has not put in its order yet, see {@link awaitOrder}. */
  private unordered: ReadonlySet<string> = new Set()
  /** Those of them that are given up already. */
  private readonly givenUp = new Set<string>()
  private count = 0
  /** The copy of the map that each friend got holds all edits below this number. */
  private readonly copies = new Map<string, number>()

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
    this.edits.set(edit, { at: this.count++, cells: written })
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
   * switched on where it lies already, and laid on the rest. On a cell nobody
   * painted yet it lies below whatever comes there later: every side has it in
   * the same place then, whenever that side heard of the cell.
   */
  cover(edit: string, places: readonly Place[], lay: Lay, { below = new Set(), old }: GroundPlace = {}): void {
    const known = this.edits.get(edit)
    const { old: isOld } = this.switchGround(edit, places, lay, { isOn: true, below, old })
    if (isOld !== undefined) return
    const cells = this.paintedAt(places).filter((address) => !this.markOf(edit, address))
    this.edits.delete(edit)
    this.record(
      edit,
      cells.map((address) => ({ ...address, sprites: lay(address), ground: undefined })),
      below,
    )
    const now = this.edits.get(edit)
    if (known && now) this.edits.set(edit, { at: known.at, cells: [...known.cells, ...now.cells] })
  }

  /** Undo new ground on these places. */
  uncover(edit: string, places: readonly Place[], lay: Lay, { old = -1 }: GroundPlace = {}): void {
    this.switchGround(edit, places, lay, { isOn: false, old })
  }

  /** The number of an edit, for a friend whose copy of the map is newer; else `undefined`. */
  oldIn(copy: string, edit: string): number | undefined {
    const at = this.edits.get(edit)?.at
    return at !== undefined && !this.isShared(edit, copy) ? at : undefined
  }

  /** As if this new ground had never been laid. */
  takeOff(edit: string): void {
    this.putBack(edit, { marks: new Map(), cells: undefined })
  }

  private switchGround(
    edit: string,
    places: readonly Place[],
    lay: Lay,
    { isOn, below = new Set(), old }: GroundPlace & { isOn: boolean },
  ): Cover {
    const at = this.covers.findIndex((cover) => cover.edit === edit)
    const cells = new Map(this.covers[at]?.cells)
    for (const { x, y } of places) cells.set(shadowCoordKey(x, y), isOn)
    const cover: Cover = { edit, cells, lay, old: at < 0 ? old : this.covers[at].old }
    if (at >= 0) this.covers[at] = cover
    else {
      const next = this.covers.findIndex((other) =>
        old === undefined ? below.has(other.edit) : other.old === undefined || other.old > old,
      )
      this.covers.splice(next < 0 ? this.covers.length : next, 0, cover)
    }
    if (cover.old !== undefined) this.layOld(cover, places)
    this.switch(edit, this.paintedAt(places), isOn)
    return cover
  }

  /** Put ground that is older than the copy here on the cells known since, below all that is new there. */
  private layOld({ edit, lay }: Cover, places: readonly Place[]): void {
    if (!this.knows(edit)) this.edits.set(edit, { at: -1, cells: [] })
    const at = this.covers.findIndex((cover) => cover.edit === edit)
    const older = new Set(this.covers.slice(0, at).map((cover) => cover.edit))
    for (const address of this.paintedAt(places)) {
      const cell = this.find(address)
      if (!cell || this.markOf(edit, address)) continue
      const next = cell.marks.findIndex((mark) => !older.has(mark.edit))
      this.mark(cell, { edit, sprites: lay(address), isOn: false }, next < 0 ? cell.marks.length : next)
      // It was this that the copy had there.
      cell.ground = undefined
    }
  }

  /** How new ground lies now, for {@link putBack}. */
  groundState(edit: string): GroundState {
    const marks = new Map<object, boolean>()
    for (const cell of this.allCells()) {
      const mark = cell.marks.find((candidate) => candidate.edit === edit)
      if (mark) marks.set(cell, mark.isOn)
    }
    return { marks, cells: this.covers.find((cover) => cover.edit === edit)?.cells }
  }

  /** Let new ground lie as it did. It goes from cells it came to since, to come on top there again. */
  putBack(edit: string, { marks, cells }: GroundState): void {
    for (const cell of this.allCells()) {
      const isOn = marks.get(cell)
      if (isOn === undefined) cell.marks = cell.marks.filter((mark) => mark.edit !== edit)
      for (const mark of cell.marks) if (mark.edit === edit && isOn !== undefined) mark.isOn = isOn
    }
    this.covers = this.covers.flatMap((cover) => (cover.edit !== edit ? cover : cells ? { ...cover, cells } : []))
  }

  /** What the cell shows, or would without the edit `without`; `undefined` when nothing is known of it. */
  shown(address: CellAddress, without?: string): Sprites | undefined {
    const cell = this.find(address)
    return cell && (cell.marks.findLast(({ isOn, edit }) => isOn && edit !== without)?.sprites ?? cell.ground)
  }

  /** Change what lies below all edits. Nothing to do for a cell nobody painted: its ground is what it shows. */
  setGround(address: CellAddress, sprites: Sprites): void {
    const cell = this.find(address)
    if (cell) cell.ground = sprites
  }

  /** The cell or its layer came back with these sprites. What lies under new ground is not among them. */
  setMissingGround(address: CellAddress, sprites: Sprites): void {
    const cell = this.find(address)
    const isCovered = cell?.marks.some(({ edit, isOn }) => isOn && this.covers.some((cover) => cover.edit === edit))
    if (cell && !isCovered) cell.ground ??= sprites
  }

  /** A friend gets a copy of the map as it is now, called `copy`. It does not say who painted what. */
  share(copy: string): void {
    this.copies.set(copy, this.count)
  }

  /** The friend with this copy is gone, and undoes none of their `edits` any more. */
  leave(copy: string, edits: ReadonlySet<string>): void {
    this.copies.delete(copy)
    this.settle([...this.edits.keys()].filter((name) => edits.has(name)))
  }

  /** Whether the friend with this copy heard of this edit by itself. */
  isShared(edit: string, copy: string): boolean {
    return (this.edits.get(edit)?.at ?? -1) >= (this.copies.get(copy) ?? 0)
  }

  /** What the edits that went into a friend's copy show there now: the ground of the friend's cell. */
  shownInCopy(address: CellAddress, copy: string): Sprites | undefined {
    const cell = this.find(address)
    return cell && (cell.marks.findLast(({ isOn, edit }) => isOn && !this.isShared(edit, copy))?.sprites ?? cell.ground)
  }

  /** From now on the history follows this cell, also one that is cut off. */
  follow(address: CellAddress): void {
    this.cellAt(address, undefined)
  }

  /**
   * These edits stay as they are for good. An undone one is forgotten, and so
   * is one that is covered for good. An edit somebody can still do again keeps
   * its place even there: the others may not have heard yet who is gone, and
   * where it lies must not depend on that. One that waits for the host's order
   * waits with this too.
   */
  settle(edits: Iterable<string>): void {
    const touched = new Set<Cell>()
    const [waiting, ready] = [new Set<string>(), new Set<string>()]
    for (const name of edits) (this.unordered.has(name) ? waiting : ready).add(name)
    for (const name of waiting) this.givenUp.add(name)
    for (const name of [...ready].flatMap((edit) => [edit, undoNameOf(edit)])) {
      for (const cell of this.edits.get(name)?.cells ?? []) touched.add(cell)
      this.edits.delete(name)
    }
    // Ground that stays hides what is older, also on a cell somebody paints only later.
    const oldest = this.covers.findIndex(({ edit }) => this.knows(edit))
    this.covers = this.covers.filter(({ edit }, at) => this.knows(edit) || (oldest >= 0 && at > oldest))
    for (const cell of touched) {
      // The ground is not replaced: the host may still change it, and it lies below.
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

  private allCells(): Cell[] {
    return [...this.layers.values()].flatMap((cells) => [...cells.values()])
  }

  private markOf(edit: string, address: CellAddress): Mark | undefined {
    return this.find(address)?.marks.find((mark) => mark.edit === edit)
  }

  private mark(cell: Cell, mark: Mark, at: number): void {
    cell.marks.splice(at, 0, mark)
    const known = this.edits.get(mark.edit)
    if (known) this.edits.set(mark.edit, { ...known, cells: [...known.cells, cell] })
  }

  private find({ layerId, tileX, tileY }: CellAddress): Cell | undefined {
    return this.layers.get(layerId)?.get(shadowCoordKey(tileX, tileY))
  }

  private cellAt(address: CellAddress, ground: Sprites | undefined): Cell {
    const { layerId, tileX, tileY } = address
    const cells = this.layers.get(layerId) ?? new Map<string, Cell>()
    this.layers.set(layerId, cells)
    const key = shadowCoordKey(tileX, tileY)
    const known = cells.get(key)
    if (known) return known
    // What was there before new ground came only a cut can say that took it.
    const cell: Cell = { ground: this.covers.some(({ cells }) => cells.has(key)) ? undefined : ground, marks: [] }
    cells.set(key, cell)
    for (const { edit, cells: covered, lay } of this.covers) {
      const isOn = covered.get(key)
      if (isOn || (isOn === false && this.knows(edit)))
        this.mark(cell, { edit, sprites: lay(address), isOn }, cell.marks.length)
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
