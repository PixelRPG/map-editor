/** The widget half of `own-steps.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type Adw from '@girs/adw-1'
import type Gio from '@girs/gio-2.0'
import type Gtk from '@girs/gtk-4.0'
import { colourAt, packedChange, type Picture } from '@pixelrpg/drawing'
import { createSpriteSetPixelsOp, isOwnMovement, movementOf } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import type { PicturePage } from '@pixelrpg/gjs'

import { stepsOn } from '../services/draw-on-picture.ts'
import { movesInGame } from '../services/moves-in-game.ts'
import { openBoth, SIGN } from './proposal.probe.ts'

export { hasDisplay } from './display.probe.ts'

interface PageInternals {
  readonly _steps: { begin(): boolean; goTo(at: number): boolean; readonly id: string | null }
  readonly _own_steps: Gtk.Widget & { readonly _add: Gtk.Button }
  readonly _actions: Gio.SimpleActionGroup
  _colours: { readonly colour: string }
}

/** Steps drawn for the sign on the real page, in a real game: what the file says of them, and what Undo gives back. */
export async function drawStepsOfTheSign() {
  const both = await openBoth()
  const { store } = both
  const page: PicturePage = await both.openPage(SIGN)
  const inside = page as unknown as PageInternals
  const row = inside._own_steps
  const said = () => {
    const moves = movementOf(store.resource?.spriteSets.get(SIGN.spriteSetId)?.data, SIGN.spriteId)
    return isOwnMovement(moves) ? moves.steps.map(({ rows }) => (rows ? 'drawn' : 'as the picture')) : moves
  }
  const at = (picture: Picture | null, x = 0, y = 0) => picture && colourAt(picture, x, y)
  const corners = () =>
    stepsOn(store, SIGN)
      ?.list()
      .map(({ picture }) => at(picture)) ?? []
  const paint = (column: number) => {
    page.canvas.emit('stroke-began', column, 0)
    page.canvas.emit('stroke-ended')
  }

  movesInGame(store, SIGN)?.choose({ way: 'bobs', speed: 'usual' })
  page.readAgain()
  const ready = [row.get_visible(), said()]
  inside._steps.begin()
  await until(() => row.get_mapped())
  // They begin as it floated until now.
  const begun = said()
  const before = at(page.picture)
  paint(0)
  const red = inside._colours.colour
  const painted = { step: corners(), picture: at(store.pictures.read(SIGN)), page: at(page.picture) }
  // A friend draws on the picture itself where the step has nothing of its own, and it is in both.
  store.applyRemoteProjectOp(
    createSpriteSetPixelsOp({
      peerId: 'Mia',
      seq: 1,
      ...SIGN,
      edit: 'mia-1',
      turn: 1,
      pixels: packedChange({ cells: [[7, 1, '#12ab34']] }),
    }),
  )
  await until(() => at(page.picture, 15, 1) === '#12ab34')
  const withFriend = [at(page.picture), at(page.picture, 15, 1)]
  const undo = () => page.activate_action('picture.undo', null)
  undo()
  const unpainted = [at(page.picture), at(page.picture, 15, 1)]
  undo()
  const back = [row.get_visible(), said()]
  await both.leave(page)
  both.close()
  return { ready, begun, before, red, painted, withFriend, unpainted, back }
}

/** The page of the sign is open while an assistant draws steps for it, and the person takes them back in the message. */
export async function assistantDrawsForTheSign() {
  const both = await openBoth()
  const page = await both.openPage(SIGN)
  const inside = page as unknown as PageInternals
  const row = inside._own_steps
  const { _liveToasts: toasts } = (both.window as unknown as { _toasts: { _liveToasts: ReadonlySet<Adw.Toast> } })
    ._toasts
  const moves = {
    before: null,
    after: {
      steps: [
        { id: 'picture', duration: 400 },
        { id: 'a', duration: 400, x: 0, y: 0, rows: ['a'], colours: { a: '#d2504f' } },
      ],
    },
  }
  const isBare = !row.get_visible()
  const outcome = await both.window.assistant.do({ do: 'steps', place: SIGN, moves })
  await until(() => row.get_mapped())
  const isToUndo = inside._actions.lookup_action('undo')?.get_enabled()
  const [toast] = [...toasts]
  const words = (toast?.get_custom_title() as Gtk.Label | null)?.get_label() ?? toast?.get_title()
  toast?.emit('button-clicked')
  await until(() => !row.get_visible())
  const back = movementOf(both.store.resource?.spriteSets.get(SIGN.spriteSetId)?.data, SIGN.spriteId)
  await both.leave(page)
  both.close()
  return { isBare, isDone: 'step' in outcome, isToUndo, words, back }
}
