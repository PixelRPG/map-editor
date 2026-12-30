import Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import { gettext as _ } from 'gettext'

import {
  AVATAR_STACK_HEIGHT,
  avatarSlots,
  avatarStackWidth,
  type AvatarSlot,
  overflowCount,
  pauseBars,
  playMark,
} from './roster-chip.geometry.ts'

/** One participant chip's data — fed in from the live awareness roster. */
export interface CollaboratorEntry {
  readonly peerId: string
  readonly name: string
  /** CSS-style colour token (`#rrggbb`) — matches the on-canvas cursor. */
  readonly color: string
  /** True for the in-process AI assistant (gets the pause control). */
  readonly isAI: boolean
  /** The peer's tier, from awareness presence — shown as the row subtitle. */
  readonly fullView?: boolean
  /** They try the game out right now. */
  readonly isPlaying?: boolean
}

/** No participant has it: they all have a colour. */
const AWAY = '#77767b'

/** Somebody who waits for the next run on a device of their own. They do not build with us, so they are in no list of those who do. */
export interface WaitingFriend {
  readonly name: string
  /** CSS-style colour token. */
  readonly color: string
  /** What the chip says of them. */
  readonly words: string
}

/** A friend whose game is open here and who is not there. */
export interface MissingFriend {
  readonly name: string
  /** What the chip says of it. */
  readonly words: string
}

/**
 * The overlapping discs the chip shows: one per participant in that
 * participant's cursor colour, the AI's marked with a star, capped at
 * four with a "+N" caption after them.
 *
 * A custom `Gtk.Widget` rather than `Adw.Avatar`s in a box,
 * because the overlap needs negative spacing and GTK forbids negative
 * margins; a `Gtk.Fixed` would work but drawing is both simpler and
 * cheaper for a 22 px disc.
 */
export class AvatarStack extends Gtk.Widget {
  private _participants: CollaboratorEntry[] = []
  private _paused = false
  private _missing: MissingFriend | null = null

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgAvatarStack' }, AvatarStack)
  }

  constructor() {
    super()
    this.valign = Gtk.Align.CENTER
  }

  /** `missing` has a grey disc behind the others. */
  setParticipants(participants: CollaboratorEntry[], missing: MissingFriend | null): void {
    this._participants = participants
    this._missing = missing
    this.queue_resize()
    this.queue_draw()
  }

  setPaused(paused: boolean): void {
    if (this._paused === paused) return
    this._paused = paused
    this.queue_draw()
  }

  /** Who of the discs plays, left to right. */
  private get _playing(): boolean[] {
    const playing = this._participants.map(({ isPlaying }) => isPlaying ?? false)
    return this._missing ? [...playing, false] : playing
  }

  vfunc_measure(orientation: Gtk.Orientation, _forSize: number): [number, number, number, number] {
    if (orientation === Gtk.Orientation.HORIZONTAL) {
      const w = Math.max(avatarStackWidth(this._playing), 1)
      return [w, w, -1, -1]
    }
    return [AVATAR_STACK_HEIGHT, AVATAR_STACK_HEIGHT, -1, -1]
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    const slots = avatarSlots(this._playing)
    for (const slot of slots) {
      const participant = this._participants[slot.index]
      if (participant) this._drawDisc(snapshot, slot, participant)
      else if (this._missing) this._drawDisc(snapshot, slot, { name: this._missing.name, color: AWAY })
    }
    for (const slot of slots) if (this._participants[slot.index]?.isPlaying) drawPlayMark(snapshot, slot)
    const aiSlot = slots.find((slot) => this._participants[slot.index]?.isAI)
    if (this._paused && aiSlot) this._drawPause(snapshot, aiSlot)
  }

  private _drawDisc(
    snapshot: Gtk.Snapshot,
    slot: AvatarSlot,
    participant: Pick<CollaboratorEntry, 'name' | 'color'> & { isAI?: boolean },
  ): void {
    const rgba = new Gdk.RGBA()
    if (!rgba.parse(participant.color)) rgba.parse('#9aa0a6')
    // A hairline ring in the window background separates overlapping discs.
    const [found, bg] = this.get_style_context().lookup_color('window_bg_color')
    const ring = found ? bg : new Gdk.RGBA({ red: 0, green: 0, blue: 0, alpha: 0.6 })
    fillCircle(snapshot, slot.x - 1, slot.y - 1, slot.size + 2, ring)
    fillCircle(snapshot, slot.x, slot.y, slot.size, rgba)

    const glyph = participant.isAI ? '✦' : firstGrapheme(participant.name)
    const layout = this.create_pango_layout(glyph)
    layout.set_font_description(Pango.FontDescription.from_string(`Bold ${Math.round(slot.size * 0.42)}px`))
    const [width, height] = layout.get_pixel_size()
    snapshot.save()
    snapshot.translate(
      new Graphene.Point({
        x: slot.x + (slot.size - width) / 2,
        y: slot.y + (slot.size - height) / 2,
      }),
    )
    snapshot.append_layout(layout, new Gdk.RGBA({ red: 1, green: 1, blue: 1, alpha: 1 }))
    snapshot.restore()
  }

  private _drawPause(snapshot: Gtk.Snapshot, slot: AvatarSlot): void {
    const scrim = new Gdk.RGBA({ red: 0, green: 0, blue: 0, alpha: 0.45 })
    fillCircle(snapshot, slot.x, slot.y, slot.size, scrim)
    const white = new Gdk.RGBA({ red: 1, green: 1, blue: 1, alpha: 0.95 })
    for (const bar of pauseBars(slot)) {
      const rect = new Graphene.Rect()
      rect.init(bar.x, bar.y, bar.w, bar.h)
      snapshot.append_color(white, rect)
    }
  }
}

/**
 * The participants pill: an avatar stack that opens Together.
 *
 * It replaces the bottom-left `FloatingCollaborators` bar, which cost
 * 13 688 px² of canvas whenever anyone was in the session — including
 * the AI assistant, which is present whenever the editor is driven by
 * an agent. `docs/concepts/ai-collaborator.md` treats the roster as the
 * content and the pill as the frame; since REDESIGN.md § 4.7 the
 * content moved into the Together dialog, so the chip is now purely
 * the frame: it shows WHO is here and opens the one place that says
 * what you can do about it.
 *
 * A plain `Gtk.Button` on `win.share-session` rather than a
 * `Gtk.MenuButton` over a popover, because the popover's rows (Follow,
 * the AI pause) were a second, smaller copy of Together's rows —
 * Follow in particular has to name a map to be useful, which a 260 px
 * popover cannot. One roster, one place to read it.
 *
 * Always visible, including solo: an empty roster is not "no feature",
 * it is "nobody here yet", and a chip that only appears once someone
 * else arrives is a chip nobody can use to invite them. Solo shows an
 * "add person" icon in the same slot the discs take later, so the pill
 * does not resize the moment the first peer joins.
 */
export class RosterChip extends Gtk.Button {
  private _stack: AvatarStack
  private _overflow: Gtk.Label
  private _invite: Gtk.Image
  private _paused = false
  private _participants: CollaboratorEntry[] = []
  private _missing: MissingFriend | null = null
  private _waiting: readonly WaitingFriend[] = []

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgRosterChip',
        Properties: {
          // Notified on every roster change, because the chip's WIDTH is
          // what decides whether the tool group still fits beside it —
          // the scene editor re-runs its ladder on this.
          'roster-size': GObject.ParamSpec.int(
            'roster-size',
            'Roster size',
            'How many participants the chip is currently showing',
            GObject.ParamFlags.READABLE,
            0,
            999,
            0,
          ),
          paused: GObject.ParamSpec.boolean(
            'paused',
            'Paused',
            'Whether the user has paused the AI assistant',
            GObject.ParamFlags.READWRITE,
            false,
          ),
        },
      },
      RosterChip,
    )
  }

  constructor() {
    super()
    this.add_css_class('flat')
    this.set_action_name('win.share-session')

    this._stack = new AvatarStack()
    this._stack.set_visible(false)
    this._overflow = new Gtk.Label({ visible: false })
    this._overflow.add_css_class('caption')
    this._invite = new Gtk.Image({ icon_name: 'contact-new-symbolic' })
    const child = new Gtk.Box({ orientation: Gtk.Orientation.HORIZONTAL, spacing: 4 })
    child.append(this._invite)
    child.append(this._stack)
    child.append(this._overflow)
    this.set_child(child)
    this._applySolo()
  }

  get rosterSize(): number {
    return (this._participants?.length ?? 0) + (this._waiting?.length ?? 0) + (this._missing ? 1 : 0)
  }

  get paused(): boolean {
    return this._paused ?? false
  }

  set paused(value: boolean) {
    if (this._paused === value) return
    this._paused = value
    this._stack.setPaused(value)
    this.notify('paused')
  }

  /**
   * Rebuild from the live roster.
   *
   * An empty roster falls back to the invite icon rather than hiding
   * the chip: see the class note. Everything else about a participant —
   * where they are, following them, pausing the AI — is Together's.
   */
  setParticipants(participants: CollaboratorEntry[]): void {
    this._participants = participants
    this._show()
  }

  /** The friend whose game this is and who is not there, for as long as there is a way back to them. */
  setMissing(missing: MissingFriend | null): void {
    this._missing = missing
    this._show()
  }

  /** Those who wait for the next run, behind the others. */
  setWaiting(waiting: readonly WaitingFriend[]): void {
    this._waiting = waiting
    this._show()
  }

  private _show(): void {
    const { _participants: participants, _missing: missing, _waiting: waiting } = this
    if (this.rosterSize === 0) {
      this._applySolo()
      this.notify('roster-size')
      return
    }
    this._invite.set_visible(false)
    this._stack.set_visible(true)
    this._stack.setParticipants([...participants, ...waiting.map(discOf)], missing)
    const extra = overflowCount(this.rosterSize)
    this._overflow.set_label(extra > 0 ? `+${extra}` : '')
    this._overflow.set_visible(extra > 0)
    const here = missing?.words ?? (participants.length > 0 ? whoIsHere(participants) : null)
    this.set_tooltip_text([here, ...waiting.map(({ words }) => words)].filter((words) => words !== null).join('\n'))
    this.notify('roster-size')
  }

  private _applySolo(): void {
    this._stack.set_visible(false)
    this._stack.setParticipants([], null)
    this._overflow.set_visible(false)
    this._invite.set_visible(true)
    this.set_tooltip_text(_('Invite someone to this project'))
  }
}

/** With the mark of those who play. */
const discOf = ({ name, color }: WaitingFriend, i: number): CollaboratorEntry => ({
  peerId: `waits-${i}`,
  name,
  color,
  isAI: false,
  isPlaying: true,
})

function whoIsHere(participants: readonly CollaboratorEntry[]): string {
  const [first] = participants
  // Translators: %s is a friend who tries the game out while we build together.
  const sentence = first.isPlaying ? _('%s is playing right now') : _('%s is in this session')
  return participants.length === 1
    ? sentence.replace('%s', () => first.name)
    : _('%d people in this session').replace('%d', String(participants.length))
}

function drawPlayMark(snapshot: Gtk.Snapshot, slot: AvatarSlot): void {
  const { x, y, size, triangle } = playMark(slot)
  fillCircle(snapshot, x, y, size, new Gdk.RGBA({ red: 0, green: 0, blue: 0, alpha: 0.8 }))
  const path = new Gsk.PathBuilder()
  path.move_to(triangle[0].x, triangle[0].y)
  for (const corner of triangle.slice(1)) path.line_to(corner.x, corner.y)
  path.close()
  const white = new Gdk.RGBA({ red: 1, green: 1, blue: 1, alpha: 1 })
  snapshot.append_fill(path.to_path(), Gsk.FillRule.WINDING, white)
}

function fillCircle(snapshot: Gtk.Snapshot, x: number, y: number, size: number, color: Gdk.RGBA): void {
  const rect = new Graphene.Rect()
  rect.init(x, y, size, size)
  const rounded = new Gsk.RoundedRect()
  rounded.init_from_rect(rect, size / 2)
  snapshot.push_rounded_clip(rounded)
  snapshot.append_color(color, rect)
  snapshot.pop()
}

/** First visible character of a name, for the disc's initial. */
function firstGrapheme(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return '?'
  return [...trimmed][0].toUpperCase()
}

GObject.type_ensure(AvatarStack.$gtype)
GObject.type_ensure(RosterChip.$gtype)
