import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { FlagValue, SaveSlotId, SlotId } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import { discard } from '../../utils/discard.ts'
import { comboRow, entryRow, spinRow, switchRow } from '../common/preference-rows.ts'
import { projectFieldAt } from '../common/project-field.ts'
import { valueEditorKind } from './event-action-model.ts'
import {
  FLAG_NUMBER_RANGE,
  GOLD_RANGE,
  type MemoryPlayer,
  type MemoryRow,
  type MemorySaves,
  type MemorySections,
  memoryBagShape,
  memoryShape,
  memoryWearingShape,
} from './game-memory.model.ts'
import Template from './game-memory-page.blp'
import { saveSlotText, saveSlotTitle, saveTargetText } from './save-slot-words.ts'

/** Puts a new value into a row that is already on screen. */
type RowUpdater = (value: FlagValue) => void

/** One player's three groups and what they were built from. */
interface PlayerGroups {
  wearing: Adw.PreferencesGroup
  bag: Adw.PreferencesGroup
  wearingShape: string
  bagShape: string
  bagRows: Adw.PreferencesRow[]
  people: Adw.PreferencesGroup
  peopleShape: string
  peopleRows: Adw.ActionRow[]
  answers: Adw.PreferencesGroup
  answersShape: string
  answerRows: Adw.ActionRow[]
  /** Quantity spinners by item id, plus `''` for the purse. */
  spinners: Map<string, Adw.SpinRow>
  combos: Map<SlotId, { row: Adw.ComboRow; ids: (string | null)[] }>
}

/**
 * The "Game memory" page: what the game remembers during a test run, with
 * every value editable.
 *
 * It is a view of a snapshot and nothing else. The host feeds it the
 * rows ({@link setSections}) and the values ({@link setValues}) and
 * receives the person's edits through {@link onWrite}; the page never
 * reads the engine and never writes a value itself, so a switch that did
 * not take (the run ended a frame earlier) simply stays where the next
 * snapshot puts it.
 *
 * Values arrive on every flag event, so they update the rows in place.
 * Rebuilding a row under the finger would drop a spinner mid-drag.
 */
export class GameMemoryPage extends Adw.Bin {
  declare _game_group: Adw.PreferencesGroup
  declare _saves_group: Adw.PreferencesGroup
  declare _save_now_row: Adw.ActionRow
  declare _things_box: Gtk.Box
  declare _players_box: Gtk.Box
  declare _empty_label: Gtk.Label
  declare _probe_row: Adw.SwitchRow

  /** Asked to set one flag; `thing` is the owning placement for a thing-scoped one. */
  onWrite: ((flag: string, value: FlagValue, thing: string | null) => void) | null = null
  /** Asked to make a player hold exactly this many of an item. */
  onBag: ((playerId: string, itemId: string, qty: number) => void) | null = null
  /** Asked to make a player hold exactly this much gold. */
  onGold: ((playerId: string, amount: number) => void) | null = null
  /** Asked to put an item (or nothing) into a slot of a player. */
  onEquip: ((playerId: string, slot: SlotId, itemId: string | null) => void) | null = null
  /** Asked to save the run into a slot. */
  onSave: ((slotId: SaveSlotId) => void) | null = null
  /** Asked to go on from the save in a slot. */
  onLoad: ((slotId: SaveSlotId) => void) | null = null
  /** Asked to switch the frame-time measurement. */
  onProbe: ((on: boolean) => void) | null = null

  private _shape = ''
  private _gameRows: Adw.PreferencesRow[] = []
  private _thingGroups: Adw.PreferencesGroup[] = []
  private readonly _updaters = new Map<string, RowUpdater>()
  private readonly _players = new Map<string, PlayerGroups>()
  private readonly _saveRows = new Map<SaveSlotId, { row: Adw.ActionRow; load: Gtk.Button }>()
  private _saveTarget: SaveSlotId | null = null
  /** True while a snapshot is being put into rows, so setting a row is not mistaken for an edit. */
  private _muted = false

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgGameMemoryPage',
        Template,
        InternalChildren: [
          'game_group',
          'saves_group',
          'save_now_row',
          'things_box',
          'players_box',
          'empty_label',
          'probe_row',
        ],
      },
      GameMemoryPage,
    )
  }

  constructor(params?: Partial<Adw.Bin.ConstructorProps>) {
    super(params)
    this._save_now_row.connect('activated', () => {
      if (this._saveTarget) this.onSave?.(this._saveTarget)
    })
    this._probe_row.connect('notify::active', () => {
      if (!this._muted) this.onProbe?.(this._probe_row.get_active())
    })
  }

  /** Forget everything: the run is over. */
  clear(): void {
    this._shape = ''
    this._clearRows()
    this._clearPlayers()
    this._game_group.set_visible(false)
    this.setSaves(null)
    this._empty_label.set_visible(false)
  }

  /**
   * Show these rows. A snapshot whose rows are the ones already on
   * screen only updates their values.
   */
  setSections(sections: MemorySections): void {
    const shape = memoryShape(sections)
    if (shape === this._shape) {
      this._applyRows(sections)
      return
    }
    this._shape = shape
    this._clearRows()
    this._game_group.set_visible(sections.game.length > 0)
    this._empty_label.set_visible(sections.game.length === 0 && sections.things.length === 0)
    for (const r of sections.game) this._gameRows.push(this._addRow(this._game_group, r))
    for (const thing of sections.things) {
      const group = new Adw.PreferencesGroup({
        title: thing.name,
        description: _('At tile %s, %s').replace('%s', String(thing.tileX)).replace('%s', String(thing.tileY)),
      })
      for (const r of thing.rows) this._addRow(group, r)
      this._things_box.append(group)
      this._thingGroups.push(group)
    }
  }

  /**
   * Show what each player wears and carries. A group is rebuilt only when
   * its own rows change; a new quantity, purse or choice lands in the row
   * already on screen, so a spinner under the finger keeps the focus.
   */
  setPlayers(players: readonly MemoryPlayer[]): void {
    const ids = players.map((p) => p.playerId)
    for (const [id, groups] of [...this._players]) {
      if (ids.includes(id)) continue
      this._players.delete(id)
      this._removePlayer(groups)
    }
    this._muted = true
    try {
      for (const p of players) this._applyPlayer(p, players.length > 1)
    } finally {
      this._muted = false
    }
  }

  /** Show the slots; `null` where this player cannot save. */
  setSaves(saves: MemorySaves | null): void {
    this._saves_group.set_visible(saves !== null)
    this._saveTarget = saves?.target?.slotId ?? null
    if (!saves) return
    this._save_now_row.set_subtitle(saveTargetText(saves.target))
    this._save_now_row.set_sensitive(saves.target !== null)
    for (const save of saves.slots) {
      const { row, load } = this._saveRow(save.slotId)
      row.set_subtitle(saveSlotText(save))
      load.set_visible(save.kind === 'ok')
    }
  }

  private _saveRow(slotId: SaveSlotId): { row: Adw.ActionRow; load: Gtk.Button } {
    const known = this._saveRows.get(slotId)
    if (known) return known
    const load = new Gtk.Button({ label: _('Load'), valign: Gtk.Align.CENTER, cssClasses: ['flat'] })
    load.connect('clicked', () => this.onLoad?.(slotId))
    // The name of a map is the author's, not markup.
    const row = new Adw.ActionRow({ title: saveSlotTitle(slotId), useMarkup: false })
    row.add_suffix(load)
    this._saves_group.add(row)
    const made = { row, load }
    this._saveRows.set(slotId, made)
    return made
  }

  private _applyPlayer(p: MemoryPlayer, several: boolean): void {
    let g = this._players.get(p.playerId)
    if (!g) {
      const extra = several ? { description: p.playerId } : {}
      g = {
        wearing: new Adw.PreferencesGroup({ title: _('Wearing'), ...extra }),
        bag: new Adw.PreferencesGroup({ title: _('Bag'), ...extra }),
        wearingShape: '',
        bagShape: '',
        bagRows: [],
        people: new Adw.PreferencesGroup({ title: _('People'), ...extra }),
        peopleShape: '',
        peopleRows: [],
        answers: new Adw.PreferencesGroup({ title: _('Answers'), ...extra }),
        answersShape: '',
        answerRows: [],
        spinners: new Map(),
        combos: new Map(),
      }
      this._players_box.append(g.people)
      this._players_box.append(g.answers)
      this._players_box.append(g.wearing)
      this._players_box.append(g.bag)
      this._players.set(p.playerId, g)
    }
    const peopleShape = JSON.stringify(p.people)
    if (peopleShape !== g.peopleShape) {
      g.peopleShape = peopleShape
      this._buildPeople(g, p)
    }
    const answersShape = JSON.stringify(p.answers)
    if (answersShape !== g.answersShape) {
      g.answersShape = answersShape
      this._buildAnswers(g, p)
    }
    const wearingShape = memoryWearingShape(p)
    if (wearingShape !== g.wearingShape) {
      g.wearingShape = wearingShape
      this._buildWearing(g, p)
    }
    const bagShape = memoryBagShape(p)
    if (bagShape !== g.bagShape) {
      g.bagShape = bagShape
      this._buildBag(g, p)
    }
    for (const w of p.wearing) {
      const c = g.combos.get(w.slot)
      const at = c ? c.ids.indexOf(w.itemId) : -1
      if (c && at >= 0 && c.row.get_selected() !== at) c.row.set_selected(at)
    }
    g.spinners.get('')?.set_value(p.gold)
    for (const b of p.bag) g.spinners.get(b.itemId)?.set_value(b.qty)
  }

  /** To look at only: a talk or a walk together is made in the game. */
  private _buildPeople(g: PlayerGroups, p: MemoryPlayer): void {
    for (const row of g.peopleRows) discard(g.people, row)
    g.peopleRows = p.people.map(({ name, comesAlong, talked }) => {
      const facts = [...(comesAlong ? [_('Comes along')] : []), ...(talked ? [_('Already talked')] : [])]
      return new Adw.ActionRow({
        title: name ?? _('Somebody who is gone'),
        subtitle: facts.join(' · '),
        useMarkup: false,
      })
    })
    for (const row of g.peopleRows) g.people.add(row)
    g.people.set_visible(p.people.length > 0)
  }

  /** To look at only, like the people: whoever is asked again answers anew. */
  private _buildAnswers(g: PlayerGroups, p: MemoryPlayer): void {
    for (const row of g.answerRows) discard(g.answers, row)
    g.answerRows = p.answers.map(
      ({ question, answer }) =>
        new Adw.ActionRow({
          title: question === null ? _('This question is gone') : question || _('Without words'),
          subtitle: answer === null ? _('This answer is gone') : answer || _('Without words'),
          useMarkup: false,
        }),
    )
    for (const row of g.answerRows) g.answers.add(row)
    g.answers.set_visible(p.answers.length > 0)
  }

  private _buildWearing(g: PlayerGroups, p: MemoryPlayer): void {
    for (const c of g.combos.values()) discard(g.wearing, c.row)
    g.combos.clear()
    for (const w of p.wearing) {
      const ids = [null, ...w.options.map((o) => o.itemId)]
      const labels = [_('Nothing yet'), ...w.options.map((o) => o.name)]
      const row = comboRow(
        slotTitle(w.slot),
        labels.map((label, i) => ({ value: String(i), label })),
        String(Math.max(0, ids.indexOf(w.itemId))),
        (v) => {
          if (!this._muted) this.onEquip?.(p.playerId, w.slot, ids[Number(v)] ?? null)
        },
      )
      g.wearing.add(row)
      g.combos.set(w.slot, { row, ids })
    }
  }

  private _buildBag(g: PlayerGroups, p: MemoryPlayer): void {
    for (const row of g.bagRows) discard(g.bag, row)
    g.bagRows = []
    g.spinners.clear()
    const add = (
      key: string,
      title: string,
      value: number,
      range: { min: number; max: number; step: number },
      write: (n: number) => void,
    ) => {
      const row = spinRow(title, value, range, (n) => {
        if (!this._muted) write(n)
      })
      g.bag.add(row)
      g.bagRows.push(row)
      g.spinners.set(key, row)
    }
    add('', _('Coins'), p.gold, GOLD_RANGE, (n) => this.onGold?.(p.playerId, n))
    for (const b of p.bag)
      add(b.itemId, b.name, b.qty, { min: 0, max: b.stack, step: 1 }, (n) => this.onBag?.(p.playerId, b.itemId, n))
  }

  private _clearPlayers(): void {
    for (const groups of this._players.values()) this._removePlayer(groups)
    this._players.clear()
  }

  private _removePlayer({ people, answers, wearing, bag }: PlayerGroups): void {
    for (const group of [people, answers, wearing, bag]) discard(this._players_box, group)
  }

  /** Reflect the frame-time switch; `path` is the file it writes to while on. */
  setProbe(on: boolean, path: string | null): void {
    this._muted = true
    this._probe_row.set_active(on)
    this._muted = false
    this._probe_row.set_tooltip_text(on && path ? path : null)
  }

  /** Whether the frame-time switch is on. */
  get probeActive(): boolean {
    return this._probe_row.get_active()
  }

  private _applyRows(sections: MemorySections): void {
    this._muted = true
    try {
      for (const r of [...sections.game, ...sections.things.flatMap((t) => t.rows)])
        this._updaters.get(r.key)?.(r.value)
    } finally {
      this._muted = false
    }
  }

  private _clearRows(): void {
    for (const row of this._gameRows) discard(this._game_group, row)
    this._gameRows = []
    for (const group of this._thingGroups) discard(this._things_box, group)
    this._thingGroups = []
    this._updaters.clear()
  }

  /** One row, edited the way the flag's kind asks: a switch, a number or a word. */
  private _addRow(group: Adw.PreferencesGroup, r: MemoryRow): Adw.PreferencesRow {
    const write = (value: FlagValue) => {
      if (!this._muted) this.onWrite?.(r.flag, value, r.thing)
    }
    let row: Adw.PreferencesRow
    switch (valueEditorKind(r.kind, r.value)) {
      case 'yes-no': {
        const w = switchRow(r.name, r.value === true, write)
        this._updaters.set(r.key, (v) => w.set_active(v === true))
        row = w
        break
      }
      case 'number': {
        const w = spinRow(r.name, typeof r.value === 'number' ? r.value : 0, FLAG_NUMBER_RANGE, write)
        this._updaters.set(r.key, (v) => {
          if (typeof v === 'number' && Math.round(w.get_value()) !== v) w.set_value(v)
        })
        row = w
        break
      }
      case 'text': {
        const w = entryRow(r.name, String(r.value), write)
        this._updaters.set(r.key, (v) => projectFieldAt(w)?.show(String(v)))
        row = w
        break
      }
    }
    group.add(row)
    return row
  }
}

function slotTitle(slot: SlotId): string {
  switch (slot) {
    case 'hand':
      return _('Hand')
    case 'head':
      return _('Head')
    case 'body':
      return _('Body')
    case 'charm':
      return _('Charm')
  }
}

GObject.type_ensure(GameMemoryPage.$gtype)
