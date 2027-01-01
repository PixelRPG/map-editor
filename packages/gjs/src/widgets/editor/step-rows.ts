import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import {
  type ActionData,
  AS_THE_MAP,
  type FriendTarget,
  type GoAwayTarget,
  type GoodbyeTarget,
  HEAD_SIGNS,
  type HeadSign,
  isHeadSign,
  MAP_MOODS,
  type MusicChange,
  SIGN_PICTURES,
  type SignTarget,
  TRACE_MAX_TILES,
} from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import { pixelTexture } from '../../utils/pixel-texture.ts'
import { comboRow, type RowOption, spinRow, switchRow } from '../common/preference-rows.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { signWords } from './event-action-summary.ts'
import {
  type FriendJoinAction,
  type FriendLeaveAction,
  setFriendTarget,
  setGoodbyeTarget,
  setHelps,
} from './friend.model.ts'
import { type GoAwayAction, setAwayTarget } from './go-away.model.ts'
import { moodWord } from './mood-picker-row.ts'
import { type MovePlaceFacts, thingProblem, walkerProblem, type WalkerProblem } from './move-route.model.ts'
import { type ChangeMoodAction, type ChangeMusicAction, setMusicChange } from './music-and-mood.model.ts'
import { personPickerRow } from './person-picker-row.ts'
import type { Picture } from './picture-picker.model.ts'
import { pictureRow } from './picture-row.ts'
import { setSign, setSignPicture, setSignTarget, type ShowSignAction } from './show-sign.model.ts'
import { soundPickerRow } from './sound-picker-row.ts'
import { thingPickerRow } from './thing-picker-row.ts'

/** How large the picture of a sign is in its row, and one of its pixels before that. */
const SIGN_PX = 32
const SIGN_PIXEL = 8
const TRACE_RANGE = { min: 1, max: TRACE_MAX_TILES, step: 1 }

type LeaveTraceAction = Extract<ActionData, { type: 'leave-trace' }>

/** What the rows of a step ask the list it stands in. */
export interface StepHost {
  readonly refOptions: () => ComponentRefOptions
  /** Where the list is, for what the game would pass over. */
  readonly facts: () => MovePlaceFacts
  /** Who owns the list, `''` for nobody with a name. */
  readonly thingName: () => string
  /** Which thing "this" is in a list that belongs to none of its own. */
  readonly whoIsThis: () => string | null
  /** In a game for several: whom this step is for, `null` when nothing has to be said. */
  readonly whomItMeans: (action: ActionData) => string | null
  readonly fullView: () => boolean
  /** Change the step and draw its card again. */
  readonly replaceLater: (id: string, change: (action: ActionData) => ActionData) => void
}

/** A step that happens to somebody: this thing, or another one somebody picks. */
type StepWithTarget = ActionData & { readonly target: string; readonly targetPlacementId?: string }

/** Changes `action` as it is by then. */
const changeLater = <A extends ActionData>(host: StepHost, { id }: A, change: (held: A) => ActionData): void =>
  host.replaceLater(id, (held) => change(held as A))

const thisThing = (host: StepHost): string => host.thingName() || _('This thing')

/** The steps with {@link whoRows}, which say below it whom they mean. All others say it last. */
export const STEPS_WITH_WHO: ReadonlySet<ActionData['type']> = new Set([
  'move-route',
  'show-sign',
  'go-away',
  'friend-join',
])

/** Who it is, whom that means in a game for several, and for another thing which one. */
export function whoRows<A extends StepWithTarget>(
  host: StepHost,
  action: A,
  {
    title,
    targets,
    set,
  }: {
    readonly title: string
    readonly targets: { value: A['target']; label: string }[]
    readonly set: (held: A, target: A['target']) => ActionData
  },
): Adw.PreferencesRow[] {
  const who = comboRow(title, targets, action.target, (value) =>
    changeLater(host, action, (held) => set(held, value as A['target'])),
  )
  if (action.target === 'this') sayWhoIsMeant(host, who)
  const rows: Adw.PreferencesRow[] = [who, ...whomRows(host, action)]
  if (action.target !== 'placement') return rows
  const pick = (targetPlacementId: string) =>
    changeLater(host, action, (held) => ({ ...held, targetPlacementId }) as ActionData)
  const picked = action.targetPlacementId ?? ''
  return [...rows, thingPickerRow(host.refOptions(), _('Thing'), picked, pick, `${action.id}/thing`).row]
}

function sayWhoIsMeant(host: StepHost, row: Adw.ComboRow): void {
  const words = host.whoIsThis()
  if (words) row.set_subtitle(words)
}

/** Whom a step means, where several can play and somebody could guess wrong. */
export function whomRows(host: StepHost, action: ActionData): Adw.PreferencesRow[] {
  const title = host.whomItMeans(action)
  return title ? [new Adw.ActionRow({ title, titleLines: 0, cssClasses: ['dim-label', 'caption'] })] : []
}

export function warningRow(text: string): Adw.ActionRow {
  const row = new Adw.ActionRow({ title: text, titleLines: 0, useMarkup: false })
  row.add_prefix(new Gtk.Image({ iconName: 'dialog-warning-symbolic', cssClasses: ['warning'] }))
  return row
}

/** Why the game would pass over a step with this thing. */
function thingWarnings(host: StepHost, action: GoAwayAction | ShowSignAction): Adw.PreferencesRow[] {
  const problem = thingProblem(action, host.facts())
  if (problem === 'removed') return [warningRow(_('Pick another thing, or the game skips this step.'))]
  if (problem === 'other-map') return [warningRow(_('Pick a thing on this map, or the game skips this step here.'))]
  return []
}

/** "Comes along": who, and why they would not. */
export function friendRows(host: StepHost, action: FriendJoinAction): Adw.PreferencesRow[] {
  const targets: { value: FriendTarget; label: string }[] = [
    { value: 'this', label: thisThing(host) },
    { value: 'placement', label: _('Another thing') },
  ]
  const rows = whoRows(host, action, { title: _('Who comes along'), targets, set: setFriendTarget })
  const problem = walkerProblem(action, host.facts())
  const warnings: Record<WalkerProblem, string> = {
    removed: _('Pick another thing, or the game skips this step.'),
    'other-map': _('Pick a thing on this map, or the game skips this step here.'),
    'thing-cannot-walk': _('Give this thing “Movement” or pick another one: it cannot walk.'),
    'self-cannot-walk': _('Give this thing “Movement” or pick another one: it cannot walk.'),
  }
  if (problem) rows.push(warningRow(warnings[problem]))
  if (host.refOptions().hasFights) {
    const helps = switchRow(_('Helps in a fight'), action.helps === true, (on) =>
      changeLater(host, action, (held) => setHelps(held, on)),
    )
    helps.set_subtitle(_('Goes for enemies near the hero. Nothing can hurt a friend.'))
    rows.push(helps)
  }
  return rows
}

/** "Goes home": who of those who came along. */
export function goodbyeRows(host: StepHost, action: FriendLeaveAction): Adw.PreferencesRow[] {
  const targets: { value: GoodbyeTarget | 'all'; label: string }[] = [
    { value: 'all', label: _('All friends') },
    { value: 'this', label: thisThing(host) },
    { value: 'person', label: _('Somebody else') },
  ]
  const who = comboRow(_('Who goes home'), targets, action.target ?? 'all', (value) =>
    changeLater(host, action, (held) => setGoodbyeTarget(held, value as GoodbyeTarget | 'all')),
  )
  if (action.target === 'this') sayWhoIsMeant(host, who)
  const rows: Adw.PreferencesRow[] = [who]
  if (action.target === 'person') {
    const pick = (entityId: string) => changeLater(host, action, (held) => ({ ...held, entityId }) as ActionData)
    const picked = action.entityId ?? ''
    rows.push(personPickerRow(host.refOptions(), 'comes-along', picked, pick, `${action.id}/person`).row)
  }
  rows.push(
    new Adw.ActionRow({
      title: _('Whoever goes home stops here'),
      subtitle: _('After the next door they are at home again'),
      subtitleLines: 0,
    }),
  )
  return rows
}

/** "Somebody goes away": who, and for how long. */
export function awayRows(host: StepHost, action: GoAwayAction): Adw.PreferencesRow[] {
  const targets: { value: GoAwayTarget; label: string }[] = [
    { value: 'this', label: thisThing(host) },
    { value: 'placement', label: _('Another thing') },
  ]
  return [
    ...whoRows(host, action, { title: _('Who goes away'), targets, set: setAwayTarget }),
    ...thingWarnings(host, action),
    new Adw.ActionRow({
      title: _('Gone until somebody starts a new game'),
      subtitle: _('What follows in this list still happens'),
      titleLines: 0,
      subtitleLines: 0,
    }),
  ]
}

/** "Show something over a head": over whose, what, and the picture where it is one of the game. */
export function signRows(host: StepHost, action: ShowSignAction): Adw.PreferencesRow[] {
  const targets: { value: SignTarget; label: string }[] = [
    { value: 'this', label: thisThing(host) },
    { value: 'player', label: _('The player') },
    { value: 'placement', label: _('Another thing') },
  ]
  // Translators: over whose head a small picture is shown.
  const title = _('Over whom')
  const rows = [...whoRows(host, action, { title, targets, set: setSignTarget }), ...thingWarnings(host, action)]

  const words = signWords()
  const signs: RowOption[] = HEAD_SIGNS.map((value) => ({ value, label: words[value] }))
  // One of a newer version stays until somebody picks another one.
  if (!isHeadSign(action.sign)) signs.push({ value: action.sign, label: _('From a newer version') })
  const what = comboRow(_('What one sees'), signs, action.sign, (value) =>
    changeLater(host, action, (held) => setSign(held, value as HeadSign)),
  )
  if (isHeadSign(action.sign) && action.sign !== 'own') {
    const paintable = pixelTexture(SIGN_PICTURES[action.sign], SIGN_PIXEL)
    what.add_prefix(new Gtk.Image({ paintable, pixelSize: SIGN_PX, valign: Gtk.Align.CENTER }))
  }
  rows.push(what)
  if (action.sign === 'own') {
    rows.push(pictureOf(host, action, (pick) => changeLater(host, action, (held) => setSignPicture(held, pick))))
  }
  rows.push(new Adw.ActionRow({ title: _('It goes by itself after a moment'), titleLines: 0 }))
  return rows
}

/** "Leave a trace": what lies on the floor afterwards, and on how many tiles. */
export function traceRows(
  host: StepHost,
  action: LeaveTraceAction,
  setTiles: (tiles: number) => void,
): Adw.PreferencesRow[] {
  const picture = pictureOf(host, action, ({ spriteSetId, spriteId }) =>
    changeLater(host, action, (held) => ({ ...held, spriteSetId, spriteId }) as ActionData),
  )
  const tiles = spinRow(_('For how many tiles'), action.tiles, TRACE_RANGE, setTiles)
  // Translators: below the step "Leave a trace".
  const goes = _('It lies there until the game ends. A game that is loaded begins with a clean floor.')
  // Translators: below it. "It" is the picture somebody leaves on the floor, as a footprint.
  const points = _('It points the way they walk. So the picture for it has to point up.')
  const about = new Adw.ActionRow({ title: goes, titleLines: 0, subtitle: points, subtitleLines: 0 })
  return [picture, tiles, about]
}

/** The row with the picture of the game a step shows. */
function pictureOf(
  host: StepHost,
  { type, spriteSetId, spriteId }: ShowSignAction | LeaveTraceAction,
  onPick: (pick: Picture) => void,
): Adw.PreferencesRow {
  const { row, show } = pictureRow({
    refOptions: host.refOptions,
    setKey: 'spriteSetId',
    isCarried: true,
    fullView: host.fullView(),
    onPick,
  })
  show({ type, spriteSetId, spriteId })
  return row
}

/** "Change the music": a piece, none, or what the map has. */
export function musicRows(host: StepHost, action: ChangeMusicAction): Adw.PreferencesRow[] {
  const choices: { value: MusicChange; label: string }[] = [
    { value: 'sound', label: _('Other music') },
    { value: 'silence', label: _('No music') },
    { value: AS_THE_MAP, label: _('The music of the map') },
  ]
  const what = comboRow(_('What plays'), choices, action.to, (to) =>
    changeLater(host, action, (held) => setMusicChange(held, to as MusicChange)),
  )
  if (action.to === AS_THE_MAP) return [what]
  const stays = staysRow(_('An area with its own music keeps it'))
  if (action.to === 'silence') return [what, stays]
  const pick = (soundId: string) => changeLater(host, action, (held) => ({ ...held, soundId }) as ActionData)
  // Not "(None)": that would be the silence of the choice above.
  const words = { place: `${action.id}/music`, none: _('Not picked yet') }
  return [what, soundPickerRow(host.refOptions(), 'music', action.soundId ?? '', _('Music'), pick, words).row, stays]
}

/** "Change the mood": one of them, or the one the map has. */
export function moodRows(host: StepHost, action: ChangeMoodAction): Adw.PreferencesRow[] {
  const choices: RowOption[] = [
    ...MAP_MOODS.map((value) => ({ value, label: moodWord(value) })),
    { value: AS_THE_MAP, label: _('The mood of the map') },
  ]
  // A mood of a newer version stays until somebody picks another one.
  const isKnown = choices.some(({ value }) => value === action.mood)
  if (!isKnown) choices.push({ value: action.mood, label: _('From a newer version') })
  const mood = comboRow(_('Mood'), choices, action.mood, (value) =>
    changeLater(host, action, (held) => ({ ...held, mood: value }) as ActionData),
  )
  return action.mood === AS_THE_MAP ? [mood] : [mood, staysRow(_('An area with its own mood keeps it'))]
}

function staysRow(subtitle: string): Adw.ActionRow {
  return new Adw.ActionRow({
    title: _('Stays on this map until a step changes it again'),
    subtitle,
    titleLines: 0,
    subtitleLines: 0,
  })
}
