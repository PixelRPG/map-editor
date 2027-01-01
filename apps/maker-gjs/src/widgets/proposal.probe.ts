/** The widget half of `proposal.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type Adw from '@girs/adw-1'
import type Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { drawingOf, emptyPicture, type Picture, withChange } from '@pixelrpg/drawing'
import { until } from '@pixelrpg/engine/until'
import { PicturePage } from '@pixelrpg/gjs'

import { benchAt } from '../assistant/bench.fixture.ts'
import { KeptProposals } from '../assistant/propose.ts'
import { callTool } from '../assistant/tool-list.ts'
import { Workbench } from '../assistant/workbench.ts'
import { drawOn } from '../services/draw-on-picture.ts'
import { KeptGames } from '../services/kept-games.ts'
import { Matter } from '../services/matters.ts'
import type { PicturePlace, PiecePlace } from '../services/picture-edits.ts'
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
export async function openBoth(size?: { width: number; height: number }) {
  const game = await openGame(size, undefined, false)
  const { window, parts } = game
  const store = parts._projectStore
  const path = store.resource?.path ?? ''
  const plain = await benchAt(path.replace(/\/[^/]+$/, ''))
  const { game: onDisk, papers, moments, pieces, kept } = plain
  const proposals = new KeptProposals(() => proposalFolder(new KeptGames().claim(path) as string))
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
