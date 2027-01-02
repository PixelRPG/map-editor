import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { Picture } from '@pixelrpg/drawing'
import { gettext as _ } from 'gettext'

import { discardOnceGone, discardWhenClosed, signalsOf } from '../../utils/discard.ts'
import { fillPlaceholders } from '../../utils/placeholders.ts'
import type { GameAround } from './in-game-view.ts'
import { MovementChoice, ROOM, wordOf, wordsOfMovement } from './movement-choice.ts'
import { type ChosenMovement, type Moment, type MovesInGame, readyMoments } from './picture-moves.ts'

const MARGIN = 12
const WIDTH = ROOM + 2 * MARGIN

/** The page the button is on. Functions and no getters: a getter in a literal would keep the closed page. */
export interface MovesHost {
  readonly around: GameAround
  /** One's own, which the movement belongs to. */
  picture(): Picture
  /** What only lies over it now, `null` for nothing. */
  shown(): Picture | null
  /** Whether the picture lies side by side with itself. */
  isGround(): boolean
  /** Before somebody chooses: a stroke in progress is done with, and what is only shown goes from the paper. */
  begin(): void
  /** Something else is chosen. */
  changed(): void
  /** Whether somebody can begin to draw steps for it. */
  canDrawSteps(): boolean
  drawSteps(): void
}

/**
 * How the picture on the page moves in the game: a tap shows all the ways it can, from below on a phone and beside
 * the button in a large window. There the button says it in words, too. Away for a picture that cannot move.
 */
export class MovesButton extends Gtk.Button {
  private _moves: MovesInGame | null = null
  private _host: MovesHost | null = null
  private _movement: ChosenMovement | null = null
  private _walk: (() => readonly Moment[]) | null = null
  /** While it is open. */
  private _choice: MovementChoice | null = null
  private readonly _word = new Gtk.Label({ visible: false, xalign: 0 })

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgMovesButton',
        Properties: {
          // Where there is room for words, the choice opens beside the button as well.
          'has-words': GObject.ParamSpec.boolean('has-words', null, null, GObject.ParamFlags.READWRITE, false),
        },
      },
      MovesButton,
    )
  }

  constructor(params: Partial<Gtk.Button.ConstructorProps> = {}) {
    super({ visible: false, widthRequest: 44, heightRequest: 44, cssClasses: ['flat'], ...params })
    const inside = new Gtk.Box({ spacing: 8, halign: Gtk.Align.CENTER })
    inside.append(new Gtk.Image({ iconName: 'picture-moves-symbolic', pixelSize: 20 }))
    inside.append(this._word)
    this.set_child(inside)
    const signals = signalsOf(this)
    signals.connect(this, 'clicked', () => this._open())
    signals.onEnd(() => this._letGo())
  }

  get hasWords(): boolean {
    return this._word?.get_visible() ?? false
  }

  set hasWords(hasWords: boolean) {
    if (this.hasWords === hasWords) return
    this._word.set_visible(hasWords)
    this.set_css_classes([hasWords ? 'beside-heading' : 'flat'])
    // A mouse needs no more than a usual button, and a request would count its margins as well.
    this.set_size_request(44, hasWords ? -1 : 44)
    this.notify('has-words')
  }

  /** What the picture shows one after the other in the game; `null` while it stands still. Another one for each choice. */
  get walk(): (() => readonly Moment[]) | null {
    return this._walk
  }

  /** `null` for a picture that cannot move. */
  setMoves(moves: MovesInGame | null, host: MovesHost): void {
    this._host = host
    if (moves === this._moves) return
    this._moves = moves
    this._movement = null
    this._walk = null
    this.set_visible(moves !== null)
    this.readAgain()
  }

  /** Somebody chose something, or took it back. */
  readAgain(): void {
    const now = this._moves?.read()
    if (!now || (now.way === this._movement?.way && now.speed === this._movement.speed)) return
    this._movement = now
    this._walk = this._walkOf(now)
    this._choice?.follow(now)
    const words = wordsOfMovement(now)
    this._word.set_label(wordOf(now.way))
    this.set_tooltip_text(_('Movement'))
    // Translators: what a screen reader says for the button that lets a picture move; %s is a word as "Sways".
    this.update_property([Gtk.AccessibleProperty.LABEL], [fillPlaceholders(_('Movement: %s'), words)])
  }

  private _walkOf({ way, speed }: ChosenMovement): (() => readonly Moment[]) | null {
    const [moves, host] = [this._moves, this._host]
    if (way === 'still' || !moves || !host) return null
    // The steps somebody drew are those of the picture in the game, and would hide what lies over it.
    if (way === 'own') return () => (host.shown() ? [] : moves.own())
    return () => readyMoments(host.shown() ?? host.picture(), way, speed)
  }

  /** GJS keeps this button after its page is closed, and would keep the page with it. */
  private _letGo(): void {
    this._host = null
    this._moves = null
    this._walk = null
  }

  private _open(): void {
    const [moves, host] = [this._moves, this._host]
    if (!moves || !host) return
    host.begin()
    const choice = new MovementChoice({
      picture: host.picture(),
      moves,
      around: host.around,
      isGround: host.isGround(),
      canDrawSteps: host.canDrawSteps(),
    })
    signalsOf(choice).connect(choice, 'chosen', () => {
      moves.choose(choice.movement)
      host.changed()
    })
    signalsOf(choice).connect(choice, 'whole-ground', (_choice, isWhole) => {
      moves.ground?.setWhole(isWhole)
      host.changed()
    })
    this._choice = choice
    signalsOf(choice).connect(choice, 'unmap', () => {
      this._choice = null
    })
    const close = this.hasWords ? this._openBeside(choice) : presentMovement(this, choice)
    signalsOf(choice).connect(choice, 'draw-steps', () => {
      close()
      host.drawSteps()
    })
    choice.focusChosen()
  }

  /** Answers how to close it. */
  private _openBeside(choice: MovementChoice): () => void {
    choice.set_size_request(WIDTH, -1)
    const popover = new Gtk.Popover({ child: choice, position: Gtk.PositionType.LEFT })
    popover.update_property([Gtk.AccessibleProperty.LABEL], [_('Movement')])
    // A button does not know of a popover on it and would go without it.
    signalsOf(popover).connect(popover, 'closed', () => {
      popover.unparent()
      discardOnceGone(popover)
    })
    popover.set_parent(this)
    popover.set_pointing_to(this._edgeOfSide())
    popover.popup()
    return () => popover.popdown()
  }

  /** Where the column with the button begins: beside it the choice leaves the view of the game free. */
  private _edgeOfSide(): Gdk.Rectangle {
    const side = this.get_ancestor(Gtk.ScrolledWindow.$gtype)
    const [isKnown, area] = side ? side.compute_bounds(this) : [false, null]
    const x = isKnown && area ? Math.round(area.get_x()) : 0
    return new Gdk.Rectangle({ x, y: 0, width: 1, height: this.get_height() })
  }
}

/** The choice over the page, on a phone from below and as high as it needs. It stays there, so that one can try one way after the other. Answers how to close it. */
export function presentMovement(parent: Gtk.Widget, choice: MovementChoice): () => void {
  choice.set_margin_start(MARGIN)
  choice.set_margin_end(MARGIN)
  choice.set_margin_bottom(MARGIN)
  const view = new Adw.ToolbarView({
    content: new Gtk.ScrolledWindow({
      hscrollbarPolicy: Gtk.PolicyType.NEVER,
      propagateNaturalHeight: true,
      child: choice,
    }),
  })
  view.add_top_bar(new Adw.HeaderBar())
  const dialog = discardWhenClosed(new Adw.Dialog({ title: _('Movement'), child: view, contentWidth: WIDTH }))
  dialog.present(parent)
  return () => void dialog.close()
}

GObject.type_ensure(MovesButton.$gtype)
