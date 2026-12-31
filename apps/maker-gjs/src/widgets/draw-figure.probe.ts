/** The widget half of `draw-figure.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { colourAt } from '@pixelrpg/drawing'
import { until } from '@pixelrpg/engine/until'
import type { PicturePage } from '@pixelrpg/gjs'

import { copyEntity } from '../services/entity-copy.ts'
import { find, isButton, isPage } from './draw-new-figure.probe.ts'
import { draw } from './draw-picture.probe.ts'
import { openGame, settle } from './every-page.probe.ts'

export { hasDisplay } from './display.probe.ts'

const RED = '#c03a40'
const HERO = 'hero'

interface Colours {
  _near_colours: { emit(name: string, colour: string): void }
}

/** A second one of the hero, called "Robin", on its page in the Library, and the way from there to the drawing page. */
export async function openTwin(size?: { width: number; height: number }, pencil = 'Draw on this figure') {
  const game = await openGame(size, undefined, false)
  const { window, parts } = game
  const store = parts._projectStore
  const twin = copyEntity(store, HERO, 'Robin')?.id ?? ''
  game.act('mode', 'library')
  const show = async (id: string) => {
    await until(() => {
      parts._library_view.castView.focusCharacter(id)
      settle()
      return penOf() !== null
    })
  }
  const isPencil = (widget: Gtk.Widget): widget is Gtk.Button =>
    widget instanceof Gtk.Button && widget.tooltipText === pencil && widget.get_mapped()
  const penOf = () => find(window, isPencil)
  const visible = () => window.get_visible_dialog()
  return {
    ...game,
    store,
    twin,
    show,
    /** Tap the pencil. Answers the question, or the page where nobody is asked. */
    async tap(): Promise<Adw.AlertDialog | PicturePage> {
      penOf()?.emit('clicked')
      await until(() => visible() instanceof Adw.AlertDialog || find(visible(), isPage) !== null)
      settle()
      const asked = visible()
      return asked instanceof Adw.AlertDialog ? asked : (find(asked, isPage) as PicturePage)
    },
    async answer(asked: Adw.AlertDialog, words: string): Promise<PicturePage> {
      find(asked, isButton(words))?.emit('clicked')
      await until(() => find(visible(), isPage) !== null)
      settle()
      return find(visible(), isPage) as PicturePage
    },
    async leave(page: PicturePage) {
      page.activate_action('picture.done', null)
      await until(() => visible() === null)
    },
  }
}

/** Draw on a second hero: nowhere after all, on both, on this one alone, and once more. */
export async function drawTwin() {
  const { store, twin, show, tap, answer, leave, close } = await openTwin()
  const lookOf = (id: string) =>
    String(
      store
        .entities()
        .find((one) => one.id === id)
        ?.components.find(({ type }) => type === 'visual')?.spriteSetId,
    )
  /** What the first dot of the figure from the front is, for both. */
  const dots = () =>
    [HERO, twin].map((id) => {
      const spriteSetId = lookOf(id)
      const roles = store.resource?.spriteSets.get(spriteSetId)?.data?.characterAnimations ?? []
      const spriteId = roles.find((role) => role.id === 'idle-down')?.frames[0].spriteId ?? -1
      const picture = store.pictures.read({ spriteSetId, spriteId })
      return picture && [1, 2].map((x) => colourAt(picture, x, 15) === RED)
    })
  const drawAt = async (page: PicturePage, column: number) => {
    ;(page as unknown as Colours)._near_colours.emit('colour-chosen', RED)
    draw(page, [column, 15])
    await leave(page)
  }
  const wornBy = (figure: string) =>
    store
      .items()
      .find(({ id }) => id === 'apron')
      ?.look?.sheets?.find((sheet) => sheet.figure === figure)?.spriteSetId
  const before = lookOf(HERO)
  // It is no import for the person: they see the copy on the page.
  const notices: string[] = []
  store.on('notice', ({ kind }) => notices.push(kind))
  await show(twin)

  const asked = (await tap()) as Adw.AlertDialog
  const why = asked.body
  asked.close()
  settle()
  const afterCancel = lookOf(twin) === before

  await drawAt(await answer((await tap()) as Adw.AlertDialog, 'Everywhere'), 1)
  const both = { dots: dots(), isShared: lookOf(twin) === before }

  await drawAt(await answer((await tap()) as Adw.AlertDialog, 'Only here'), 2)
  const own = lookOf(twin)
  const sheet = store.resource?.spriteSets.get(own)?.data
  const alone = { dots: dots(), isShared: own === before, hero: lookOf(HERO) === before }

  await until(() => {
    settle()
    return (store.resource?.spriteSets.get(own)?.data?.sprites.length ?? 0) > 0
  })
  await show(twin)
  const again = await tap()
  const isAskedAgain = again instanceof Adw.AlertDialog
  if (!isAskedAgain) await leave(again)
  const clothes = wornBy(own) !== undefined && wornBy(own) === wornBy(before)
  close()
  return { why, notices, afterCancel, both, alone, name: sheet?.name, clothes, isAskedAgain }
}
