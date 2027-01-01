import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { type ActionData, saysNothing } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import { discard, signalsOf } from '../../utils/discard.ts'
import { scrollIntoView } from '../../utils/scroll-into-view.ts'
import { whenShown } from '../../utils/when-shown.ts'
import { wholeTitle } from '../../utils/whole-title.ts'
import type { ActionPlace } from './action-list-path.model.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { questionOf } from './condition-model.ts'
import { ACTION_ICONS, type ShowTextAction } from './event-action-model.ts'
import { outlineWords } from './event-action-summary.ts'
import { rememberFocus } from './keep-focus.ts'
import { type LocalizedEntryRow, localizedEntryRow, ROWS_OF_A_LINE } from './language-text-row.ts'
import { answersOf, asksOn } from './question-outline.model.ts'
import {
  mayAskMore,
  type Talk,
  type TalkCase,
  type TalkQuestion,
  talkOf,
  withCase,
  withCondition,
  withLineAfter,
  withoutLine,
  withWords,
} from './talk.model.ts'
import { TextLanguageState } from './text-language.model.ts'
import { WhenRow } from './when-row.ts'

/** The words said in one case, or those said first. */
interface Section {
  readonly list: Gtk.ListBox
  readonly when: WhenRow | null
  readonly add: Adw.ButtonRow
  /** What is asked after these words; the way to that step. */
  readonly asks: Adw.ActionRow
  question: TalkQuestion | null
  /** Its words are no longer said in another language. */
  untrack: () => void
  /** By the id of the text. */
  lines: Map<string, LocalizedEntryRow>
}

/** The key of the words one hears first. */
const FIRST = ''

/**
 * What a thing says, at the top of its page, also when it says something else
 * once something is true: the words one hears first, then each other talk below
 * its "When …". The list of actions holds all of it and stays the one truth:
 * this group reads it anew after every change and gives back the changed list.
 */
export class TalkGroup extends Adw.PreferencesGroup {
  private _actions: readonly ActionData[] = []
  private _refOptions: ComponentRefOptions = {}
  private _sections = new Map<string, Section>()
  private readonly _textLanguage = new TextLanguageState()
  private readonly _box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12 })
  private readonly _other = new Gtk.ListBox({ selectionMode: Gtk.SelectionMode.NONE, cssClasses: ['boxed-list'] })

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgTalkGroup' }, TalkGroup)
  }

  constructor(
    private readonly _thingId: () => string,
    private readonly _onChange: (actions: ActionData[]) => void,
    private readonly _onTakeOut: (id: string) => void,
    private readonly _onShow: (place: ActionPlace) => void,
  ) {
    super({ title: _('What it says') })
    const row = new Adw.ButtonRow({ title: _('Say something else when…'), startIconName: ACTION_ICONS.if })
    wholeTitle(row)
    signalsOf(this).connect(row, 'activated', () => this._addCase())
    this._other.append(row)
    this._box.append(this._other)
    this.add(this._box)
  }

  setRefOptions(options: ComponentRefOptions): void {
    const before = JSON.stringify(this._textLanguage.languages)
    this._refOptions = options
    this._textLanguage.setLanguages(options.languages)
    // Only with several languages a line has the switch between them.
    if (JSON.stringify(this._textLanguage.languages) !== before) this._clear()
    this._refresh()
    for (const { when } of this._sections.values()) when?.setRefOptions(options)
  }

  /** Show what `actions` say; `false` when they are no such talk. */
  showTalk(actions: readonly ActionData[]): boolean {
    this._actions = actions
    return this._refresh()
  }

  /** The words are gone: say so in the dialog that may be open over them. */
  leave(): void {
    for (const { when } of this._sections.values()) when?.leave()
  }

  /** Ask when the words of the case `id` are said, then go to them. */
  openNew(id: string): void {
    whenShown(this, () => this._sections.get(id)?.when?.ask(() => this._write(id)))
  }

  /** Where the keyboard goes once a talk was taken out. */
  rest(): void {
    this._other.child_focus(Gtk.DirectionType.TAB_FORWARD)
  }

  /** Go to the line `id`; `false` when it is none of these. */
  goToLine(id: string): boolean {
    const row = () => [...this._sections.values()].flatMap(({ lines }) => lines.get(id)?.row ?? [])[0] ?? null
    if (!this.visible || !row()) return false
    row()?.grab_focus()
    scrollIntoView(row)
    return true
  }

  private _write(id: string): void {
    const row = () => this._sections.get(id)?.lines.values().next().value?.row ?? null
    row()?.grab_focus()
    scrollIntoView(row)
  }

  private _addCase(): void {
    const made = withCase(this._actions, questionOf(this._thingId(), this._refOptions))
    if (!made) return
    this._onChange(made.actions)
    this.openNew(made.id)
  }

  private _refresh(): boolean {
    const talk = talkOf(this._actions)
    this.set_visible(talk !== null)
    if (talk) this._draw(talk)
    else this._clear()
    return talk !== null
  }

  private _clear(): void {
    this.leave()
    for (const { list } of this._sections.values()) discard(this._box, list)
    this._sections.clear()
    this._textLanguage.reset()
  }

  private _draw({ first, firstAsks, cases }: Talk): void {
    const wanted = new Set([FIRST, ...cases.map(({ id }) => id)])
    for (const [key, { list, when, untrack }] of this._sections) {
      if (wanted.has(key)) continue
      when?.leave()
      untrack()
      discard(this._box, list)
      this._sections.delete(key)
    }
    let last = this._place(FIRST, first, firstAsks, null, null)
    for (const talkCase of cases) last = this._place(talkCase.id, talkCase.texts, talkCase.asks, talkCase, last)
    this._other.set_visible(mayAskMore(this._actions))
    const isUnfinished = [first, ...cases.map(({ texts }) => texts)].some((texts) => saysNothing(texts[0], texts))
    this.set_description(isUnfinished ? _('One line is still empty. Write some words there.') : null)
  }

  /** The section `key`, behind `after`, with these words. */
  private _place(
    key: string,
    texts: readonly ShowTextAction[],
    question: TalkQuestion | null,
    talkCase: TalkCase | null,
    after: Gtk.Widget | null,
  ): Gtk.Widget {
    const section = this._sections.get(key) ?? this._buildSection(key, talkCase)
    this._sections.set(key, section)
    const { list, when } = section
    if (list.get_parent() !== this._box) this._box.insert_child_after(list, after)
    else if (list.get_prev_sibling() !== after) this._box.reorder_child_after(list, after)
    if (when && talkCase) when.setCondition(talkCase.condition)
    this._fill(section, texts)
    section.question = question
    this._sayQuestion(section)
    return list
  }

  private _buildSection(key: string, talkCase: TalkCase | null): Section {
    const list = new Gtk.ListBox({ selectionMode: Gtk.SelectionMode.NONE, cssClasses: ['boxed-list'] })
    const when =
      talkCase &&
      new WhenRow(_('Say something else when…'), talkCase.condition, this._refOptions, (condition) =>
        this._onChange(withCondition(this._actions, key, condition, this._refOptions.items ?? [])),
      )
    if (when) {
      const takeOut = new Gtk.Button({
        iconName: 'user-trash-symbolic',
        tooltipText: _('No longer say this'),
        cssClasses: ['flat'],
        valign: Gtk.Align.CENTER,
      })
      signalsOf(list).connect(takeOut, 'clicked', () => this._onTakeOut(key))
      when.add_suffix(takeOut)
      list.append(when)
    }
    const add = new Adw.ButtonRow({ title: _('Add a line'), startIconName: 'list-add-symbolic' })
    signalsOf(list).connect(add, 'activated', () => this._addLine(key))
    list.append(add)
    const asks = new Adw.ActionRow({ activatable: true, useMarkup: false })
    asks.add_prefix(new Gtk.Image({ iconName: ACTION_ICONS.ask }))
    asks.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', cssClasses: ['dim-label'] }))
    list.append(asks)
    const section: Section = { list, when, add, asks, question: null, untrack: () => {}, lines: new Map() }
    section.untrack = this._textLanguage.track(() => this._sayQuestion(section))
    signalsOf(list).connect(asks, 'activated', () => {
      if (section.question) this._onShow(section.question.place)
    })
    return section
  }

  /** The question, its answers and what those ask on; more of it stands in the list. */
  private _sayQuestion({ asks, question }: Section): void {
    asks.set_visible(question !== null)
    if (!question) return
    const words = outlineWords(this._textLanguage.words)
    // Translators: below the words of a thing; %s is the question it asks after them.
    asks.set_title(_('Then it asks: %s').replace('%s', () => words.says(question.ask.prompt).trim() || words.noWords))
    asks.set_subtitle([answersOf(question.ask, words).join(' · '), ...asksOn(question.ask, words)].join('\n'))
  }

  private _addLine(key: string): void {
    const last = [...(this._sections.get(key)?.lines.keys() ?? [])].at(-1)
    if (last === undefined) return
    const made = withLineAfter(this._actions, last)
    this._onChange(made.actions)
    this._sections.get(key)?.lines.get(made.id)?.row.grab_focus()
  }

  /** A line that stays keeps its row, and with it the cursor and the words being typed. */
  private _fill(section: Section, texts: readonly ShowTextAction[]): void {
    const { list, lines, add } = section
    if ([...lines.keys()].join() === texts.map(({ id }) => id).join()) {
      for (const line of lines.values()) line.refresh()
      return
    }
    const idOf = (row: Gtk.Widget) => [...section.lines].find(([, line]) => line.row === row)?.[0]
    const restoreFocus = rememberFocus(list, () => [...section.lines.values()].map(({ row }) => row), idOf)
    for (const { row, dispose } of lines.values()) {
      dispose()
      discard(list, row)
    }
    section.lines = new Map(texts.map(({ id }, index) => [id, this._buildLine(id, index, texts.length > 1)]))
    for (const { row } of section.lines.values()) list.insert(row, add.get_index())
    restoreFocus()
  }

  private _buildLine(id: string, index: number, isRemovable: boolean): LocalizedEntryRow {
    const line = localizedEntryRow({
      title: _('Line %d').replace('%d', String(index + 1)),
      state: this._textLanguage,
      mostRows: ROWS_OF_A_LINE,
      get: () => this._textOf(id)?.text,
      set: (next) => {
        if (!this._textOf(id)) return false
        this._onChange(withWords(this._actions, id, next))
        return true
      },
    })
    if (isRemovable) {
      const remove = new Gtk.Button({
        iconName: 'user-trash-symbolic',
        tooltipText: _('Remove'),
        cssClasses: ['flat'],
        valign: Gtk.Align.CENTER,
      })
      signalsOf(line.row).connect(remove, 'clicked', () => this._onChange(withoutLine(this._actions, id)))
      line.row.add_suffix(remove)
    }
    return line
  }

  private _textOf(id: string): ShowTextAction | undefined {
    const talk = talkOf(this._actions)
    return talk
      ? [...talk.first, ...talk.cases.flatMap(({ texts }) => texts)].find((text) => text.id === id)
      : undefined
  }
}

GObject.type_ensure(TalkGroup.$gtype)
