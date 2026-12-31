// Pure atlas-surface geometry: how big a scene's map is in atlas space and
// where a card finds a free place. Where each map is drawn is `atlas-layout.ts`'s
// job, and turning that into surface pixels at the current zoom
// `atlas-camera.ts`'s. GTK-free so it can be unit-tested (the canvas
// subclasses `Adw.Bin`).

/** The scene fields the surface geometry reads — `SampleScene` satisfies it. */
export interface SceneBox {
  x: number
  y: number
  tilePx: number
  rows: string[]
  cols?: number
  previewRows?: number
}

/** A scene's bounding box on the atlas surface, in surface pixels. */
export interface SceneRect {
  x: number
  y: number
  w: number
  h: number
}

/**
 * A scene card's rendered size. Real-project scenes carry no terrain rows
 * — fall back to the `cols`/`previewRows` card geometry so the surface
 * still spans them.
 */
export function sceneGeometry(scene: SceneBox): { w: number; h: number } {
  const cols = scene.rows[0]?.length || scene.cols || 0
  const rows = scene.rows.length || scene.previewRows || 0
  return { w: cols * scene.tilePx, h: rows * scene.tilePx }
}

/** Every scene's bounding box, in scene order — feeds the overview minimap. */
export function sceneRects(scenes: readonly SceneBox[]): SceneRect[] {
  return scenes.map((scene) => ({ x: scene.x, y: scene.y, ...sceneGeometry(scene) }))
}

const isDrawn = (rect: SceneRect): boolean => rect.w > 0 && rect.h > 0

/** Whether two rects are closer than `gap`; a rounding error is no overlap. */
function isTooClose(a: SceneRect, b: SceneRect, gap: number): boolean {
  const apartX = Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w)
  const apartY = Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h)
  return Math.max(apartX, apartY) < gap - 0.001
}

/**
 * Where a new card of `size` goes: with its middle at `middle`, or as near to
 * that as it is at least `gap` away from all `others`. Never left of or above
 * `min`. There is always a place: to the right of them all.
 */
export function nearestFreePlace(
  size: { w: number; h: number },
  middle: { x: number; y: number },
  others: readonly SceneRect[],
  { gap, min }: { gap: number; min: { x: number; y: number } },
): SceneRect {
  const cards = others.filter(isDrawn)
  const x = Math.max(min.x, middle.x - size.w / 2)
  const y = Math.max(min.y, middle.y - size.h / 2)
  // The nearest place is where it was wanted, or up against one or two of the others.
  const columns = [x, ...cards.flatMap((card) => [card.x - gap - size.w, card.x + card.w + gap])]
  const rows = [y, ...cards.flatMap((card) => [card.y - gap - size.h, card.y + card.h + gap])]
  const nearestFirst = (values: number[], from: number, least: number) =>
    values.filter((value) => value >= least).sort((a, b) => Math.abs(a - from) - Math.abs(b - from))
  const nearRows = nearestFirst(rows, y, min.y)
  let nearest: { place: SceneRect; way: number } | null = null
  // Among many cards there are thousands of places: what lies farther than a free one is not looked at.
  for (const column of nearestFirst(columns, x, min.x)) {
    if (nearest && Math.abs(column - x) >= nearest.way) break
    for (const row of nearRows) {
      const way = Math.hypot(column - x, row - y)
      if (nearest && way >= nearest.way) break
      const place = { x: column, y: row, ...size }
      if (!cards.some((card) => isTooClose(place, card, gap))) nearest = { place, way }
    }
  }
  return nearest?.place ?? { x, y, ...size }
}

/**
 * The selection that survives a world change: the same scene while the
 * new world still holds it, otherwise nothing. A project closed, a map
 * deleted or a different project opened must not leave a selection
 * behind — the card carrying it is gone, but the connection overlay
 * would keep its lines lit and the selection bar would go on naming a
 * map the user cannot see or reach (REDESIGN.md § 4.2).
 */
export function survivingSelection(selected: string | null, sceneIds: readonly string[]): string | null {
  if (!selected) return null
  return sceneIds.includes(selected) ? selected : null
}

/**
 * Travel, in px, below which a press on the backdrop counts as a tap
 * rather than the start of a pan. Matches GTK's own drag threshold, so a
 * finger resting on glass does not read as a pan.
 */
export const TAP_SLOP_PX = 8

/**
 * Whether a drag that moved `(dx, dy)` from its press was a tap. A tap on
 * empty backdrop drops the selection; anything further is a pan.
 */
export function isTap(dx: number, dy: number, slop: number = TAP_SLOP_PX): boolean {
  return Math.hypot(dx, dy) < slop
}

/**
 * New scroll offset that lifts the span `[offset, offset + size]` clear
 * of a `reserve`-px band floating over the bottom of the viewport (the
 * phone's selection pill). Never scrolls the span's own top out of view,
 * so a card taller than the free area keeps its title visible, and never
 * leaves the adjustment's `[0, upper - pageSize]` range.
 */
export function scrollClearOfBottom(
  scroll: number,
  offset: number,
  size: number,
  pageSize: number,
  upper: number,
  reserve: number,
): number {
  const overlap = offset + size - (scroll + pageSize - reserve)
  if (overlap <= 0) return scroll
  const wanted = Math.min(scroll + overlap, offset)
  return Math.max(scroll, Math.min(upper - pageSize, wanted))
}

/**
 * The map an arrow key goes to from `from`: the nearest one on that side, where
 * one straight ahead comes before one far off to the side. `null` where there is none.
 */
export function neighbourOf(
  rects: ReadonlyMap<string, SceneRect>,
  from: string,
  [dx, dy]: readonly [dx: number, dy: number],
): string | null {
  const start = rects.get(from)
  if (!start) return null
  const middle = ({ x, y, w, h }: SceneRect) => ({ x: x + w / 2, y: y + h / 2 })
  const here = middle(start)
  let nearest: { id: string; way: number } | null = null
  for (const [id, rect] of rects) {
    const there = middle(rect)
    const ahead = (there.x - here.x) * dx + (there.y - here.y) * dy
    const aside = Math.abs((there.x - here.x) * dy) + Math.abs((there.y - here.y) * dx)
    const way = ahead + 2 * aside
    if (id !== from && ahead > 0 && (!nearest || way < nearest.way)) nearest = { id, way }
  }
  return nearest?.id ?? null
}

/** The part of `rect` that `view` shows, and `ahead` px around it, in parts of 1 of `rect`; `null` for none of it. */
export function seenPart(rect: SceneRect, view: SceneRect, ahead = 0): SceneRect | null {
  const [left, top] = [Math.max(rect.x, view.x - ahead), Math.max(rect.y, view.y - ahead)]
  const right = Math.min(rect.x + rect.w, view.x + view.w + ahead)
  const bottom = Math.min(rect.y + rect.h, view.y + view.h + ahead)
  if (right <= left || bottom <= top) return null
  return {
    x: (left - rect.x) / rect.w,
    y: (top - rect.y) / rect.h,
    w: (right - left) / rect.w,
    h: (bottom - top) / rect.h,
  }
}
