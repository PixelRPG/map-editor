/** The widget half of `friends-at-picture.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Gtk from '@girs/gtk-4.0'
import { colourAt, packedChange, type Picture } from '@pixelrpg/drawing'
import { AwarenessManager, type AwarenessMessage, createSpriteSetPixelsOp } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import type { PicturePage } from '@pixelrpg/gjs'

import { drawLook } from '../services/draw-figure.ts'
import { friendsAt } from '../services/draw-on-picture.ts'
import { movesInGame } from '../services/moves-in-game.ts'
import type { PicturePlace, PiecePlace } from '../services/picture-edits.ts'
import type { ProjectStore } from '../services/project-store.ts'
import type { ProjectSyncSession } from '../services/project-store-broadcast.ts'
import { settle } from './every-page.probe.ts'
import { openBoth, SIGN } from './proposal.probe.ts'

export { hasDisplay } from './display.probe.ts'

interface CanvasInternals {
  _showHover(place: { row: number; column: number } | null): void
  _onFingers(count: number): void
  _touch(x: number, y: number): void
  _end(): void
  _onKey(key: number, held: number): boolean
  readonly _friendPens: readonly { name: string; place: { row: number; column: number } }[]
  readonly _view: { zoom: number; x: number; y: number }
}

/** A friend in the game of `store`, who can have a page of their own. */
export function friendOf(store: ProjectStore, name: string, color: string) {
  const line = (send: () => AwarenessManager) => (message: AwarenessMessage) =>
    send().handleInbound(JSON.parse(JSON.stringify(message)))
  const own: AwarenessManager = new AwarenessManager({
    localPeerId: 'me',
    localInfo: { displayName: 'Me', color: '#3584e4' },
    send: line(() => friend),
  })
  const friend: AwarenessManager = new AwarenessManager({
    localPeerId: name,
    localInfo: { displayName: name, color },
    send: line(() => own),
  })
  friend.announce()
  own.announce()
  store.setCollabSession({ awareness: own, pictureTurn: {}, sendProjectOp() {} } as unknown as ProjectSyncSession)
  const people = () => friend
  return {
    /** Where the friend sees us. */
    sees: () => friend.getPeer('me')?.cursor ?? null,
    opens: (...places: (PicturePlace | PiecePlace)[]) =>
      friendsAt({ resource: store.resource, people } as unknown as ProjectStore, places),
  }
}

export const canvasOf = (page: PicturePage) => page.canvas as unknown as CanvasInternals
export const discsOf = (page: PicturePage) => (page as unknown as { _friend_discs: Gtk.Widget })._friend_discs

/** A friend comes to the sign somebody has open, and goes; then both are at one figure. */
export async function meetAtPictures() {
  const both = await openBoth()
  const { store, window } = both
  const mia = friendOf(store, 'Mia', '#d2504f')
  const page = await both.openPage(SIGN)
  const [canvas, discs] = [canvasOf(page), discsOf(page)]
  const words = () => (discs.get_mapped() ? discs.get_tooltip_text() : null)
  const pens = () => canvas._friendPens.map(({ name, place }) => `${name} ${place.column},${place.row}`)
  const alone = words()
  const hers = mia.opens(SIGN)
  const leave = hers.come(() => {})
  await until(() => words() !== null)
  const here = [words(), ...pens()]
  const seen: string[] = []
  const see = async (column: number, row: number) => {
    await until(() => mia.sees()?.x === column && mia.sees()?.y === row)
    seen.push(`${mia.sees()?.x},${mia.sees()?.y}`)
  }
  // The friend draws, and then we do: with the mouse, a finger and the keys.
  await until(() => {
    hers.tell(0, { row: 2, column: 3 })
    return pens().length > 0
  })
  const drawing = pens()
  canvas._showHover({ row: 1, column: 5 })
  await see(5, 1)
  canvas._showHover(null)
  await see(-1, -1)
  const { zoom, x, y } = canvas._view
  canvas._onFingers(1)
  canvas._touch(x + 6.5 * zoom, y + 2.5 * zoom)
  canvas._end()
  canvas._onFingers(0)
  canvas._showHover(null)
  await see(6, 2)
  canvas._onKey(0xff51, 0)
  await see(5, 2)
  leave()
  await until(() => words() === null)
  const left = pens()
  await both.leave(page)
  // Once the page let go of everything, a moment after it slid away.
  await until(() => mia.sees()?.sceneId === '')
  const isGone = mia.sees()?.sceneId === ''

  const figure = { spriteSetId: 'people-child', spriteId: 0 }
  void drawLook(store, window, figure.spriteSetId)
  await until(() => !!both.page())
  settle()
  const child = both.page() as PicturePage
  const again = mia.opens(figure)
  const leaveChild = again.come(() => {})
  again.tell(0, { row: 1, column: 1 })
  await until(() => discsOf(child).get_visible())
  // The first tile of the sheet is not the picture the page begins with.
  const pensAt = () =>
    Array.from({ length: 12 }, (_, at) => {
      child.goTo(at)
      return canvasOf(child)._friendPens.length
    })
  await until(() => pensAt().includes(1))
  const isOnOne = { pens: pensAt().filter((count) => count > 0), isHere: discsOf(child).get_visible() }
  leaveChild()
  await both.leave(child)
  both.close()
  return { alone, here, drawing, seen, left, isGone, isOnOne }
}

interface Playing {
  _walk_button: { emit(signal: 'clicked'): void; isPlaying: boolean }
  _in_game: { setMoment(picture: Picture | null, isMirrored?: boolean): void }
}

/** The picture moves in the small view, and a friend draws on it: what is played from then on. */
export async function drawWhileItMoves() {
  const both = await openBoth()
  const { store } = both
  movesInGame(store, SIGN)?.choose({ way: 'bobs', speed: 'fast' })
  const page = await both.openPage(SIGN)
  const { _walk_button: walk, _in_game: view } = page as unknown as Playing
  let played: Picture[] = []
  const show = view.setMoment.bind(view)
  view.setMoment = (picture, isMirrored) => {
    if (picture) played.push(picture)
    show(picture, isMirrored)
  }
  if (!walk.isPlaying) walk.emit('clicked')
  const isRed = (picture: Picture) => {
    const all = Array.from({ length: picture.width * picture.height }, (_, at) => at)
    return all.some((at) => colourAt(picture, at % picture.width, Math.floor(at / picture.width)) === '#12ab34')
  }
  await until(() => played.length > 2)
  const before = played.some(isRed)
  // Our own hand is down meanwhile.
  page.canvas.emit('stroke-began', 1, 9)
  store.applyRemoteProjectOp(
    createSpriteSetPixelsOp({
      peerId: 'Mia',
      seq: 1,
      ...SIGN,
      edit: 'mia-1',
      turn: 1,
      pixels: packedChange({ cells: [[-3, 6, '#12ab34']] }),
    }),
  )
  await until(() => isRed(page.picture))
  played = []
  await until(() => played.length > 3)
  const after = played.slice(1).every(isRed)
  const shapes = new Set(played.map(({ data }) => data.join())).size
  page.canvas.emit('stroke-ended')
  await both.leave(page)
  both.close()
  return { before, after, isMoving: shapes > 1 }
}
