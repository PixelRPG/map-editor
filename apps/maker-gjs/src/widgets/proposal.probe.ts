/** The widget half of `proposal.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import type Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { changeBetween, colourAt, drawingOf, emptyPicture, type Picture, withChange } from '@pixelrpg/drawing'
import { until } from '@pixelrpg/engine/until'
import { PicturePage } from '@pixelrpg/gjs'

import { benchAt } from '../assistant/bench.fixture.ts'
import { KeptProposals } from '../assistant/propose.ts'
import { callTool } from '../assistant/tool-list.ts'
import { Workbench } from '../assistant/workbench.ts'
import { drawFigure } from '../services/draw-figure.ts'
import { drawOn } from '../services/draw-on-picture.ts'
import { KeptGames } from '../services/kept-games.ts'
import { Matter } from '../services/matters.ts'
import type { PicturePlace, PiecePlace } from '../services/picture-edits.ts'
import { pictureOptions } from '../services/picture-options.ts'
import { proposalFolder } from '../services/proposals.ts'
import { openGame, pause, settle } from './every-page.probe.ts'

export { hasDisplay } from './display.probe.ts'

/** The sign of the garden, a picture of one tile. */
export const SIGN = { spriteSetId: 'garden', spriteId: 188 }

function find<T extends Gtk.Widget>(root: Gtk.Widget, isMeant: (widget: Gtk.Widget) => widget is T): T | null {
  if (isMeant(root)) return root
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    const found = find(child, isMeant)
    if (found) return found
  }
  return null
}

/** The game open in the app, an assistant beside it with a line of its own to the same folder, and the way to the page. */
export async function openBoth(size?: { width: number; height: number }, within?: string) {
  const game = await openGame(size, undefined, false, within)
  const { window, parts } = game
  const store = parts._projectStore
  const path = store.resource?.path ?? ''
  const plain = await benchAt(path.replace(/\/[^/]+$/, ''))
  const { game: onDisk, papers, moments, pieces, kept } = plain
  const proposals = new KeptProposals(() => proposalFolder(new KeptGames().claim(path) as string))
  // The game of the test before was thrown away, and what was kept of it is found again for the same game.
  for (const name of proposals.names()) proposals.drop(name)
  const bench = new Workbench(onDisk, papers, moments, pieces, kept, proposals, 'none')
  const visible = () => window.get_visible_dialog() as Adw.Dialog
  return {
    ...game,
    store,
    visible,
    ask: async (input: object) => (await callTool(bench, 'keep_picture', input)).text,
    /** The assistant changes some pixels of a picture on a paper, and proposes it. */
    async propose(called: string, place: PicturePlace | PiecePlace, why: string, cells: (now: Picture) => Picture) {
      const now = store.pictures.read(place) ?? emptyPicture({ width: 16, height: 16 })
      const { rows, colours } = drawingOf(cells(now))
      papers.put(papers.next({ name: 'next', kind: 'picture', views: { picture: { rows, colours } } }, null))
      return (await callTool(bench, 'keep_picture', { paper: 'next', propose_for: called, why })).text
    },
    /** A figure of the harvest gets a red row from every side, on a paper with its sides alone. */
    async proposeForFigure(figure: string, why: string) {
      const shapes = [{ colour: 'R', fill: 'box row 4 column 5-10' }]
      const views = Object.fromEntries(
        ['down', 'left', 'up'].map((side) => [side, { from: `${figure}/${side}`, shapes }]),
      )
      await callTool(bench, 'draw', { paper: 'hat', colours: { R: '#d2504f' }, views })
      return (await callTool(bench, 'keep_picture', { paper: 'hat', propose_for: figure, why })).text
    },
    drawPaper: (input: object) => callTool(bench, 'draw', input),
    /** A red brim on a paper that lies on the child, for an item. */
    async proposeHat(item: string, why: string) {
      const shapes = [{ colour: 'R', fill: 'box row 2 column 4-11' }]
      const views = Object.fromEntries(['down', 'left', 'up'].map((side) => [side, { size: '16x16', shapes }]))
      await callTool(bench, 'draw', { paper: 'brim', under: 'people-child', colours: { R: '#d2504f' }, views })
      return (await callTool(bench, 'keep_picture', { paper: 'brim', propose_for: item, why })).text
    },
    /** What the window says of proposals, and a tap on its button. */
    line() {
      const { said } = (window as unknown as { _toasts: { _matters: { said: Map<Matter, { toast: Adw.Toast }> } } })
        ._toasts._matters
      const toast = said.get(Matter.Proposal)?.toast
      const title = toast?.get_custom_title()
      const words = title instanceof Gtk.Label ? title.get_label() : toast?.get_title()
      return toast ? { words: words?.replace(/\s+/g, ' '), press: () => toast.emit('button-clicked') } : null
    },
    /** The page that is open now. */
    page: () => visible() && find(visible(), (one): one is PicturePage => one instanceof PicturePage),
    async openPage(place: PicturePlace | PiecePlace): Promise<PicturePage> {
      void drawOn(store, window, place)
      const page = () => visible() && find(visible(), (one): one is PicturePage => one instanceof PicturePage)
      await until(() => !!page())
      settle()
      return page() as PicturePage
    },
    /** A button one can see on the page, by its words. */
    button: (page: PicturePage, words: string) =>
      find(page, (one): one is Gtk.Button => one instanceof Gtk.Button && one.get_mapped() && one.label === words),
    async leave(page: PicturePage) {
      page.activate_action('picture.done', null)
      // While it slides away it is still the page somebody draws on, and hears what the next one does.
      await until(() => !visible() && !page.get_root())
      settle()
    },
  }
}

const withRow = (row: number, colour: string) => (now: Picture) =>
  withChange(now, { cells: Array.from({ length: now.width }, (_, x) => [x, row, colour] as const) })

/** The person has the page open, a proposal comes, they take it, and the assistant asks what became of it. */
export async function takeWhatComes() {
  const both = await openBoth()
  const page = await both.openPage(SIGN)
  const isEmpty = !both.button(page, 'Take')
  const proposed = await both.propose('garden#188', SIGN, 'A red edge', withRow(0, '#d2504f'))
  await until(() => !!both.button(page, 'Take'))
  settle()
  both.button(page, 'Take')?.emit('clicked')
  settle()
  const taken = await both.ask({ proposal: 'p1' })
  await both.leave(page)
  const again = await both.openPage(SIGN)
  const isOver = !both.button(again, 'Take')
  // The step is still there to take back, and the assistant hears of that, too.
  again.activate_action('picture.undo', null)
  settle()
  const undone = await both.ask({ proposal: 'p1' })
  await both.leave(again)
  both.close()
  return { isEmpty, proposed, taken, isOver, undone }
}

/** The hay bale of the village stands there three times, as one thing of the Library. */
const BALE = { spriteSetId: 'village', spriteId: 203 }

/** Somebody takes a proposal for one bale of three, and then one for a figure that three people look like, for one of them. */
export async function takeOnlyHere() {
  const both = await openBoth()
  const { store, window } = both
  const pixels = (place: PicturePlace) => store.pictures.read(place)?.data.join()
  const choose = async (words: string) => {
    await until(() => !!both.visible() && !both.page())
    settle()
    const asked = both.visible() as Adw.AlertDialog
    const label = find(asked, (one): one is Gtk.Label => one instanceof Gtk.Label && one.label === words)
    ;(label?.get_ancestor(Gtk.Button.$gtype) as Gtk.Button | null)?.emit('clicked')
    await until(() => !!both.page())
    settle()
    return { body: asked.body, page: both.page() as PicturePage }
  }
  const proposed = await both.propose('village#203', BALE, 'A red edge', withRow(0, '#d2504f'))
  const before = store.pictures.read(BALE) as Picture
  // The colour of a clear pixel is nobody's business.
  const isAsBefore = (place: PicturePlace) =>
    changeBetween(before, store.pictures.read(place) ?? before).cells.length === 0
  let own = BALE
  const onCopied = (copy: PicturePlace) => {
    own = { ...copy }
  }
  const from = { place: { isStored: true, onCopied }, onClosed() {} }
  pictureOptions(store, { isOnMap: true }).drawOnPicture.open(window, BALE, from)
  const { body, page } = await choose('Only here')
  await until(() => !!both.button(page, 'Take'))
  const isBrought = !!both.button(page, 'Take')
  both.button(page, 'Take')?.emit('clicked')
  settle()
  const told = await both.ask({ proposal: /p\d+/.exec(proposed)?.[0] })
  await both.leave(page)
  const bale = { isOld: isAsBefore(BALE), isOwn: own.spriteId !== BALE.spriteId, isRed: !isAsBefore(own) }

  const figures = (store.data?.entityLibrary ?? []).flatMap(({ id, name, components }) => {
    const look = components.find(({ type }) => type === 'visual')?.spriteSetId
    return typeof look === 'string' && look.startsWith('people-') ? [{ id, name, spriteSetId: look }] : []
  })
  const somebody = figures.find((one) =>
    figures.some((other) => other !== one && other.spriteSetId === one.spriteSetId),
  )
  if (!somebody) throw new Error('nobody in the harvest looks like somebody else')
  const second = await both.proposeForFigure(somebody.spriteSetId, 'With a red hat')
  const front = { spriteSetId: somebody.spriteSetId, spriteId: 3 }
  const was = pixels(front)
  void drawFigure(store, window, somebody)
  const figure = await choose('Only here')
  await until(() => !!both.button(figure.page, 'Take'))
  both.button(figure.page, 'Take')?.emit('clicked')
  settle()
  const toldOfFigure = await both.ask({ proposal: /p\d+/.exec(second)?.[0] })
  const isFigureOld = pixels(front) === was
  await both.leave(figure.page)
  both.close()
  return { body, isBrought, told, bale, toldOfFigure, isFigureOld }
}

/** The entries one sees in the menus of the page that is open, each opened once. */
function menuWords(window: Gtk.Widget): string[] {
  const buttons: Gtk.MenuButton[] = []
  const labels: string[] = []
  const walk = (widget: Gtk.Widget, seen: (one: Gtk.Widget) => void) => {
    seen(widget)
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) walk(child, seen)
  }
  walk(window, (one) => {
    if (one instanceof Gtk.MenuButton && one.get_mapped() && one.get_menu_model()) buttons.push(one)
  })
  for (const button of buttons) {
    button.popup()
    settle()
    const popover = button.get_popover()
    if (popover) walk(popover, (one) => void (one instanceof Gtk.Label && one.get_mapped() && labels.push(one.label)))
    button.popdown()
    settle()
  }
  return labels
}

/** Two proposals wait. The list leads to one, and is there again after it. */
export async function goThroughTheList() {
  const both = await openBoth()
  await both.propose('garden#188', SIGN, 'A red edge', withRow(0, '#d2504f'))
  await both.propose('village#203', BALE, 'With a red edge, too', withRow(0, '#d2504f'))
  const isInMenu = (page: string) => {
    both.act('mode', page)
    return menuWords(both.window).includes('Proposals of the assistant')
  }
  const pages = ['world', 'library', 'game', 'map']
  const actions = (both.window as unknown as { _winActions: Gio.SimpleActionGroup })._winActions
  await until(() => actions.get_action_enabled('show-proposals'))
  const menus = pages.map(isInMenu)
  both.act('show-proposals')
  await until(() => !!both.visible())
  settle()
  const list = both.visible()
  const rows = () => {
    const all: Adw.ActionRow[] = []
    const walk = (widget: Gtk.Widget) => {
      if (widget instanceof Adw.ActionRow) all.push(widget)
      for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) walk(child)
    }
    walk(list)
    return all.map((row) => [row.title, row.subtitle])
  }
  const first = rows()
  const open = async () => {
    find(list, (one): one is Adw.ActionRow => one instanceof Adw.ActionRow)?.emit('activated')
    await until(() => !!both.page())
    settle()
    const page = both.page() as PicturePage
    await until(() => !!both.button(page, 'Take'))
    both.button(page, 'Take')?.emit('clicked')
    settle()
    page.activate_action('picture.done', null)
    await until(() => both.visible() === list && !page.get_root())
    settle()
  }
  await open()
  await until(() => rows().length === 1)
  const second = rows()
  await open()
  await until(() => rows().length === 0)
  const group = find(list, (one): one is Adw.PreferencesGroup => one instanceof Adw.PreferencesGroup)
  const end = group?.description
  list.close()
  await until(() => !both.visible() && !actions.get_action_enabled('show-proposals'))
  const menusAfter = pages.map(isInMenu)
  both.close()
  return { title: list.title, first, second, end, menus, menusAfter }
}

/** Somebody builds, a proposal for the hero comes, and they follow the line to it. While a game runs there is none. */
export async function followTheLine() {
  const both = await openBoth()
  const { store, window } = both
  both.act('mode', 'map')
  settle()
  // Long after it looked once, and into a game that never had one.
  await pause(1500)
  const proposed = await both.proposeForFigure('people-child', 'With a red hat')
  const [name] = /p\d+/.exec(proposed) ?? []
  await until(() => both.line() !== null)
  settle()
  const line = both.line()
  const words = line?.words
  line?.press()
  await until(() => !!both.page())
  settle()
  const page = both.page() as PicturePage
  await until(() => !!both.button(page, 'Take'))
  const at = (spriteId: number) => store.pictures.read({ spriteSetId: 'people-child', spriteId })
  const all = Array.from({ length: 21 }, (_, id) => id)
  const reds = () => all.filter((id) => (at(id)?.data.join() ?? '') !== before[id]).length
  const before = all.map((id) => at(id)?.data.join() ?? '')
  const scope = find(page, (one): one is Gtk.Label => one instanceof Gtk.Label && one.label.startsWith('Changes '))
  const says = scope?.get_mapped() ? scope.label : null
  const title = page.title
  both.button(page, 'Take')?.emit('clicked')
  settle()
  const taken = reds()
  const told = await both.ask({ proposal: name })
  page.activate_action('picture.undo', null)
  settle()
  const undone = reds()
  const isThereAgain = !!both.button(page, 'Take')
  await both.leave(page)
  const isSaidAgain = both.line() !== null
  // The next one comes in the middle of a game, and is said after it. There is no engine here, so only the window plays.
  const { _actions, _broadcastPlace } = window as unknown as {
    _actions: { play: Gio.SimpleAction }
    _broadcastPlace(): void
  }
  const setPlaying = (isPlaying: boolean) => {
    _actions.play.set_state(GLib.Variant.new_boolean(isPlaying))
    _broadcastPlace.call(window)
  }
  setPlaying(true)
  await both.propose('garden#188', SIGN, 'A red edge', withRow(0, '#d2504f'))
  // Twice as long as the line waits for more of them.
  await pause(3000)
  const inGame = both.line()?.words ?? null
  setPlaying(false)
  await until(() => both.line() !== null)
  const after = both.line()?.words
  both.close()
  return { words, title, says, taken, told, undone, isThereAgain, isSaidAgain, inGame, after }
}

/** A hat nobody drew on the child yet and the apron that is there: both are taken from the line and the list. */
export async function dressFromTheList() {
  const both = await openBoth()
  const { store } = both
  both.act('mode', 'map')
  const worn = (id: string) =>
    store
      .items()
      .find((item) => item.id === id)
      ?.look?.sheets?.find(({ figure }) => figure === 'people-child')?.spriteSetId
  const reds = (spriteSetId = '') =>
    [0, 1, 2].map((spriteId) => {
      const now = store.pictures.read({ spriteSetId, spriteId })
      return now
        ? Array.from({ length: 16 }, (_, x) => colourAt(now, x, 2)).filter((one) => one === '#d2504f').length
        : null
    })
  const open = async () => {
    await until(() => !!both.page())
    settle()
    const page = both.page() as PicturePage
    await until(() => !!both.button(page, 'Take'))
    const scope = find(page, (one): one is Gtk.Label => one instanceof Gtk.Label && one.label.startsWith('Changes'))
    return { page, scope: scope?.label }
  }
  const proposed = await both.proposeHat('mushroom-hat', 'A red brim')
  await until(() => both.line() !== null)
  const words = both.line()?.words
  both.line()?.press()
  const hat = await open()
  const title = hat.page.title
  const count = () => hat.page.changedPictures.filter(Boolean).length
  both.button(hat.page, 'Take')?.emit('clicked')
  settle()
  const taken = count()
  hat.page.goTo(2)
  hat.page.activate_action('picture.undo', null)
  settle()
  const undone = [count(), !!both.button(hat.page, 'Take')]
  both.button(hat.page, 'Take')?.emit('clicked')
  await both.leave(hat.page)
  await until(() => !!worn('mushroom-hat'))
  const told = await both.ask({ proposal: /p\d+/.exec(proposed)?.[0] })
  const hatOnChild = reds(worn('mushroom-hat'))

  await both.proposeHat('apron', 'A red collar')
  const apron = worn('apron')
  const actions = (both.parts as unknown as { _winActions: Gio.SimpleActionGroup })._winActions
  await until(() => actions.get_action_enabled('show-proposals'))
  both.act('show-proposals')
  await until(() => !!both.visible())
  settle()
  const row = find(both.visible(), (one): one is Adw.ActionRow => one instanceof Adw.ActionRow && one.activatable)
  const name = row?.title
  row?.emit('activated')
  const { page, scope } = await open()
  both.button(page, 'Take')?.emit('clicked')
  settle()
  const isSame = worn('apron') === apron
  const collar = reds(apron)
  page.activate_action('picture.undo', null)
  settle()
  const collarAfter = reds(apron)
  both.close()
  return {
    words,
    title,
    scope: hat.scope,
    taken,
    undone,
    told,
    hatOnChild,
    name,
    apronScope: scope,
    isSame,
    collar,
    collarAfter,
  }
}
