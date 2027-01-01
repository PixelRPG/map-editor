/** The widget half of `start-page.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import '@gjsify/dom-elements/register'

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { SignalScope } from '@pixelrpg/gjs'

import { forgetRecent, loadRecentProjects, recordRecentProject } from '../services/recent-projects.ts'
import { StartPage } from './start-page.ts'
import { WelcomeView } from './welcome-view.ts'

export { hasDisplay } from './display.probe.ts'

function rowsIn(root: Gtk.Widget): Adw.ActionRow[] {
  const rows = root instanceof Adw.ActionRow ? [root] : []
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) rows.push(...rowsIn(child))
  return rows
}

/** The first screen with `games` on its list, and what it asks of the app. */
export function openStartPage(...games: string[]) {
  Adw.init()
  const folder = mkdtempSync(join(tmpdir(), 'start-page-'))
  const pathOf = (name: string) => join(folder, name, 'game-project.json')
  for (const { path } of loadRecentProjects()) forgetRecent(path)
  for (const name of games.toReversed()) {
    // One that is gone cannot be chosen.
    mkdirSync(dirname(pathOf(name)))
    writeFileSync(pathOf(name), JSON.stringify({ name }))
    recordRecentProject({ path: pathOf(name), name, caption: '', sceneCount: 1 })
  }
  const view = new WelcomeView()
  const window = new Adw.Window({ content: view, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  const heard: string[] = []
  const hears =
    (what: string) =>
    (...args: unknown[]): never =>
      void heard.push([what, ...args.filter((arg) => typeof arg === 'string')].join(' ')) as never
  const page = new StartPage({
    window,
    view: () => view,
    projects: {
      create: hears('create'),
      load: hears('load'),
      openFromDialog: hears('from dialog'),
      openTemplate: hears('template'),
    },
    earlierDays: { list: () => [], writeTo: () => false },
    toasts: { showDeleted: hears('deleted'), showNotice: hears('notice'), somethingChanged: hears('changed') },
    pick: (path, open) => {
      hears('pick')(path)
      open()
    },
    newGame: hears('new game'),
  })
  const signals = new SignalScope()
  page.start(signals)
  const dialog = () => window.get_visible_dialog()
  const emit = view.emit.bind(view) as unknown as (signal: string, ...args: string[]) => void
  return {
    pathOf,
    emit,
    heard: () => heard.splice(0),
    isListed: (name: string) => loadRecentProjects().some(({ path }) => path === pathOf(name)),
    /** What the dialog over the page is called, which is closed again; `null` without one. */
    dialogAfter(present: (page: StartPage) => void): string | null {
      present(page)
      const title = dialog()?.title ?? null
      dialog()?.force_close()
      return title
    },
    /** Choose `name` in the list of all games. */
    chooseOfAll(name: string): void {
      page.presentAllGames()
      const open = dialog()
      if (!open) throw new Error('The list of all games did not open')
      const row = rowsIn(open).find(({ title }) => title === name)
      if (!row) throw new Error(`no “${name}”, only ${rowsIn(open).map(({ title }) => title)}`)
      row.emit('activated')
    },
    /** The window goes, and nobody is listened to any more. */
    leave: () => signals.disconnectAll(),
    close() {
      window.destroy()
      // On the list they would be games that are gone, for every spec after this one.
      for (const name of games) forgetRecent(pathOf(name))
      rmSync(folder, { recursive: true, force: true })
    },
  }
}
