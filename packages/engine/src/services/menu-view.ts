import { type Graphic, type PointerEvent, type Scene, ScreenElement, vec } from 'excalibur'
import { type LocalizedText, resolveText } from '../types/data/LocalizedText.ts'
import type { MenuPage, MenuRow, MenuValue, SpriteRef } from '../types/MenuPage.ts'
import { type AskFrame, AskGraphic } from './ask-graphic.ts'
import { playerPlateGraphic } from './hero-ring.ts'
import { PIXEL_LINE_HEIGHT } from './pixel-text.ts'
import { addPlayerPlate, PLATE_SIZE } from './player-plate.ts'
import {
  MENU_PADDING,
  MENU_PICTURE_SIZE,
  MENU_PICTURE_X,
  type MenuLayout,
  menuLayout,
  menuRowRect,
  menuRowsShown,
  roomyMenuLayout,
} from './menu-layout.ts'
import {
  MENU_ARROW_HEIGHT,
  MENU_ARROW_WIDTH,
  type MenuRowKind,
  type MenuRowLook,
  rasterMenuArrow,
  rasterMenuRow,
  rasterMenuWindow,
} from './menu-raster.ts'
import { pixelAdvance as advance } from './pixel-font.ts'
import type { DrawnSkin } from './scene-skin.ts'
import { coveredUi, type SceneSurface } from './scene-ui.ts'
import { TITLE_PAGE } from './title-menu.ts'
import { onRect } from './touch-layout.ts'
import type { UiRect } from './ui-anchor.ts'
import type { UiInset } from './ui-inset.ts'

/** Over everything else a run draws. */
const Z = 1100

/** Everything the picture of a page depends on. */
export interface MenuDrawnFor {
  readonly page: MenuPage
  readonly surface: SceneSurface
  readonly inset: UiInset
  readonly covered: readonly UiRect[]
  /** What the window keeps off as well, in UI pixels. */
  readonly keptFree: readonly UiRect[]
  readonly skin: DrawnSkin
  readonly locale: string
  /** The language of a text that is not there in `locale`. */
  readonly fallback: string
  /** A picture of the project's sheets; absent, or `undefined` for one that is not there: the row shows none. */
  readonly sprite?: (ref: SpriteRef) => Graphic | undefined
}

/** A picture on the screen; `frame.rows[0].idle` is what it shows. */
interface Piece {
  readonly element: ScreenElement
  readonly frame: AskFrame
}

/** `x` and `y` are device pixels from the corner of the row. */
interface RowPicture {
  readonly element: ScreenElement
  readonly x: number
  readonly y: number
}

interface RowPiece extends Piece {
  /** Beside the words, on its own: a sheet's picture need not be readable to a canvas. */
  readonly picture: RowPicture | null
  /** Drawn when first needed. */
  readonly looks: Partial<Record<MenuRowLook, HTMLCanvasElement | null>>
}

export interface DrawnMenu {
  readonly drawnFor: MenuDrawnFor
  readonly layout: MenuLayout
  readonly window: Piece
  readonly up: Piece
  readonly down: Piece
  /** Whose page it is, beside the title. */
  readonly plate: ScreenElement | null
  readonly rows: readonly RowPiece[]
  /** The first row on screen. */
  first: number
  /** What the rows show now: first row, cursor and the row held down. */
  shown: readonly [number, number, number | null] | null
}

/** Lay the page out and draw its window. The rows get their looks from {@link showMenuRows}. */
export function drawMenu(scene: Scene, drawnFor: MenuDrawnFor): DrawnMenu {
  const { page, surface, skin, locale, fallback } = drawnFor
  const { ratio } = surface
  const word = (text: LocalizedText | undefined) => text && resolveText(text, locale, fallback)
  const words = {
    title: word(page.title),
    hasPictures: page.rows.some(({ picture, player }) => picture || player),
    rows: page.rows.map(({ label, value, details, disabled, square }) => ({
      label: word(label) ?? '',
      value: value && ('text' in value ? { text: word(value.text) ?? '' } : value),
      details: details?.map(({ icon, text }) => ({ icon, text: word(text) ?? '' })),
      reason: word(disabled),
      square: square && { fields: square.fields.length, instead: word(square.instead) ?? '' },
    })),
  }
  const lay = page.id === TITLE_PAGE ? roomyMenuLayout : menuLayout
  const layout = lay({ ...surface, reserved: [...coveredUi(scene), ...drawnFor.keptFree] }, words, advance)
  const { k, list, window } = layout
  const arrow = { x: list.x + ((list.width / k - MENU_ARROW_WIDTH) >> 1) * k, width: MENU_ARROW_WIDTH * k }
  const height = MENU_ARROW_HEIGHT * k
  const at = (y: number): UiRect => ({ ...arrow, y, height })
  return {
    drawnFor,
    layout,
    window: add(scene, `${page.id}-window`, window, ratio, Z, rasterMenuWindow(skin, layout, advance)),
    up: add(scene, `${page.id}-up`, at(list.y - height - 2 * k), ratio, Z + 1, rasterMenuArrow(skin, k, 'up')),
    down: add(
      scene,
      `${page.id}-down`,
      at(list.y + list.height + 2 * k),
      ratio,
      Z + 1,
      rasterMenuArrow(skin, k, 'down'),
    ),
    plate: page.of ? addPlayerPlate(scene, page.of.number, plateAt(layout, ratio)) : null,
    rows: page.rows.map(({ id, picture, player }, i) => ({
      ...add(scene, `${page.id}-${id}`, menuRowRect(layout, i, 0), ratio, Z + 1, null),
      picture: rowPicture(
        scene,
        player ? playerPlateGraphic(player) : picture && drawnFor.sprite?.(picture),
        layout.rows[i].height,
        k,
        ratio,
      ),
      looks: {},
    })),
    first: 0,
    shown: null,
  }
}

/** Put the rows in their places in the looks they have now, drawing only a look nobody has seen yet. */
export function showMenuRows(drawn: DrawnMenu, held: number | null): void {
  const { layout, first, shown } = drawn
  const { skin, surface, page } = drawn.drawnFor
  const { rows } = page
  // Words never look chosen: on a page to be read the cursor only marks how far one is.
  const cursor = isMenuStop(rows[page.cursor]) ? page.cursor : -1
  if (shown && shown[0] === first && shown[1] === cursor && shown[2] === held) return
  drawn.shown = [first, cursor, held]
  const end = first + menuRowsShown(layout, first)
  drawn.up.element.graphics.isVisible = first > 0
  drawn.down.element.graphics.isVisible = end < rows.length
  drawn.rows.forEach(({ element, frame, looks, picture }, i) => {
    const visible = i >= first && i < end
    element.graphics.isVisible = visible
    if (picture) picture.element.graphics.isVisible = visible
    if (!visible) return
    const { x, y, width } = menuRowRect(layout, i, first)
    element.pos = vec(x / surface.ratio, y / surface.ratio)
    if (picture) picture.element.pos = vec((x + picture.x) / surface.ratio, (y + picture.y) / surface.ratio)
    const look = i === held && canPickRow(rows[i]) ? 'held' : i === cursor ? 'selected' : 'idle'
    if (looks[look] === undefined) {
      looks[look] = rasterMenuRow(
        skin,
        layout.rows[i],
        width,
        layout.k,
        look,
        kindOf(rows[i]),
        advance,
        rows[i].square?.fields,
      )
    }
    frame.rows[0].idle = looks[look] ?? null
  })
}

/** Which way a press on a row with a `value` goes: the side it lands on, or on to the next word. */
export function menuStepAt({ layout }: DrawnMenu, value: MenuValue, x: number): -1 | 1 {
  return 'level' in value && x < layout.list.x + layout.list.width / 2 ? -1 : 1
}

/** Whether a press on `row` does anything. */
export function canPickRow(row: MenuRow): boolean {
  return kindOf(row) === 'button'
}

/** Whether the cursor can stand on `row`. One that cannot be picked now says why; words are only there to be read, but for those that wait. */
export function isMenuStop(row: MenuRow | undefined): boolean {
  return row !== undefined && (row.kind !== 'text' || row.isWaiting === true)
}

function kindOf({ kind, disabled }: MenuRow): MenuRowKind {
  return kind ?? (disabled === undefined ? 'button' : 'disabled')
}

/** Move the rows until `first` is the first one shown, as far as the page goes. */
export function scrollMenu(drawn: DrawnMenu, first: number): void {
  drawn.first = Math.max(0, Math.min(first, drawn.layout.lastFirst))
}

/** Where a pointer is, in device pixels. */
export function menuPoint({ drawnFor }: DrawnMenu, { screenPos }: PointerEvent): { x: number; y: number } {
  const { ratio } = drawnFor.surface
  return { x: screenPos.x * ratio, y: screenPos.y * ratio }
}

/** The row a pointer is on; what is drawn is what can be hit. */
export function menuRowAt(drawn: DrawnMenu, event: PointerEvent): number | null {
  const { layout, first } = drawn
  const { x, y } = menuPoint(drawn, event)
  const end = first + menuRowsShown(layout, first)
  for (let i = first; i < end; i++) if (onRect(menuRowRect(layout, i, first), x, y)) return i
  return null
}

/** Whether a page drawn for `a` is right for `b`. */
export function sameMenuDrawing(a: MenuDrawnFor, b: MenuDrawnFor): boolean {
  const [from, to] = [a.surface.viewport, b.surface.viewport]
  return (
    a.page === b.page &&
    a.skin === b.skin &&
    a.locale === b.locale &&
    a.fallback === b.fallback &&
    a.inset === b.inset &&
    a.covered === b.covered &&
    sameRects(a.keptFree, b.keptFree) &&
    a.surface.ratio === b.surface.ratio &&
    from.width === to.width &&
    from.height === to.height &&
    from.x === to.x &&
    from.y === to.y &&
    from.k === to.k
  )
}

function sameRects(a: readonly UiRect[], b: readonly UiRect[]): boolean {
  if (a === b) return true
  return a.length === b.length && a.every((rect, i) => sameRect(rect, b[i]))
}

function sameRect(a: UiRect, b: UiRect): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

function add(
  scene: Scene,
  name: string,
  { x, y, width, height }: UiRect,
  ratio: number,
  z: number,
  image: HTMLCanvasElement | null,
): Piece {
  const frame: AskFrame = {
    rows: [{ idle: image, highlighted: null, y: 0, width, height }],
    highlight: -1,
    width,
    height,
    ratio,
  }
  const element = new ScreenElement({ name, pos: vec(x / ratio, y / ratio), z, anchor: vec(0, 0) })
  element.graphics.use(new AskGraphic(frame))
  scene.add(element)
  return { element, frame }
}

/** `graphic` in the picture's square of a row, as large as whole device pixels allow. */
function rowPicture(
  scene: Scene,
  graphic: Graphic | null | undefined,
  rowHeight: number,
  k: number,
  ratio: number,
): RowPicture | null {
  if (!graphic) return null
  const box = MENU_PICTURE_SIZE * k
  const fit = box / Math.max(graphic.width, graphic.height)
  const scale = fit >= 1 ? Math.floor(fit) : fit
  const element = new ScreenElement({
    name: 'menu-picture',
    z: Z + 2,
    anchor: vec(0, 0),
    scale: vec(scale / ratio, scale / ratio),
  })
  element.graphics.use(graphic)
  scene.add(element)
  const inBox = (size: number) => Math.floor((box - size * scale) / 2)
  return {
    element,
    x: MENU_PICTURE_X * k + inBox(graphic.width),
    y: Math.floor((rowHeight * k - box) / 2) + inBox(graphic.height),
  }
}

/** At the end of the title line; the titles of such pages are short. */
function plateAt({ window, k }: MenuLayout, ratio: number) {
  return {
    x: window.x + window.width - (MENU_PADDING + PLATE_SIZE) * k,
    y: window.y + (MENU_PADDING - ((PLATE_SIZE - PIXEL_LINE_HEIGHT) >> 1)) * k,
    k,
    ratio,
    z: Z + 2,
  }
}

/** Take the page off the screen. */
export function eraseMenu({ window, up, down, plate, rows }: DrawnMenu): void {
  plate?.kill()
  for (const { element } of [window, up, down, ...rows]) element.kill()
  for (const { picture } of rows) picture?.element.kill()
}
