import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { appendCard, enterPressesBlue, signalsOf, type SpriteSetImportResult } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { FigureKind, FigureKindCard } from '../../services/new-figure.ts'
import { nextThingName, resolveThingName } from '../../services/new-thing-draft.ts'
import { cardGrid, choiceCard } from '../objects/choice-card.ts'
import { type AskOwnPicture, type FigureCard, FigureChoiceGroup } from '../objects/figure-choice.ts'

const DIALOG_WIDTH = 440
const DIALOG_HEIGHT = 480

/** What the person settled on. */
export interface NewFigureAnswers {
  readonly kind: FigureKind
  readonly name: string
  /** Only of a hero: whether the game is played with this one. */
  readonly isPlayer: boolean
  /** The sprite set to wear: one of the project, or a starter pack that is not in it yet. */
  readonly look?: string
  /** A picture of their own, which is not in the project yet. */
  readonly ownPicture?: SpriteSetImportResult
}

/** What the dialog needs to know about the project it creates into. */
export interface NewFigureOptions {
  readonly kinds: readonly FigureKindCard[]
  readonly existingNames: readonly string[]
  /** What a new one of `kind` can look like, the most fitting first. */
  looksOf(kind: FigureKind): readonly FigureCard[]
  readonly askOwnPicture: AskOwnPicture
}

/**
 * "New character", the twin of "New thing": who it is as cards with a picture
 * and a sentence, then the name and the look. How fast somebody walks and all
 * the rest is on their own page.
 */
export function presentNewFigureDialog(
  parent: Gtk.Widget,
  options: NewFigureOptions,
  onCreate: (answers: NewFigureAnswers) => void,
): void {
  const dialog = new Adw.Dialog({
    title: _('New character'),
    contentWidth: DIALOG_WIDTH,
    contentHeight: DIALOG_HEIGHT,
  })
  enterPressesBlue(dialog)
  const navigation = new Adw.NavigationView()
  dialog.set_child(navigation)
  const onAnswered = (answers: NewFigureAnswers) => {
    dialog.close()
    onCreate(answers)
  }

  const grid = cardGrid()
  for (const card of options.kinds) {
    const image = new Gtk.Image({ iconName: card.icon, pixelSize: 32, halign: Gtk.Align.START })
    const [look] = options.looksOf(card.kind)
    if (look) showPicture(image, look.picture)
    appendCard(
      grid,
      choiceCard({ ...card, image }, () => navigation.push(namePage(card, options, onAnswered))),
    )
  }
  const scroller = new Gtk.ScrolledWindow({ hscrollbarPolicy: Gtk.PolicyType.NEVER, child: grid, vexpand: true })
  const view = new Adw.ToolbarView({ content: scroller })
  view.add_top_bar(new Adw.HeaderBar())
  navigation.add(new Adw.NavigationPage({ title: _('New character'), child: view }))
  dialog.present(parent)
}

/** The icon stays where a picture cannot be read. */
function showPicture(image: Gtk.Image, picture: FigureCard['picture']): void {
  const show = (found: Gdk.Paintable | null) => found && image.set_from_paintable(found)
  if (picture instanceof Promise) void picture.then(show)
  else show(picture)
}

/** The last page: the name, opening on the suggestion, and what the figure looks like. */
function namePage(
  { kind, label }: FigureKindCard,
  { kinds, existingNames, looksOf, askOwnPicture }: NewFigureOptions,
  onCreate: (answers: NewFigureAnswers) => void,
): Adw.NavigationPage {
  const called = kind === 'hero' ? _('Hero') : _(label)
  const suggestion = nextThingName(called, existingNames)
  const entry = new Adw.EntryRow({ title: _('Name'), text: suggestion })
  const group = new Adw.PreferencesGroup()
  group.add(entry)

  const isFirstHero = kinds[0]?.kind === 'hero'
  const player =
    kind === 'hero'
      ? new Adw.SwitchRow({
          title: _('You play this one'),
          subtitle: _('Begins at the start of the map and goes where you send it.'),
          active: isFirstHero,
        })
      : null
  if (player) group.add(player)

  const cards = looksOf(kind)
  const looks = new FigureChoiceGroup({}, cards, askOwnPicture)
  looks.suggest(cards[0]?.id)
  const create = new Gtk.Button({ label: _('Create'), cssClasses: ['suggested-action'] })
  const commit = () =>
    onCreate({
      kind,
      name: resolveThingName(entry.get_text(), suggestion),
      isPlayer: player?.get_active() ?? false,
      look: looks.getFigure(),
      ownPicture: looks.getOwnPicture(),
    })
  signalsOf(create).connect(create, 'clicked', commit)
  signalsOf(entry).connect(entry, 'entry-activated', commit)

  const header = new Adw.HeaderBar()
  header.pack_end(create)
  const page = new Adw.PreferencesPage()
  page.add(group)
  page.add(looks)
  const view = new Adw.ToolbarView({ content: page })
  view.add_top_bar(header)

  const navPage = new Adw.NavigationPage({ title: _(label), child: view })
  signalsOf(navPage).connect(navPage, 'shown', () => {
    // The push animation is still running when `shown` fires, and a grab during it lands nowhere.
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      entry.grab_focus()
      return GLib.SOURCE_REMOVE
    })
  })
  return navPage
}
