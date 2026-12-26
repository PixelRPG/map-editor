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
  /** What lay there before all marks. Absent while the layer is not on the map: what it comes back with. */
  ground?: Sprites
  /** Oldest first, in the order the host has them in. */
  marks: Mark[]
}

/** New ground that a map got where a cell had something before. */
export interface NewGround {
  readonly edit: string
  readonly sprites: Sprites
  readonly isOn: boolean
}

interface Edit {
  /** Counts up with every edit that is recorded. */
  readonly at: number
  readonly cells: readonly Cell[]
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
  /** Those of them that are new ground, see {@link cover}. */
  private readonly covers = new Set<string>()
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
      const mark = this.find(address)?.marks.find((candidate) => candidate.edit === edit)
      if (mark) mark.isOn = isOn
    }
  }

  /**
   * Like {@link record}, for an edit whose cells may be others each time it is
   * done: it is switched on where it lies already, and laid on the rest.
   */
  cover(edit: string, cells: readonly EditedCell[], below: ReadonlySet<string> = new Set()): void {
    this.covers.add(edit)
    const known = this.edits.get(edit)
    const added = cells.filter((address) => !this.find(address)?.marks.some((mark) => mark.edit === edit))
    if (known) {
      this.switch(edit, cells, true)
      this.edits.delete(edit)
    }
    this.record(edit, added, below)
    const now = this.edits.get(edit)
    if (known && now) this.edits.set(edit, { at: known.at, cells: [...known.cells, ...now.cells] })
  }

  /** The cells on which an edit counts now. */
  cellsWith(edit: string): CellAddress[] {
    if (!this.knows(edit)) return []
    const hasIt = (address: CellAddress) => this.find(address)?.marks.some((mark) => mark.edit === edit && mark.isOn)
    return this.layerIds().flatMap((layerId) => this.cellsOf(layerId).filter(hasIt))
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

  /** The layer came back with these sprites on a cell that was painted while it was away. */
  setMissingGround(address: CellAddress, sprites: Sprites): void {
    const cell = this.find(address)
    if (cell) cell.ground ??= sprites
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

  /** The new ground on a cell that is no part of a friend's copy, oldest first. */
  groundSince(address: CellAddress, copy: string): NewGround[] {
    const marks = this.find(address)?.marks ?? []
    return marks.filter(({ edit }) => this.covers.has(edit) && this.isShared(edit, copy)).map((mark) => ({ ...mark }))
  }

  /**
   * Put new ground on a cell where it is missing: nothing was known of the cell
   * when it came, so it lies below all that is.
   */
  addGround(address: CellAddress, grounds: readonly NewGround[]): void {
    const cell = this.cellAt(address, undefined)
    const missing = grounds.filter(({ edit }) => !cell.marks.some((mark) => mark.edit === edit))
    cell.marks.unshift(...missing.map((ground) => ({ ...ground })))
    for (const { edit } of missing) {
      const known = this.edits.get(edit)
      if (known) this.edits.set(edit, { ...known, cells: [...known.cells, cell] })
    }
  }

  /**
   * These edits stay as they are for good. An undone one is forgotten, and so
   * is one that is covered for good. An edit somebody can still do again keeps
   * its place even there: the others may not have heard yet who is gone, and
   * where it lies must not depend on that.
   */
  settle(edits: Iterable<string>): void {
    const touched = new Set<Cell>()
    for (const name of edits) {
      for (const cell of this.edits.get(name)?.cells ?? []) touched.add(cell)
      this.edits.delete(name)
    }
    for (const cell of touched) {
      // The ground is not replaced: the host may still change it, and it lies below.
      const floor = cell.marks.findLastIndex(({ isOn, edit }) => isOn && !this.knows(edit))
      cell.marks = cell.marks.filter(({ isOn, edit }, at) => this.knows(edit) || (isOn && at >= floor))
    }
  }

  /** The cells of a layer that somebody painted. */
  cellsOf(layerId: string): CellAddress[] {
    return [...(this.layers.get(layerId)?.keys() ?? [])].map((key) => ({ layerId, ...parseShadowCoordKey(key) }))
  }

  /** The layers somebody painted on, also those that are not on the map now. A new layer must not get such an id. */
  layerIds(): string[] {
    return [...this.layers.keys()]
  }

  private find({ layerId, tileX, tileY }: CellAddress): Cell | undefined {
    return this.layers.get(layerId)?.get(shadowCoordKey(tileX, tileY))
  }

  private cellAt(address: CellAddress, ground: Sprites | undefined): Cell {
    const { layerId, tileX, tileY } = address
    const cells = this.layers.get(layerId) ?? new Map<string, Cell>()
    this.layers.set(layerId, cells)
    const key = shadowCoordKey(tileX, tileY)
    const cell = cells.get(key) ?? { ground, marks: [] }
    cells.set(key, cell)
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

/** `command` is a part or a copy of the edit called `name`. */
export function nameEdit(command: object, name: string): void {
  names.set(command, name)
}
