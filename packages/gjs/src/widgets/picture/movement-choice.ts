import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { MOVING_SPEEDS, MOVING_WAYS, type MovingSpeed, type Picture, type WayToMove } from '@pixelrpg/drawing'
import { gettext as _, ngettext } from 'gettext'

import { clockNow, stepsClock } from '../../sprite/moving/clock.ts'
import { inTurn } from '../../sprite/moving/in-turn.ts'
import { whileSeen } from '../../sprite/moving/while-seen.ts'
import { signalsOf } from '../../utils/discard.ts'
import { appendCard } from '../../utils/flow-cards.ts'
import { fillPlaceholders } from '../../utils/placeholders.ts'
import { terrainLabel } from '../editor/terrain-label.ts'
import type { GameAround } from './in-game-view.ts'
import { MovingCard } from './moving-card.ts'
import { PieceOfGround } from './piece-of-ground.ts'
import {
  type ChosenMovement,
  type ChosenWay,
  forCard,
  type GroundOfPicture,
  type Moment,
  momentsOf,
  type MovesInGame,
  readyMoments,
  waysOf,
} from './picture-moves.ts'
import { keepWords } from './whole-words.ts'

/** So wide it is where there is room, on a small phone and beside a page. */
export const ROOM = 306
const MOST_PER_LINE = 3

export interface MovementChoiceStart {
  readonly picture: Picture
  readonly moves: MovesInGame
  readonly around: GameAround
  /** Whether the picture lies side by side with itself. */
  readonly isGround: boolean
  /** Whether somebody can begin to draw steps for it. */
  readonly canDrawSteps?: boolean
}

interface MovementChoiceSignals extends Gtk.Box.SignalSignatures {
  /** Another way or another speed. */
  chosen: () => void
  /** Somebody wants to draw the steps, beginning with what is chosen now. */
  'draw-steps': () => void
  /** What one chooses goes to the whole ground from now on, or to this picture alone. */
  'whole-ground': (isWhole: boolean) => void
}

interface Card {
  readonly button: Gtk.ToggleButton
  readonly view: MovingCard
  moments(speed: MovingSpeed): readonly Moment[]
  /** As they are shown now. */
  shown: readonly Moment[]
  /** What it shows while nothing moves. */
  still: Picture
}

/**
 * The ways a picture can move, each as the picture itself that does it. Only those somebody would believe of it;
 * what it does now is always there.
 */
export class MovementChoice extends Gtk.Box {
  private readonly _cards = new Map<ChosenWay, Card>()
  private readonly _speeds = new Adw.ToggleGroup({ homogeneous: true, hexpand: true })
  private readonly _flow = new Gtk.FlowBox({
    maxChildrenPerLine: MOST_PER_LINE,
    homogeneous: true,
    rowSpacing: 8,
    columnSpacing: 8,
    selectionMode: Gtk.SelectionMode.NONE,
  })
  private _movement: ChosenMovement
  private readonly _picture: Picture
  private readonly _isGround: boolean
  private readonly _ground: GroundOfPicture | undefined
  private _groundRow: Adw.SwitchRow | null = null
  private _piece: PieceOfGround | null = null
  /** Cards whose steps on the piece of ground are still to be worked out. */
  private readonly _owed = new Set<ChosenWay>()
  private _worker = 0
  private _begun = 0
  private readonly _seen = whileSeen(this, {
    show: (ms) => this._showAt(ms - this._begun),
    // Each card shows the first thing that would change.
    rest: () => void this._showAt(0),
  })

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgMovementChoice',
        Signals: {
          chosen: {},
          'draw-steps': {},
          'whole-ground': { param_types: [GObject.TYPE_BOOLEAN] },
        },
      },
      MovementChoice,
    )
  }

  declare connect: GObject.SignalMethods<this, MovementChoiceSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, MovementChoiceSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, MovementChoiceSignals>['emit']

  constructor({ picture, moves, around, isGround, canDrawSteps }: MovementChoiceStart) {
    super({ orientation: Gtk.Orientation.VERTICAL, spacing: 12 })
    this._picture = picture
    this._movement = moves.read()
    this._isGround = isGround
    this._ground = moves.ground
    const add = (way: ChosenWay, moments: Card['moments']) =>
      this._addCard(way, new MovingCard(around, isGround), moments)
    add('still', () => [])
    const ways = waysOf(picture, moves.ground?.isOwn)
    this._addHidden(ways, add)
    for (const { way, movement } of ways) add(way, (speed) => momentsOf(picture, movement, speed))
    const own = moves.own()
    if (own.length > 0) add('own', () => own)
    this.append(this._flow)
    this._addSpeeds()
    if (this._ground) this._addGround(this._ground)
    if (this._cards.size === 1) this.append(nothingMoves())
    if (canDrawSteps) this._addDrawing()
    const signals = signalsOf(this)
    signals.connect(this, 'map', () => this._play())
    signals.connect(this, 'unmap', () => this._stop())
    signals.onEnd(() => this._stop())
    this._show()
  }

  get movement(): ChosenMovement {
    return this._movement
  }

  /** A friend chose meanwhile, and what is marked has to be what the picture does. */
  follow(movement: ChosenMovement): void {
    if (isSame(movement, this._movement)) return
    this._movement = movement
    this._cards.get(movement.way)?.button.set_active(true)
    this._speeds.set_active_name(movement.speed)
    this._show()
    this._sayGround()
  }

  /** For whoever opens it with the keys. */
  focusChosen(): void {
    this._cards.get(this._movement.way)?.button.grab_focus()
  }

  /** Somebody drew on since, or wrote it into the file: whoever looks still has to find what it is. */
  private _addHidden(ways: readonly WayToMove[], add: (way: ChosenWay, moments: Card['moments']) => void): void {
    const now = MOVING_WAYS.find((way) => way === this._movement.way)
    if (now && !ways.some(({ way }) => way === now)) add(now, (speed) => readyMoments(this._picture, now, speed))
  }

  private _addCard(way: ChosenWay, view: MovingCard, moments: Card['moments']): void {
    const inside = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 })
    inside.append(view)
    const label = new Gtk.Label({
      label: wordOf(way),
      wrap: true,
      justify: Gtk.Justification.CENTER,
      maxWidthChars: 10,
      cssClasses: ['caption-heading'],
    })
    inside.append(label)
    const button = new Gtk.ToggleButton({ child: inside, cssClasses: ['movement-card'] })
    button.update_property([Gtk.AccessibleProperty.LABEL], [wordOf(way)])
    button.set_group(this._cards.get('still')?.button ?? null)
    button.set_active(way === this._movement.way)
    signalsOf(this).connect(button, 'toggled', () => {
      if (button.get_active()) this._choose({ ...this._movement, way })
    })
    view.setPicture(this._picture)
    this._cards.set(way, { button, view, moments, shown: [], still: this._picture })
    appendCard(this._flow, button)
  }

  private _addSpeeds(): void {
    const words = speedWords()
    for (const name of MOVING_SPEEDS) this._speeds.add(new Adw.Toggle({ name, label: words[name] }))
    this._speeds.set_active_name(this._movement.speed)
    this._speeds.update_property([Gtk.AccessibleProperty.LABEL], [_('How fast it moves')])
    signalsOf(this).connect(this._speeds, 'notify::active-name', () => {
      const speed = MOVING_SPEEDS.find((name) => name === this._speeds.get_active_name())
      if (speed) this._choose({ ...this._movement, speed })
    })
    keepWords(this._speeds, ROOM)
    this.append(this._speeds)
  }

  /** Who lets one piece of a pond flow means the pond, so that is how it begins. */
  private _addGround(ground: GroundOfPicture): void {
    const row = new Adw.SwitchRow({ title: _('The whole ground'), useMarkup: false, active: ground.isWhole() })
    signalsOf(this).connect(row, 'notify::active', () => {
      this.emit('whole-ground', row.get_active())
      this._show()
      this._sayGround()
    })
    const list = new Gtk.ListBox({ selectionMode: Gtk.SelectionMode.NONE, cssClasses: ['boxed-list'] })
    list.append(row)
    this._groundRow = row
    this._sayGround()
    this.append(list)
  }

  /** What goes along, and that not all of it can: of a pond one sees only a small piece here. */
  private _sayGround(): void {
    if (!this._ground || !this._groundRow) return
    const name = terrainLabel(this._ground.name)
    const { way } = this._movement
    const standing = way === 'still' || way === 'own' ? 0 : this._ground.standing()
    const whole =
      standing === 0
        ? name
        : fillPlaceholders(
            // Translators: below "The whole ground": %s is what it is called, as "Pond", whose water flows now.
            ngettext('%s, %d tile stands still', '%s, %d tiles stand still', standing),
            name,
            standing,
          )
    this._groundRow.set_subtitle(this._groundRow.get_active() ? whole : _('Only this tile'))
  }

  private _addDrawing(): void {
    const label = new Gtk.Label({ label: _('Draw the steps'), wrap: true, justify: Gtk.Justification.CENTER })
    const button = new Gtk.Button({ child: label, heightRequest: 44 })
    signalsOf(this).connect(button, 'clicked', () => this.emit('draw-steps'))
    this.append(button)
  }

  private _choose(movement: ChosenMovement): void {
    if (isSame(movement, this._movement)) return
    this._movement = movement
    this._show()
    this.emit('chosen')
    this._sayGround()
  }

  private _show(): void {
    const { way, speed } = this._movement
    // Steps somebody drew have their own times.
    this._speeds.set_sensitive(way !== 'still' && way !== 'own')
    // And they are for the one picture they were drawn on.
    this._groundRow?.set_sensitive(way !== 'own')
    const piece = this._pieceOfGround()
    this._owed.clear()
    for (const [name, card] of this._cards) {
      const onPiece = name === 'own' ? null : piece
      card.still = onPiece?.picture ?? this._picture
      card.view.setGround(this._isGround && !onPiece)
      const isOwed = !!piece && name !== 'still' && name !== 'own' && !piece.isKnown(name, speed)
      if (isOwed) this._owed.add(name)
      card.shown = isOwed ? [] : this._momentsOf(name, card)
    }
    this._workOut()
    this._look()
  }

  private _momentsOf(way: ChosenWay, card: Card): readonly Moment[] {
    const { speed } = this._movement
    const isOnPiece = way !== 'still' && way !== 'own' && card.still === this._piece?.picture
    return forCard(isOnPiece ? (this._piece?.moments(way, speed) ?? []) : card.moments(speed), card.still)
  }

  /** Nine pictures in every way take a while: the pond is there at once, and then one card after the other moves. */
  private _workOut(): void {
    if (this._worker || this._owed.size === 0 || !this.get_mapped()) return
    this._worker = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      const [way] = this._owed
      const card = this._cards.get(way)
      this._owed.delete(way)
      if (card) card.shown = this._momentsOf(way, card)
      this._look()
      if (this._owed.size > 0) return GLib.SOURCE_CONTINUE
      this._worker = 0
      return GLib.SOURCE_REMOVE
    })
  }

  /** What a card shows while the whole ground goes along. */
  private _pieceOfGround(): PieceOfGround | null {
    if (!this._ground || !this._groundRow?.get_active()) return null
    const { isOwn } = this._ground
    const tiles = this._piece ? [] : this._ground.sample()
    if (tiles.some((tile) => tile !== null)) this._piece = new PieceOfGround(tiles, Math.sqrt(tiles.length), isOwn)
    return this._piece
  }

  private _play(): void {
    this._begun = clockNow()
    this._look()
    this._workOut()
    this._seen.begin()
  }

  private _stop(): void {
    this._seen.end()
    if (this._worker) GLib.source_remove(this._worker)
    this._worker = 0
  }

  /** Something else is on the cards. */
  private _look(): void {
    const isPlaying = this.get_settings().gtk_enable_animations
    this._showAt(isPlaying ? clockNow() - this._begun : 0)
    stepsClock.look()
  }

  private _showAt(ms: number): number {
    let next = Number.POSITIVE_INFINITY
    for (const { view, shown, still } of this._cards.values()) {
      const turn = inTurn(shown, ms)
      view.setPicture(turn?.now.picture ?? still)
      next = Math.min(next, turn?.untilNext ?? next)
    }
    return next
  }
}

const isSame = (one: ChosenMovement, other: ChosenMovement): boolean =>
  one.way === other.way && one.speed === other.speed

const nothingMoves = (): Gtk.Label =>
  new Gtk.Label({
    label: _('Nothing in this picture can move by itself yet.'),
    wrap: true,
    justify: Gtk.Justification.CENTER,
    cssClasses: ['dim-label'],
  })

const speedWords = (): Readonly<Record<MovingSpeed, string>> => ({
  slow: _('Slow'),
  usual: _('Normal'),
  fast: _('Fast'),
})

/** What a picture does, in a word. */
export function wordOf(way: ChosenWay): string {
  const words: Readonly<Record<ChosenWay, string>> = {
    still: _('Stands still'),
    // Translators: how a picture moves: as a flower in the wind.
    sways: _('Sways'),
    // Translators: how a picture moves: as water does.
    flows: _('Flows'),
    // Translators: how a picture moves: as a flame does.
    flickers: _('Flickers'),
    // Translators: how a picture moves: small lights come and go on it, as on gold.
    glitters: _('Glitters'),
    // Translators: how a picture moves: slowly up and down in the air.
    bobs: _('Floats'),
    // Translators: how a picture moves: in the steps somebody drew for it.
    own: _('Own steps'),
  }
  return words[way]
}

/** The same with its speed. */
export function wordsOfMovement({ way, speed }: ChosenMovement): string {
  const word = wordOf(way)
  if (way === 'still' || way === 'own' || speed === 'usual') return word
  // Translators: how a picture moves, %s is a word as "Sways".
  return fillPlaceholders(speed === 'slow' ? _('%s, slowly') : _('%s, fast'), word)
}

GObject.type_ensure(MovementChoice.$gtype)
