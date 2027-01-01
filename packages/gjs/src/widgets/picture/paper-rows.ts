import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { Picture } from '@pixelrpg/drawing'
import { gettext as _ } from 'gettext'

import { signalsOf } from '../../utils/discard.ts'
import { PictureRow } from './picture-row.ts'
import type { TileCount } from './small-picture.ts'

/** What a paper is called in the row, see `PaperStart`. */
export interface PaperName {
  readonly name?: string
  readonly step?: string
  readonly tiles?: TileCount
}

export interface PaperRowsSignals extends Gtk.Box.SignalSignatures {
  /** Somebody goes to this paper. */
  chosen: (at: number) => void
}

/** So many have room for words beside them in a large window, in two groups. */
export const MOST_WITH_WORDS = 6

interface Shown {
  readonly picture: Picture
  readonly below: Picture | null
  readonly guide: Picture | null
}

/**
 * The papers of a page, one small picture beside the other. Those of a figure
 * stand in two groups: the side one sees it from, and its steps there.
 */
export class PaperRows extends Gtk.Box {
  private readonly _sides = new PictureRow({ hexpand: true })
  private readonly _steps = new PictureRow({ hexpand: true, visible: false })
  private _papers: readonly PaperName[] = []
  /** The papers of each side, by their number. */
  private _bySide: readonly (readonly number[])[] = []
  private readonly _shown: Shown[] = []
  private _at = 0
  private _isNamesOnly = false
  private _hasRoom = false

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgPaperRows',
        Properties: {
          // Where every pixel of width belongs to the picture itself. Two groups are pictures alone there.
          'names-only': GObject.ParamSpec.boolean('names-only', null, null, GObject.ParamFlags.READWRITE, false),
          // Where two groups have room for words beside their pictures.
          'has-room': GObject.ParamSpec.boolean('has-room', null, null, GObject.ParamFlags.READWRITE, false),
        },
        Signals: { chosen: { param_types: [GObject.TYPE_INT] } },
      },
      PaperRows,
    )
  }

  declare connect: GObject.SignalMethods<this, PaperRowsSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, PaperRowsSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, PaperRowsSignals>['emit']

  constructor(params: Partial<Gtk.Box.ConstructorProps> = {}) {
    // Two groups that touch would look like one.
    super({ spacing: 6, cssClasses: ['drawing-papers'], ...params })
    this.append(this._sides)
    this.append(this._steps)
    const signals = signalsOf(this)
    signals.connect(this._sides, 'chosen', (_r: PictureRow, side: number) => {
      const papers = this._bySide[side]
      if (!papers || papers.includes(this._at)) return
      const step = this._sideNow.indexOf(this._at)
      this.emit('chosen', papers[Math.min(step, papers.length - 1)])
    })
    signals.connect(this._steps, 'chosen', (_r: PictureRow, step: number) => {
      const at = this._sideNow[step]
      if (at !== undefined && at !== this._at) this.emit('chosen', at)
    })
  }

  get namesOnly(): boolean {
    return this._isNamesOnly ?? false
  }

  set namesOnly(isNamesOnly: boolean) {
    if (this._isNamesOnly === isNamesOnly) return
    this._isNamesOnly = isNamesOnly
    this._showWords()
    this.notify('names-only')
  }

  get hasRoom(): boolean {
    return this._hasRoom ?? false
  }

  set hasRoom(hasRoom: boolean) {
    if (this._hasRoom === hasRoom) return
    this._hasRoom = hasRoom
    this._showWords()
    this.notify('has-room')
  }

  setPapers(papers: readonly PaperName[]): void {
    this._papers = papers
    const names = [...new Set(papers.map(({ name }) => name))]
    this._bySide = this._hasSteps
      ? names.map((name) => papers.flatMap((paper, at) => (paper.name === name ? [at] : [])))
      : papers.map((_paper, at) => [at])
    this._sides.setPictures(this._bySide.map(([at]) => ({ name: papers[at].name ?? '', tiles: papers[at].tiles })))
    this._sides.set_visible(this._bySide.length > 1)
    this._fillSteps()
    this._showWords()
  }

  /** What a screen reader says of the paper somebody went to. */
  nameAt(at: number): string {
    const { name, step } = this._papers[at] ?? {}
    return [name, step].filter(Boolean).join(', ')
  }

  setPicture(at: number, picture: Picture, below: Picture | null, guide: Picture | null): void {
    this._shown[at] = { picture, below, guide }
    const side = this._bySide.findIndex(([first]) => first === at)
    if (side >= 0) this._sides.setPicture(side, picture, below, guide)
    const step = this._sideNow.indexOf(at)
    if (this._hasSteps && step >= 0) this._steps.setPicture(step, picture, below, guide)
  }

  setActive(at: number): void {
    const isOtherSide = !this._sideNow.includes(at)
    this._at = at
    this._sides.setActive(this._bySide.indexOf(this._sideNow))
    if (isOtherSide) this._fillSteps()
    else if (this._hasSteps) this._steps.setActive(this._sideNow.indexOf(at))
  }

  private get _hasSteps(): boolean {
    return this._papers.some(({ step }) => step)
  }

  private get _sideNow(): readonly number[] {
    return this._bySide.find((papers) => papers.includes(this._at)) ?? []
  }

  private _fillSteps(): void {
    const papers = this._sideNow
    this._steps.set_visible(this._hasSteps && papers.length > 1)
    if (!this._hasSteps) return
    this._steps.setPictures(papers.map((at) => ({ name: this._papers[at].step ?? '' })))
    papers.forEach((at, step) => {
      const shown = this._shown[at]
      if (shown) this._steps.setPicture(step, shown.picture, shown.below, shown.guide)
    })
    this._steps.setActive(papers.indexOf(this._at))
  }

  private _showWords(): void {
    const count = this._bySide.length + Math.max(0, ...this._bySide.map((papers) => papers.length))
    for (const row of [this._sides, this._steps]) {
      row.namesOnly = this._isNamesOnly && !this._hasSteps
      row.picturesOnly = this._hasSteps && !(this._hasRoom && count <= MOST_WITH_WORDS)
    }
    if (!this._hasSteps) return
    // Translators: a screen reader says it of the choice between a figure seen from the front, the side and the back.
    this._sides.label = _('Where the figure looks')
    // Translators: a screen reader says it of the choice between a figure that stands and its steps.
    this._steps.label = _('Standing or walking')
  }
}

GObject.type_ensure(PaperRows.$gtype)
