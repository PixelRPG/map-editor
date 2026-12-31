import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _, ngettext } from 'gettext'

import { type GameRuleRow, type GameRulesModel, type HeartsEmpty, isUnused } from '../../services/game-rules-model.ts'
import { severalCanPlay, playAsSeveral } from '@pixelrpg/gjs'
import { ATMOSPHERE } from '@pixelrpg/gjs/mood-picker'
import { CARRYING } from '../../services/carried-things.ts'
import { FIGHTING } from '../../services/hero-kit.ts'
import { confirmRuleSwitchOff } from './game-dialogs.ts'
import { HeartsEmptyRow } from './hearts-empty-row.ts'
import { PlayersRow } from './players-row.ts'
import { describeUsage } from './rule-usage.ts'

export interface RulesListCallbacks {
  onSwitch(id: string, enabled: boolean): void
  onHeartsEmpty(choice: HeartsEmpty): void
  onPlayers(most: number): void
}

/**
 * The switchable game systems of a project. The rows are made once and only
 * told what changed: a row made anew while someone presses its switch would
 * swallow the press, and a friend's change can come at any moment.
 */
export class RulesList {
  private readonly _rows = new Map<string, RuleRow>()
  private _heartsRow: HeartsEmptyRow | null = null
  private readonly _playersRow: PlayersRow
  /** Below the number it goes with: the place where somebody has just said that two can play. */
  private readonly _tryRow = playAsSeveralRow()

  constructor(
    private readonly _group: Adw.PreferencesGroup,
    private readonly _callbacks: RulesListCallbacks,
  ) {
    this._playersRow = new PlayersRow((most) => this._callbacks.onPlayers(most))
    this._group.add(this._playersRow.widget)
    this._group.add(this._tryRow)
  }

  show(model: GameRulesModel): void {
    // The systems belong to the app, not to the project, so their list never changes.
    for (const rule of model.switchable) {
      const row = this._rows.get(rule.id)
      if (row) row.show(rule)
      else this._add(rule)
    }
    this._heartsRow?.show(model.heartsEmpty)
    this._playersRow.show(model.players)
    this._tryRow.set_visible(severalCanPlay(model.players))
    this._tryRow.set_title(playAsSeveral(model.players))
  }

  private _add(rule: GameRuleRow): void {
    const row = new RuleRow(rule, this._group, (enabled) => this._callbacks.onSwitch(rule.id, enabled))
    this._rows.set(rule.id, row)
    this._group.add(row.widget)
    if (rule.id === ATMOSPHERE) this._group.add(moodOfMapRow())
    if (rule.id === CARRYING) this._group.add(carriedThingsRow())
    if (rule.id !== FIGHTING) return
    // Below the switch it goes with, greyed while that is off.
    this._heartsRow = new HeartsEmptyRow((choice) => this._callbacks.onHeartsEmpty(choice))
    this._group.add(this._heartsRow.widget)
  }
}

function playAsSeveralRow(): Adw.ActionRow {
  const row = new Adw.ActionRow({ activatable: true, visible: false })
  row.add_suffix(new Gtk.Image({ iconName: 'media-playback-start-symbolic' }))
  row.set_action_name('win.play-as-several')
  return row
}

/** Below the switch for moods, which says nothing of where one is chosen. Choosing one turns them on. */
function moodOfMapRow(): Adw.ActionRow {
  const row = new Adw.ActionRow({ title: _('Mood of a map…'), activatable: true })
  row.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic' }))
  row.set_action_target_value(GLib.Variant.new_string(''))
  row.set_action_name('win.map-mood')
  return row
}

/** Below the switch for carrying: which things, all in one place. Choosing one turns it on. */
function carriedThingsRow(): Adw.ActionRow {
  const row = new Adw.ActionRow({ title: _('What can be carried…'), activatable: true })
  row.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic' }))
  row.set_action_name('win.carried-things')
  return row
}

/** One switchable system: switch in the header, expert detail in the body. */
class RuleRow {
  readonly widget: Adw.ExpanderRow
  private readonly _alsoEnables = new Adw.ActionRow({ title: _('Also turns on') })
  private readonly _usedBy = new Adw.ActionRow({ title: _('Used by') })
  private _showing = false

  constructor(
    private _rule: GameRuleRow,
    private readonly _parent: Gtk.Widget,
    private readonly _onSwitch: (enabled: boolean) => void,
  ) {
    this.widget = new Adw.ExpanderRow({ title: _(_rule.label), subtitleLines: 3, showEnableSwitch: true })
    this.widget.add_prefix(new Gtk.Image({ iconName: _rule.icon }))
    this.widget.add_row(this._alsoEnables)
    this.widget.add_row(this._usedBy)
    this.show(_rule)
    this.widget.connect('notify::enable-expansion', () => this._onToggled())
  }

  show(rule: GameRuleRow): void {
    this._rule = rule
    this.widget.set_subtitle(ruleSubtitle(rule))
    this._alsoEnables.set_visible(rule.alsoEnables.length > 0)
    this._alsoEnables.set_subtitle(rule.alsoEnables.map((name) => _(name)).join(', '))
    this._usedBy.set_subtitle(describeUsage(rule.usage))
    // A system another enabled system requires cannot be switched off:
    // doing so would leave the dependent half-wired. The subtitle
    // already says which one.
    this.widget.set_sensitive(rule.neededBy.length === 0)
    this._setSwitch(rule.enabled)
  }

  /** Not a person's flip. The row opens by itself when it is turned on; only a tap on it should do that. */
  private _setSwitch(enabled: boolean): void {
    if (this.widget.get_enable_expansion() === enabled) return
    this._showing = true
    this.widget.set_enable_expansion(enabled)
    this.widget.set_expanded(false)
    this._showing = false
  }

  /**
   * A switch flip. Turning ON is immediate. Turning OFF is dormant, not
   * destructive — it writes `enabled: false` and removes nothing —
   * so the only question is whether anything in the project will go
   * quiet, and the dialog exists to say nothing is lost. A system
   * nothing uses asks nothing.
   */
  private _onToggled(): void {
    if (this._showing) return
    const enabled = this.widget.get_enable_expansion()
    this.widget.set_expanded(false)
    if (enabled || isUnused(this._rule.stops)) {
      this._onSwitch(enabled)
      return
    }
    confirmRuleSwitchOff(this._parent, this._rule, (confirmed) => {
      if (confirmed) this._onSwitch(false)
      // Back to what the project says by now.
      else this._setSwitch(this._rule.enabled)
    })
  }
}

/**
 * The lines under a rule's name: what it is, what turning it on puts in
 * front of you, and — when it is locked on — what is holding it there.
 */
function ruleSubtitle(rule: GameRuleRow): string {
  const lines = [_(rule.kidLabel)]
  if (rule.adds.length > 0) {
    const names = rule.adds.map((name) => _(name)).join(', ')
    lines.push(
      rule.addsMore > 0
        ? ngettext('Adds: %s and %d more', 'Adds: %s and %d more', rule.addsMore)
            .replace('%d', String(rule.addsMore))
            .replace('%s', () => names)
        : _('Adds: %s').replace('%s', () => names),
    )
  }
  if (rule.neededBy.length > 0)
    lines.push(_('Needed by %s').replace('%s', () => rule.neededBy.map((name) => _(name)).join(', ')))
  return lines.join('\n')
}
