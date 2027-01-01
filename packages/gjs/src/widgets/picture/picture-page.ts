import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gio from '@girs/gio-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import {
  changeBetween,
  clipped,
  type Colour,
  type ColourRamp,
  colourAt,
  colourOfRgba,
  type DrawingSteps,
  type Meant,
  DrawingTool,
  emptyPicture,
  isFull,
  PartInHand,
  type Picture,
  type PictureInGame,
  type Place,
  placesReached,
  putTogether,
  RAMP_LENGTH,
  rampAround,
  Shape,
  shapeMeant,
  shapePlaces,
  type Size,
  Strokes,
  StrokesInGame,
} from '@pixelrpg/drawing'
import { gettext as _ } from 'gettext'

import { wholeSubtitle } from '../../utils/whole-title.ts'
import { discardWhenClosed, signalsOf } from '../../utils/discard.ts'
import type { CoachStore } from '../common/coach-marks.ts'
import { CleanShape } from './clean-shape.ts'
import { ColourRows, colourWords } from './colour-rows.ts'
import { EarlierBeside, type EarlierHost, type EarlierSource } from './earlier-beside.ts'
import { EarlierRow } from './earlier-row.ts'
import { AvatarStack } from '../editor/roster-chip.ts'
import { FriendsHere, type FriendsSource } from './friends-here.ts'
import { type GameAround, InGameView } from './in-game-view.ts'
import { MovesButton, type MovesHost } from './moves-button.ts'
import { PartButtons } from './part-buttons.ts'
import Template from './picture-page.blp'
import { PaperRows } from './paper-rows.ts'
import type { MovesInGame } from './picture-moves.ts'
import { FAINT_GUIDE, PixelCanvas } from './pixel-canvas.ts'
import { ProposalBeside, type ProposalHost, type ProposalSource } from './proposal-beside.ts'
import { ProposalCard } from './proposal-card.ts'
import { iconOfShape, nameOfShape, ShapeChoice } from './shape-choice.ts'
import { OwnStepsRow } from './own-steps-row.ts'
import { StepsBeside, type StepsOnPage } from './steps-beside.ts'
import { type ReadWalk, WalkButton } from './walk-button.ts'

GObject.type_ensure(PixelCanvas.$gtype)
GObject.type_ensure(PartButtons.$gtype)
GObject.type_ensure(ColourRows.$gtype)
GObject.type_ensure(InGameView.$gtype)
GObject.type_ensure(PaperRows.$gtype)
GObject.type_ensure(OwnStepsRow.$gtype)
GObject.type_ensure(WalkButton.$gtype)
GObject.type_ensure(MovesButton.$gtype)
GObject.type_ensure(ProposalCard.$gtype)
GObject.type_ensure(EarlierRow.$gtype)
GObject.type_ensure(AvatarStack.$gtype)

/** One picture to draw, as large as the page says. */
export interface PaperStart {
  /** What it shows, "Front". Seen when there are several. */
  readonly name?: string
  /** Which of the pictures with that name, "Step 1": then the names are one group and these another. The one before it lies faintly below. */
  readonly step?: string
  /** So many times as large as the page says. Then the row of pictures is a choice of sizes, in little drawings alone. */
  readonly tiles?: { readonly columns: number; readonly rows: number }
  /** Lies faintly below, to draw along it. Never part of the picture. */
  readonly below?: Picture | null
  /** Lies faintly on the paper, and in the small picture while nothing is drawn; never in the game: something to go by. */
  readonly guide?: Picture | null
  /** To go on with; empty without it. */
  readonly start?: Picture | null
  /** What somebody drew the last time and did not get to finish. One with `inGame` has it already. */
  readonly unfinished?: Picture | null
  /** A picture that is in the game already: each stroke goes there at once, and `start` is what it is now. */
  readonly inGame?: PictureInGame
  /** The walk this picture is one of, as it is now: it plays in the view of the game. The same one for all of its pictures. */
  readonly walk?: ReadWalk
  /** How it moves by itself in the game, for a picture that can. */
  readonly moves?: MovesInGame
  /** The steps somebody draws for it, for the one picture of a page. */
  readonly steps?: StepsOnPage
  /** Asked after each stroke: one line about it, if there is something to say. It stays until the next one. */
  remark?(): string | null
}

/** What the page is opened with. */
export interface PicturePageStart {
  /** How large each picture is, or a tile of it. */
  readonly size: Size
  /** Whose pictures they will be, in the words of the game. */
  readonly name?: string
  /** One line below the name, in place of what the page is: where the picture is seen. */
  readonly note?: string
  /** One at least. */
  readonly papers: readonly PaperStart[]
  /** The colours to choose from, see `rampsOf`. */
  readonly ramps: readonly ColourRamp[]
  readonly around: GameAround
  /** What the assistant proposes for the pictures. */
  readonly proposal?: ProposalSource
  /** How the pictures used to be, for those that are in the game. */
  readonly earlier?: EarlierSource
  /** Who else is at these pictures, in a game several build together. */
  readonly friends?: FriendsSource
  /** What this person was told already; without it nothing is told. */
  readonly tips?: CoachStore
}

export interface PicturePageSignals extends Adw.Bin.SignalSignatures {
  /** A stroke was done, or taken back. */
  drawn: () => void
  /** Somebody says it is finished. */
  done: () => void
}

interface Paper {
  readonly strokes: DrawingSteps
  readonly start: Picture
  /** Lies faintly on the canvas alone: what one draws along, or what was there before it was rubbed out. */
  readonly behind: Picture | null
  readonly guide: Picture | null
  /** The picture before it in the same walk, faintly on the canvas as it is now. */
  readonly before: DrawingSteps | null
  remark(): string | null
  readonly walk: ReadWalk | null
  readonly moves: MovesInGame | null
  /** What it is worn on, in the game too. */
  readonly below: Picture | null
  /** One line for whoever has not drawn on it yet. */
  hint: string | null
  /** The line is for empty paper, and a step can fill by itself. */
  readonly isInvitation: boolean
}

/** The tools by their key, the same ones as on a map. */
const TOOL_KEYS: Readonly<Record<string, DrawingTool>> = {
  b: DrawingTool.Pencil,
  e: DrawingTool.Eraser,
  g: DrawingTool.Fill,
  i: DrawingTool.Pick,
  u: DrawingTool.Shape,
  v: DrawingTool.Select,
}

/** They go from one end to another. */
const SPANNING: ReadonlySet<DrawingTool> = new Set([DrawingTool.Shape, DrawingTool.Select])

const SHAPES = Object.values(Shape)

/** That a resting hand makes a stroke clean, in the list of what somebody was told. */
const CLEAN_TIP = 'clean-shape'

const FORWARD = Gtk.DirectionType.TAB_FORWARD

/** The game's red, neither dark nor light: something one sees on the paper at once. */
const FIRST_COLOUR = { ramp: 0, shade: 2 }

/**
 * Where one draws a picture of the game: the picture large, how it looks in the
 * game, the tools and the colours. It knows no project. What is drawn is in
 * {@link changedPictures}, and `drawn` says each time that the one on the page changed.
 * Several that belong together stand in a row, each with steps of its own to take back.
 */
export class PicturePage extends Adw.Bin {
  declare _page_title: Adw.WindowTitle
  declare _canvas: PixelCanvas
  declare _hint: Gtk.Label
  declare _part_buttons: PartButtons
  declare _in_game: InGameView
  declare _walk_button: WalkButton
  declare _moves_button: MovesButton
  declare _near_colours: ColourRows
  declare _all_colours: ColourRows
  declare _all_colours_button: Gtk.Button
  declare _pencil_button: Gtk.ToggleButton
  declare _shapes_button: Gtk.ToggleButton
  declare _shapes_icon: Gtk.Image
  declare _eraser_button: Gtk.ToggleButton
  declare _fill_button: Gtk.ToggleButton
  declare _pick_button: Gtk.ToggleButton
  declare _select_button: Gtk.ToggleButton
  declare _mirror_button: Gtk.ToggleButton
  declare _picture_row: PaperRows
  declare _own_steps: OwnStepsRow
  declare _proposal_card: ProposalCard
  declare _proposal_place: Adw.Bin
  declare _earlier_row: EarlierRow
  declare _earlier_button: Gtk.ToggleButton
  declare _dock: Gtk.Box
  declare _friend_discs: AvatarStack
  declare _low_friend_discs: AvatarStack
  declare _tools: Gtk.Box
  declare _low_title: Gtk.Label
  declare _low_note: Gtk.Label

  private readonly _papers: readonly Paper[]
  private readonly _tile: Size
  private _at = 0
  private _ramps: readonly ColourRamp[]
  private _ramp: ColourRamp
  /** The one that stands in the row of the phone. */
  private _near: ColourRamp | null = null
  private _colour: Colour
  private _colourBefore: Colour
  private _tool = DrawingTool.Pencil
  /** What the hand holds again after it picked a colour. */
  private _toolBefore = DrawingTool.Pencil
  private _last: Place | null = null
  private _isMirrored = false
  private _shape = Shape.Line
  /** Where the shape in progress began. It is only shown until the hand goes up. */
  private _anchor: Place | null = null
  /** What a rough stroke became, while the hand is still down. */
  private _clean: CleanShape | null = null
  private readonly _tips: CoachStore | null
  private readonly _part = new PartInHand(() => this._strokes)
  private readonly _proposal: ProposalBeside | null = null
  private readonly _earlier: EarlierBeside | null = null
  private readonly _friends: FriendsHere | null = null
  private readonly _steps: StepsBeside | null = null
  private readonly _shapeChoice = new ShapeChoice()
  private readonly _movesHost: MovesHost
  private readonly _actions = new Gio.SimpleActionGroup()

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgPicturePage',
        Template,
        InternalChildren: [
          'page_title',
          'canvas',
          'hint',
          'part_buttons',
          'in_game',
          'walk_button',
          'moves_button',
          'near_colours',
          'all_colours',
          'all_colours_button',
          'pencil_button',
          'shapes_button',
          'shapes_icon',
          'eraser_button',
          'fill_button',
          'pick_button',
          'select_button',
          'mirror_button',
          ...['picture_row', 'own_steps'],
          ...['proposal_card', 'proposal_place', 'earlier_row', 'earlier_button', 'dock', 'friend_discs'],
          'tools',
          'low_title',
          'low_friend_discs',
          'low_note',
        ],
        Signals: { drawn: {}, done: {} },
      },
      PicturePage,
    )
  }

  declare connect: GObject.SignalMethods<this, PicturePageSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, PicturePageSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, PicturePageSignals>['emit']

  constructor({ size, name, note, papers, ramps, around, proposal, earlier, friends, tips }: PicturePageStart) {
    super()
    this._tips = tips ?? null
    if (papers.some(({ start }) => start)) this._page_title.set_title(_('Picture'))
    if (name) {
      this._page_title.set_subtitle(this._page_title.get_title())
      this._page_title.set_title(name)
    }
    if (note) this._page_title.set_subtitle(note)
    wholeSubtitle(this._page_title)
    this._low_note.set_visible(!!note)
    this._papers = papers.reduce<Paper[]>((all, paper, at) => {
      const isStep = !!paper.step && at > 0 && papers[at - 1].name === paper.name
      return [...all, paperOf(paper, size, isStep ? all[at - 1].strokes : null)]
    }, [])
    this._tile = size
    this._ramps = ramps
    this._ramp = ramps[FIRST_COLOUR.ramp]
    this._colour = this._ramp.colours[FIRST_COLOUR.shade]
    this._colourBefore = ramps.at(-1)?.colours[0] ?? this._colour
    this._in_game.setAround(around)
    this._movesHost = this._hostMoves(around)
    this._in_game.update_property([Gtk.AccessibleProperty.LABEL], [_('How it looks in the game')])
    this._fillRow(papers)
    this._addActions()
    this._listen()
    this._showColours()
    if (proposal) this._proposal = this._besidePicture(proposal, papers)
    if (earlier) this._earlier = this._usedToBe(earlier, papers)
    const [{ steps }] = papers
    if (steps && papers.length === 1) this._steps = this._ownSteps(steps)
    const discs = [this._friend_discs, this._low_friend_discs]
    const friendsHost = {
      signals: signalsOf(this),
      canvas: this._canvas,
      discs,
      at: () => this._at,
      step: () => this._steps?.id ?? null,
      markSteps: (colours: ReadonlyMap<string | null, readonly string[]>) => this._steps?.setMarks(colours),
      picture: () => this.picture,
      inHand: () => inHandOf(this._strokes),
      showAgain: () => this._showCanvas(),
    }
    if (friends) this._friends = new FriendsHere(friendsHost, friends)
    // Of a figure it may change only the back, and nobody would look for it there.
    const at = this._proposal?.firstAt ?? 0
    if (at > 0) this.goTo(at)
    else this._showPaper()
  }

  /** The picture on the page. */
  get picture(): Picture {
    return this._strokes.picture
  }

  /** Which one of the pictures is on the page. */
  get at(): number {
    return this._at
  }

  /** `null` for each that is as it was at the beginning. One that was wiped is an empty picture. */
  get changedPictures(): ReadonlyArray<Picture | null> {
    return this._papers.map(({ start, strokes: { picture } }) => (isOther(start, picture) ? picture : null))
  }

  get title(): string {
    return this._page_title.get_title()
  }

  get isClear(): boolean {
    return this._strokes.isClear
  }

  get canvas(): PixelCanvas {
    return this._canvas
  }

  private get _paper(): Paper {
    return this._papers[this._at]
  }

  /** What a stroke goes to: the picture itself, or one of the steps somebody draws for it. */
  private get _strokes(): DrawingSteps {
    return this._steps?.strokes ?? this._paper.strokes
  }

  private _addActions(): void {
    const add = (name: string, run: () => void) => {
      const action = new Gio.SimpleAction({ name })
      signalsOf(this).connect(action, 'activate', run)
      this._actions.add_action(action)
    }
    add('undo', () => this._undo())
    add('redo', () => this._redo())
    add('clear', () => this._clear())
    add('done', () => this.emit('done'))
    add('copy-part', () => this._copyPart())
    add('clear-part', () => this._clearPart())
    add('own-colour', () => this._askOwnColour())
    this.insert_action_group('picture', this._actions)
    signalsOf(this).onEnd(() => this.insert_action_group('picture', null))
  }

  private _listen(): void {
    const signals = signalsOf(this)
    const canvas = this._canvas
    signals.connect(canvas, 'stroke-began', (_c: PixelCanvas, column: number, row: number) =>
      this._begin({ row, column }),
    )
    signals.connect(canvas, 'stroke-moved', (_c: PixelCanvas, column: number, row: number) =>
      this._move({ row, column }),
    )
    signals.connect(canvas, 'stroke-ended', () => this._end())
    signals.connect(canvas, 'stroke-dropped', () => this._drop())
    signals.connect(canvas, 'hand-rested', () => this._makeClean())
    signals.connect(canvas, 'frame-pushed', (_c: PixelCanvas, columns: number, rows: number) =>
      this._push(rows, columns),
    )
    signals.connect(canvas, 'even-changed', () => this._showShape())
    signals.connect(canvas, 'colour-picked', (_c: PixelCanvas, column: number, row: number) =>
      this._pick({ row, column }),
    )
    signals.connect(canvas, 'cursor-moved', (_c: PixelCanvas, column: number, row: number) =>
      this._say({ row, column }),
    )
    // As on a map: two fingers take back, three do it again.
    signals.connect(canvas, 'fingers-tapped', (_c: PixelCanvas, fingers: number) =>
      fingers === 2 ? this._undo() : this._redo(),
    )
    for (const [tool, button] of this._toolButtons) {
      signals.connect(button, 'toggled', () => {
        if (button.get_active()) this._takeTool(tool)
      })
    }
    // On a phone on its side the row of steps takes the place of the name, as the pictures of a figure do.
    signals.connect(this._own_steps, 'notify::visible', () =>
      this._low_title.set_visible(!this._own_steps.get_visible()),
    )
    signals.connect(this._picture_row, 'chosen', (_r: PaperRows, at: number) => this.goTo(at))
    signals.connect(canvas, 'spot-changed', () => this._part_buttons.standAt(canvas.frameSpot, canvas))
    signals.connect(this._mirror_button, 'toggled', () => this._onMirror())
    this._listenToShapes()
    for (const rows of [this._near_colours, this._all_colours]) {
      signals.connect(rows, 'colour-chosen', (_r: ColourRows, colour: Colour) => this._takeColour(colour))
    }
    signals.connect(this._all_colours_button, 'clicked', () => this._presentColours())
    this._listenToKeys()
  }

  /** With a part in the hand it mirrors that part and stays the switch it was. */
  private _onMirror(): void {
    const isOn = this._mirror_button.get_active()
    if (isOn === this._isMirrored) return
    if (this._part.frame) {
      this._mirror_button.set_active(this._isMirrored)
      this._canvas.finish()
      this._part.mirror()
      this._showPicture()
      return
    }
    this._isMirrored = isOn
    this._canvas.setMirrored(isOn)
    this._showShape()
  }

  private _listenToShapes(): void {
    const signals = signalsOf(this)
    signals.onEnd(() => this._shapeChoice.unparent())
    signals.connect(this._shapes_button, 'clicked', () => {
      const isColumn = this._tools.get_orientation() === Gtk.Orientation.VERTICAL
      this._shapeChoice.open(this._shapes_button, this._shape, isColumn ? Gtk.PositionType.RIGHT : Gtk.PositionType.TOP)
    })
    signals.connect(this._shapeChoice, 'chosen', (_c: ShapeChoice, shape: Shape) => {
      this._takeShape(shape)
      this._canvas.grab_focus()
    })
  }

  private get _toolButtons(): ReadonlyArray<readonly [DrawingTool, Gtk.ToggleButton]> {
    return [
      [DrawingTool.Pencil, this._pencil_button],
      [DrawingTool.Shape, this._shapes_button],
      [DrawingTool.Eraser, this._eraser_button],
      [DrawingTool.Fill, this._fill_button],
      [DrawingTool.Pick, this._pick_button],
      [DrawingTool.Select, this._select_button],
    ]
  }

  private _besidePicture(source: ProposalSource, papers: readonly PaperStart[]): ProposalBeside {
    const card = this._proposal_card
    signalsOf(this).connect(card, 'notify::visible', () => this._makeRoom())
    return new ProposalBeside(card, source, this._host(papers))
  }

  private _usedToBe(source: EarlierSource, papers: readonly PaperStart[]): EarlierBeside {
    const button = this._earlier_button
    signalsOf(this).connect(button, 'toggled', () => {
      if (button.get_active()) this._earlier?.open()
      else this._earlier?.close()
    })
    return new EarlierBeside(this._earlier_row, source, this._host(papers))
  }

  private _ownSteps(source: StepsOnPage): StepsBeside {
    return new StepsBeside(this._own_steps, source, {
      below: () => this._paper.below,
      finish: () => this.finish(),
      letGo: () => {
        this._last = this._anchor = null
        this._part.letGo()
      },
      wentTo: (name) => this._onStep(name),
      stepDone: () => this._afterStep(true, true),
    })
  }

  /** What the assistant proposes and how it used to be are about the picture itself. */
  private _onStep(name: string): void {
    if (this._steps?.id) {
      this._earlier?.close()
      this._proposal?.putAway()
    }
    this._proposal_place.set_visible(!this._steps?.id)
    this._makeRoom()
    this._dropHint()
    this._showBehind()
    this._friends?.paperChanged()
    this._showPicture()
    this._canvas.announce(name, Gtk.AccessibleAnnouncementPriority.MEDIUM)
  }

  /** From the choice how the picture moves. */
  private _drawSteps(): void {
    if (!this._steps?.begin()) return
    this._tell(_('Tap a step once more to move it or delete it.'))
    this._canvas.grab_focus()
  }

  /** One thing at a time beside the picture. */
  private _onEarlier(isOpen: boolean): void {
    if (isOpen) {
      this._steps?.goTo(0)
      this._proposal?.putAway()
    }
    this._earlier_button.set_active(isOpen)
    this._proposal_place.set_visible(!isOpen && !this._steps?.id)
    this._dock.set_visible(!isOpen)
    this._makeRoom()
    if (!isOpen) this._canvas.grab_focus()
  }

  private _makeRoom(): void {
    const hasProposal = this._proposal_place.get_visible() && this._proposal_card.get_visible()
    this._canvas.setBeside(hasProposal || this._earlier_button.get_active())
  }

  /** The page for what stands beside the picture. */
  private _host(papers: readonly PaperStart[]): ProposalHost & EarlierHost {
    return {
      pictures: () => this._papers.map(({ strokes }) => strokes.picture),
      at: () => this._at,
      names: papers.map(({ name }) => name ?? ''),
      below: () => this._paper.below,
      part: () => {
        const { frame } = this._part
        return frame && clipped(frame, this.picture)
      },
      finish: () => this.finish(),
      finishStroke: () => this._canvas.finish(),
      put: (picture) => this._strokes.put(picture),
      readAgain: () => this.readAgain(),
      stepDone: () => {
        this._afterStep(true)
        this._canvas.grab_focus()
      },
      showPicture: () => {
        this._showPicture()
        this._walk_button.readAgain()
      },
      putAll: (pictures) => this._putAll(pictures),
      goTo: (at) => this.goTo(at),
      offer: () => this._earlier_button.set_visible(true),
      opened: (isOpen) => this._onEarlier(isOpen),
    }
  }

  private _putAll(pictures: readonly Picture[]): boolean {
    const all = this._papers.map(({ strokes }) => strokes)
    const own = all.filter((strokes) => strokes instanceof Strokes)
    // Those in the game have their steps there, and whoever proposes for several of them takes them there.
    return own.length === all.length ? putTogether(own, pictures) : this._strokes.put(pictures[this._at])
  }

  // ── several pictures ──────────────────────────────────────

  private _fillRow(papers: readonly PaperStart[]): void {
    const isOne = papers.length < 2
    this._picture_row.set_visible(!isOne)
    this._low_title.set_visible(isOne)
    if (isOne) return
    this._picture_row.setPapers(papers)
    this._showAllSmall()
  }

  private _showAllSmall(): void {
    for (const at of this._papers.keys()) this._showSmall(at)
  }

  private _showSmall(at: number): void {
    const { strokes, below, guide } = this._papers[at]
    this._picture_row.setPicture(at, strokes.picture, below, guide)
  }

  /** Somebody else drew on one that is in the game. */
  readAgain(): void {
    this._readPapers()
    this._steps?.readAgain()
    this._showAllSmall()
    this._showBehind()
    this._showMovement()
    this._proposal?.pictureChanged()
    this._earlier?.pictureChanged()
    this._showPicture()
  }

  private _readPapers(): void {
    for (const { strokes } of this._papers) if (strokes instanceof StrokesInGame) strokes.readAgain()
  }

  /** What is still being drawn is a stroke like any other, also when somebody leaves in the middle of it. */
  finish(): void {
    this._canvas.finish()
    this._putDown()
  }

  vfunc_unmap(): void {
    this.finish()
    super.vfunc_unmap()
  }

  /** Put another of the pictures on the page. */
  goTo(at: number): void {
    if (at === this._at || !this._papers[at]) return
    // A stroke belongs to the picture it began on.
    this.finish()
    this._at = at
    this._picture_row.setActive(at)
    this._showPaper()
  }

  private _goBy(step: number): boolean {
    if (this._steps?.areThere) return this._steps.goBy(step)
    const at = this._at + step
    if (!this._papers[at]) return false
    this.goTo(at)
    this._canvas.announce(this._picture_row.nameAt(at), Gtk.AccessibleAnnouncementPriority.MEDIUM)
    return true
  }

  private _showPaper(): void {
    const { below, hint, isInvitation, strokes } = this._paper
    this._showBehind()
    this._in_game.setBelow(below)
    this._friends?.paperChanged()
    // What it began as decides: a hole on the way would make the view jump.
    this._in_game.setGround(this._isGround)
    this._moves_button.setMoves(this._paper.moves, this._movesHost)
    this._showMovement()
    this._proposal?.pictureChanged()
    this._earlier?.pictureChanged()
    // A proposal beside empty paper is invitation enough.
    const isInvited = strokes.isClear && !this._proposal_card.get_visible()
    this._hint.set_label(hint ?? '')
    this._hint.set_visible(!!hint && (!isInvitation || isInvited))
    this._showPicture()
  }

  private get _isGround(): boolean {
    const { start, walk } = this._paper
    return !walk && isFull(start)
  }

  /** In the view of the game: a figure walks, and a picture moves as it does there. */
  private _showMovement(): void {
    this._moves_button.readAgain()
    this._walk_button.setWalk(this._paper.walk ?? this._moves_button.walk, this._in_game)
    this._walk_button.readAgain()
  }

  private _hostMoves(around: GameAround): MovesHost {
    return {
      around,
      picture: () => this._paper.strokes.picture,
      shown: () => this._shown,
      isGround: () => this._isGround && !around.isPiece,
      begin: () => {
        this.finish()
        this._putAway()
      },
      changed: () => this.readAgain(),
      canDrawSteps: () => !!this._steps && !this._steps.areThere,
      drawSteps: () => this._drawSteps(),
    }
  }

  private _showBehind(): void {
    const { before, behind, guide } = this._paper
    const step = this._steps?.before
    if (step) this._canvas.setBelow(step)
    else if (before && !before.isClear) this._canvas.setBelow(before.picture)
    else if (guide) this._canvas.setBelow(guide, FAINT_GUIDE)
    else this._canvas.setBelow(behind)
  }

  private _dropHint(): void {
    this._paper.hint = null
    this._hint.set_visible(false)
  }

  // ── drawing ───────────────────────────────────────────────

  private _begin(place: Place): void {
    // Nobody draws on what is only shown: the first touch puts one's own picture back.
    if (this._putAway()) return
    this._last = place
    if (this._tool === DrawingTool.Select) {
      this._part.begin(place)
      return
    }
    // Who draws on needs the tools again.
    this._earlier?.close()
    if (this._tool === DrawingTool.Pick) {
      this._pick(place)
      this._takeTool(this._toolBefore)
      this._last = null
      return
    }
    if (this._tool === DrawingTool.Shape) {
      this._anchor = place
      this._dropHint()
      this._showShape()
      return
    }
    this._reach(place, place)
    // One pour is enough: the hand that slips a little pours nowhere else.
    if (this._tool === DrawingTool.Fill) this._last = null
  }

  /** What is only shown goes from the paper. Answers whether something was. */
  private _putAway(): boolean {
    return this._proposal?.putAway() || this._earlier?.putAway() || false
  }

  private _move(place: Place): void {
    const last = this._last
    if (!last) return
    this._last = place
    if (this._clean) {
      // Also of the same place it has to know: from there the hand pulls.
      this._clean.pull(place)
      this._showShape()
      return
    }
    if (last.row === place.row && last.column === place.column) return
    if (this._tool === DrawingTool.Select) this._afterStep(this._part.move(place))
    else if (this._anchor) this._showShape()
    else this._reach(last, place)
  }

  /** The shape as it would be now, in place of the one a moment ago. */
  private _showShape(): void {
    const { _anchor: from, _last: to, _clean: clean } = this
    const move = clean?.move ?? (from && to && { from, to })
    if (!move) return
    const way = { isMirrored: this._isMirrored, isEven: this._canvas.isEven || clean?.isEven }
    const places = shapePlaces(clean?.shape ?? this._shape, this.picture, move, way)
    this._strokes.drop()
    this._strokes.paint(places, this._colour)
    this._showPicture()
  }

  /** The hand rests: a rough stroke becomes what it looks like, and nothing where that is not sure. */
  private _makeClean(): void {
    if (this._tool !== DrawingTool.Pencil || !this._last) return
    const meant = shapeMeant(this._canvas.handWay, this._canvas.zoom)
    if (!meant) return
    this._clean = new CleanShape(meant, this._shape, this._last)
    this._canvas.holdHand()
    // So Shift and Escape do what they do with a shape.
    this._canvas.setSpans(true)
    this._tips?.markSeen(CLEAN_TIP)
    this._showShape()
  }

  private _reach(from: Place, to: Place): void {
    const places = placesReached(this._tool, this.picture, { from, to }, this._isMirrored)
    this._strokes.paint(places, this._tool === DrawingTool.Eraser ? null : this._colour)
    this._dropHint()
    this._showPicture()
  }

  private _end(): void {
    const meant = this._couldBeClean()
    this._letGo()
    // A part that was moved is no step before it is put down.
    this._afterStep(this._tool === DrawingTool.Select ? this._part.end() : this._strokes.end())
    if (meant) this._tellOfClean(meant)
  }

  private _letGo(): void {
    this._last = this._anchor = this._clean = null
    this._canvas.setSpans(SPANNING.has(this._tool))
  }

  /** What the stroke would have become, for somebody who does not know of it yet. */
  private _couldBeClean(): Meant | null {
    const isRough = this._tool === DrawingTool.Pencil && this._last && !this._clean
    if (!isRough || !this._tips || this._tips.isSeen(CLEAN_TIP)) return null
    return shapeMeant(this._canvas.handWay, this._canvas.zoom)
  }

  private _tellOfClean({ shape }: Meant): void {
    // What was said about the stroke itself comes first. There will be another one.
    if (this._hint.get_visible()) return
    this._tips?.markSeen(CLEAN_TIP)
    this._tell(
      shape === Shape.Circle
        ? _('Hold still at the end for a moment, and it gets round.')
        : _('Hold still at the end for a moment, and it gets straight.'),
    )
  }

  private _drop(): void {
    this._letGo()
    if (this._tool === DrawingTool.Select) this._part.drop()
    else this._strokes.drop()
    this._showPicture()
  }

  private _push(rows: number, columns: number): void {
    this._putAway()
    this._part.push(rows, columns)
    this._showPicture()
    const frame = this._part.frame
    if (frame) this._say({ row: Math.max(0, frame.row), column: Math.max(0, frame.column) })
  }

  /** Answers whether there was a part in the hand. */
  private _putDown(): boolean {
    if (!this._part.frame) return false
    this._afterStep(this._part.putDown())
    return true
  }

  private _clearPart(): boolean {
    this._canvas.finish()
    if (!this._part.frame) return false
    this._afterStep(this._part.clear())
    this._canvas.grab_focus()
    return true
  }

  /** GTK loses the way from the canvas once the page took another layout. From the buttons on it knows it. */
  private _goToPartButtons(): boolean {
    return this._canvas.is_focus() && this._part_buttons.get_visible() && this._part_buttons.child_focus(FORWARD)
  }

  /** The copy is in the hand, so the keys move it at once. */
  private _copyPart(): boolean {
    this._canvas.finish()
    if (!this._part.frame) return false
    this._afterStep(this._part.copy(this._tile))
    this._canvas.grab_focus()
    return true
  }

  private _undo(): void {
    this.finish()
    this._afterStep(this._strokes.undo(), true)
  }

  private _redo(): void {
    this.finish()
    this._afterStep(this._strokes.redo(), true)
  }

  private _clear(): void {
    this.finish()
    this._afterStep(this._strokes.put(this._beginning))
  }

  /** Where one starts over: an empty picture, and for a step the picture it is one of. */
  private get _beginning(): Picture {
    return this._steps?.strokes ? this._paper.strokes.picture : emptyPicture(this.picture)
  }

  /** `isForAll`: the step may have changed the other pictures, too. */
  private _afterStep(isDone: boolean, isForAll = false): void {
    if (isDone && this._steps) {
      // A stroke on the picture is in its steps as well, and what was taken back may have been one of them.
      this._readPapers()
      this._steps.readAgain()
      this._showBehind()
    }
    this._showPicture()
    if (!isDone) return
    this._dropHint()
    if (isForAll) this._showAllSmall()
    else this._showSmall(this._at)
    this._showMovement()
    this._proposal?.pictureChanged()
    this._earlier?.pictureChanged()
    this._remark()
    this.emit('drawn')
  }

  /** Said once and calmly, where the invitation of an empty picture stands. */
  private _remark(): void {
    const remark = this._paper.remark()
    if (remark) this._tell(remark)
  }

  private _tell(line: string): void {
    this._hint.set_label(line)
    this._hint.set_visible(true)
    this._canvas.announce(line, Gtk.AccessibleAnnouncementPriority.MEDIUM)
  }

  /** What only lies over the picture: a proposal, or how it used to be. */
  private get _shown(): Picture | null {
    return this._proposal?.seen ?? this._earlier?.seen ?? null
  }

  /** What the friends are at lies on the paper alone: the picture has it when their hand goes up. */
  private _showCanvas(): void {
    this._canvas.setPicture(this._shown ?? this._friends?.over(this.picture) ?? this.picture)
  }

  private _showPicture(): void {
    const seen = this._shown ?? this.picture
    this._friends?.tellStroke()
    this._showCanvas()
    this._canvas.setFrame(this._part.frame)
    this._nameMirror()
    this._in_game.setPicture(seen)
    this._proposal?.partChanged()
    this._earlier?.partChanged()
    this._setEnabled('undo', this._strokes.canUndo)
    this._setEnabled('redo', this._strokes.canRedo)
    this._setEnabled('clear', this._steps?.strokes ? isOther(this.picture, this._beginning) : !this.isClear)
  }

  private _nameMirror(): void {
    const name = this._part.frame ? _('Mirror the part') : _('Both sides at once')
    if (this._mirror_button.get_tooltip_text() === name) return
    this._mirror_button.set_tooltip_text(name)
    this._mirror_button.update_property([Gtk.AccessibleProperty.LABEL], [name])
  }

  private _setEnabled(name: string, isEnabled: boolean): void {
    const action = this._actions.lookup_action(name)
    if (action instanceof Gio.SimpleAction) action.set_enabled(isEnabled)
  }

  /** For a screen reader: where the keys are, and what is there. */
  private _say({ row, column }: Place): void {
    const colour = colourAt(this.picture, column, row)
    // Translators: what a screen reader says for one pixel of a picture: %1$s is its row, %2$s its column, %3$s its colour.
    const words = _('Row %1$s, column %2$s: %3$s')
      .replace('%1$s', String(row + 1))
      .replace('%2$s', String(column + 1))
      .replace('%3$s', () => (colour ? this._wordsOf(colour) : _('nothing drawn')))
    this._canvas.announce(words, Gtk.AccessibleAnnouncementPriority.MEDIUM)
  }

  private _wordsOf(colour: Colour): string {
    const ramp = this._ramps.find(({ colours }) => colours.includes(colour)) ?? { ...rampAround(colour), colours: [] }
    return colourWords(ramp, colour)
  }

  // ── tools and colours ─────────────────────────────────────

  private _takeTool(tool: DrawingTool): void {
    if ((this._anchor || this._clean || this._part.frame) && tool !== this._tool) this.finish()
    if (this._tool !== tool && this._tool !== DrawingTool.Pick) this._toolBefore = this._tool
    this._tool = tool
    // Rubbing out and filling take their time, and mean no other colour.
    this._canvas.setTakesColour(tool === DrawingTool.Pencil)
    this._canvas.setSpans(SPANNING.has(tool))
    if (tool === DrawingTool.Shape) this._shapes_icon.set_from_icon_name(iconOfShape(this._shape))
    this._toolButtons.find(([one]) => one === tool)?.[1].set_active(true)
  }

  private _takeShape(shape: Shape): void {
    this._shape = shape
    this._takeTool(DrawingTool.Shape)
    this._shapes_button.update_property([Gtk.AccessibleProperty.DESCRIPTION], [nameOfShape(shape)])
    this._showShape()
  }

  /** The key takes the shape that was in hand the last time, and pressed again the next one. */
  private _goShape(): void {
    const next = SHAPES[(SHAPES.indexOf(this._shape) + 1) % SHAPES.length]
    this._takeShape(this._tool === DrawingTool.Shape ? next : this._shape)
    this._canvas.announce(nameOfShape(this._shape), Gtk.AccessibleAnnouncementPriority.MEDIUM)
  }

  private _pick({ row, column }: Place): void {
    const { width, height } = this.picture
    const isInside = row >= 0 && column >= 0 && row < height && column < width
    const colour = isInside ? colourAt(this.picture, column, row) : null
    if (colour) this._takeColour(colour)
  }

  /** `colour` is in hand now. The rubber is put down for it: nobody chooses a colour to rub out with. */
  private _takeColour(colour: Colour): void {
    if (colour !== this._colour) this._colourBefore = this._colour
    this._colour = colour
    if (!this._ramp.colours.includes(colour)) {
      this._ramp = this._ramps.find(({ colours }) => colours.includes(colour)) ?? this._addRamp(colour)
    }
    if (this._tool === DrawingTool.Eraser) this._takeTool(DrawingTool.Pencil)
    this._showColours()
    this._showShape()
  }

  /** A colour from nowhere stands first, with a few shades of it. */
  private _addRamp(colour: Colour): ColourRamp {
    const ramp = rampAround(colour)
    this._ramps = [ramp, ...this._ramps]
    return ramp
  }

  private _showColours(): void {
    if (this._near !== this._ramp) {
      this._near = this._ramp
      this._near_colours.setRamps([this._ramp], this._colour)
    }
    this._near_colours.setChosen(this._colour)
    this._all_colours.setRamps(this._ramps, this._colour)
  }

  private _presentColours(): void {
    const dialog = discardWhenClosed(new Adw.Dialog({ title: _('Colours'), contentWidth: 360 }))
    const rows = new ColourRows()
    rows.setRamps(this._ramps, this._colour)
    signalsOf(rows).connect(rows, 'colour-chosen', (_r: ColourRows, colour: Colour) => {
      this._takeColour(colour)
      dialog.close()
    })
    const own = new Gtk.Button({ label: _('Colour of your own…'), heightRequest: 44 })
    signalsOf(own).connect(own, 'clicked', () => {
      dialog.close()
      this._askOwnColour()
    })
    const box = new Gtk.Box({
      orientation: Gtk.Orientation.VERTICAL,
      spacing: 12,
      marginStart: 12,
      marginEnd: 12,
      marginBottom: 12,
    })
    box.append(rows)
    box.append(own)
    const view = new Adw.ToolbarView({
      content: new Gtk.ScrolledWindow({
        child: box,
        hscrollbarPolicy: Gtk.PolicyType.NEVER,
        propagateNaturalHeight: true,
      }),
    })
    view.add_top_bar(new Adw.HeaderBar())
    dialog.set_child(view)
    dialog.present(this)
  }

  private _askOwnColour(): void {
    const root = this.get_root()
    if (!(root instanceof Gtk.Window)) return
    const now = new Gdk.RGBA()
    now.parse(this._colour)
    const chooser = new Gtk.ColorDialog({ title: _('Colour of your own'), withAlpha: false, modal: true })
    chooser.choose_rgba(root, now, null, (_source, result) => {
      let chosen: Gdk.RGBA | null = null
      try {
        chosen = chooser.choose_rgba_finish(result)
      } catch {
        // Closed without choosing.
      }
      if (chosen && this.get_root()) this._takeColour(colourOf(chosen))
    })
  }

  // ── keys ──────────────────────────────────────────────────

  private _listenToKeys(): void {
    const keys = new Gtk.EventControllerKey()
    signalsOf(this).connect(keys, 'key-pressed', (_k: unknown, key: number, _code: number, held: Gdk.ModifierType) =>
      this._onKey(key, held),
    )
    this.add_controller(keys)
  }

  private _onKey(key: number, held: Gdk.ModifierType): boolean {
    if (held & (Gdk.ModifierType.ALT_MASK | Gdk.ModifierType.SUPER_MASK)) return false
    const name = Gdk.keyval_name(Gdk.keyval_to_lower(key)) ?? ''
    if (held & Gdk.ModifierType.CONTROL_MASK) return this._onChord(name, (held & Gdk.ModifierType.SHIFT_MASK) !== 0)
    const tool = TOOL_KEYS[name]
    if (tool === DrawingTool.Shape) this._goShape()
    else if (tool) this._takeTool(tool)
    else if (name === 'Escape') return this._putDown() || (this._earlier?.close() ?? false)
    else if (name === 'space' || name === 'Return' || name === 'KP_Enter') return this._putDown()
    else if (name === 'Tab') return this._goToPartButtons()
    else if (name === 'Delete' || name === 'KP_Delete' || name === 'BackSpace') return this._clearPart()
    else if (name === 'm') this._mirror_button.set_active(!this._mirror_button.get_active())
    else if (name === 'Page_Up') return this._goBy(-1)
    else if (name === 'Page_Down') return this._goBy(1)
    else if (name === 'x') this._takeColour(this._colourBefore)
    else if (name === 'comma') this._goShade(-1)
    else if (name === 'period') this._goShade(1)
    else if (name === 'plus' || name === 'equal' || name === 'KP_Add') this._canvas.zoomBy(1)
    else if (name === 'minus' || name === 'KP_Subtract') this._canvas.zoomBy(-1)
    else if (name === '0' || name === 'KP_0') this._canvas.zoomToAll()
    else return this._takeShade(Number(name.replace('KP_', '')) - 1)
    return true
  }

  private _onChord(name: string, isShifted: boolean): boolean {
    if (name === 'd') return this._copyPart()
    if (name !== 'z' && name !== 'y') return false
    if (name === 'y' || isShifted) this._redo()
    else this._undo()
    return true
  }

  private _goShade(by: number): void {
    const at = this._ramp.colours.indexOf(this._colour) + by
    this._takeShade(Math.min(RAMP_LENGTH - 1, Math.max(0, at)))
  }

  private _takeShade(at: number): boolean {
    const colour = this._ramp.colours[at]
    if (!colour) return false
    this._takeColour(colour)
    return true
  }
}

const isOther = (one: Picture, other: Picture): boolean => changeBetween(one, other).cells.length > 0

const inHandOf = (strokes: DrawingSteps) => (strokes instanceof StrokesInGame ? strokes.inHand : NO_CELLS)
const NO_CELLS: StrokesInGame['inHand'] = new Map()

function paperOf(
  { below = null, guide = null, start = null, unfinished, inGame, tiles, walk, moves, remark = () => null }: PaperStart,
  tile: Size,
  before: DrawingSteps | null,
): Paper {
  const { columns, rows } = tiles ?? { columns: 1, rows: 1 }
  const beginning = start ?? emptyPicture({ width: tile.width * columns, height: tile.height * rows })
  const strokes = inGame ? new StrokesInGame(inGame, beginning) : new Strokes(beginning)
  if (strokes instanceof StrokesInGame) strokes.readAgain()
  const isGoingOn = !!unfinished && (!!inGame || strokes.put(unfinished))
  const invitation = start ? null : _('Just start drawing.')
  const behind = below ?? start
  return {
    strokes,
    start: beginning,
    behind,
    guide,
    before,
    remark,
    walk: walk ?? null,
    moves: moves ?? null,
    below,
    isInvitation: !isGoingOn,
    hint: isGoingOn ? _('This is what you drew last time.') : invitation,
  }
}

function colourOf({ red, green, blue }: Gdk.RGBA): Colour {
  return colourOfRgba([Math.round(red * 255), Math.round(green * 255), Math.round(blue * 255), 255])
}
