import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gtk from '@girs/gtk-4.0'

/** What rounding may take away. */
const SLACK = 1

const typeOf = (widget: Gtk.Widget): string => GObject.type_name_from_instance(widget as never) ?? ''

function* childrenOf(widget: Gtk.Widget): Generator<Gtk.Widget> {
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) yield child
}

function* shownIn(widget: Gtk.Widget): Generator<Gtk.Widget> {
  for (const child of childrenOf(widget)) {
    if (child.get_mapped() && child.get_child_visible() && child.get_opacity() > 0) yield child
  }
}

function wordsOf(widget: Gtk.Widget): string {
  if (widget instanceof Gtk.Label) return widget.get_text()
  return widget.get_tooltip_text() ?? [...shownIn(widget)].map(wordsOf).filter(Boolean).join(' ')
}

/** Its words and where it is, for a person who has to find it. */
function tell(widget: Gtk.Widget): string {
  const names: string[] = []
  for (let up: Gtk.Widget | null = widget; up && names.length < 5; up = up.get_parent()) names.push(typeOf(up))
  return `"${wordsOf(widget).slice(0, 60)}" ${widget.get_mapped() ? '' : 'hidden '}${names.join(' < ')}`
}

/** Where `widget` lies on `root`: left, top, right, bottom. */
function placeOf(widget: Gtk.Widget, root: Gtk.Widget): [number, number, number, number] | null {
  const [ok, bounds] = widget.compute_bounds(root) as [boolean, Graphene.Rect]
  return ok
    ? [bounds.get_x(), bounds.get_y(), bounds.get_x() + bounds.get_width(), bounds.get_y() + bounds.get_height()]
    : null
}

/** How many pixels are missing for the least `widget` can do with. */
function lacks(widget: Gtk.Widget): [across: number, down: number] {
  const width = widget.get_allocated_width()
  const [across] = widget.measure(Gtk.Orientation.HORIZONTAL, -1)
  const margins = widget.get_margin_start() + widget.get_margin_end()
  const isAcross = widget.get_request_mode() !== Gtk.SizeRequestMode.WIDTH_FOR_HEIGHT
  const [down] = widget.measure(Gtk.Orientation.VERTICAL, isAcross ? Math.max(width + margins, across) : -1)
  const height = widget.get_allocated_height() + widget.get_margin_top() + widget.get_margin_bottom()
  return [across - width - margins, down - height]
}

const leastWidth = (widget: Gtk.Widget): number => widget.measure(Gtk.Orientation.HORIZONTAL, -1)[0]

/** The innermost part of `widget` that cannot get narrower than `room` by itself: what has to give way. */
function tooWide(widget: Gtk.Widget, room: number): Gtk.Widget {
  // A page or a drawer nobody sees counts too: it keeps its room free.
  const parts = [...shownIn(widget), ...childrenOf(widget)].filter((part) => part.get_visible())
  const inside = room - widget.get_margin_start() - widget.get_margin_end()
  const child = parts.find((part) => leastWidth(part) > inside)
  return child ? tooWide(child, inside) : widget
}

/** Left, top, right and bottom of what can be seen; endless where one can scroll there. */
type Sight = [number, number, number, number]

/** What is left to see of `widget`'s inside: a list that does not scroll cuts off what reaches out of it. */
function sightIn(widget: Gtk.Widget, sight: Sight, place: Sight | null): Sight {
  if (!(widget instanceof Gtk.ScrolledWindow) || !place) return sight
  const scrollsAcross = widget.hscrollbar_policy !== Gtk.PolicyType.NEVER
  const scrollsDown = widget.vscrollbar_policy !== Gtk.PolicyType.NEVER
  return [
    scrollsAcross ? Number.NEGATIVE_INFINITY : Math.max(sight[0], place[0]),
    scrollsDown ? Number.NEGATIVE_INFINITY : Math.max(sight[1], place[1]),
    scrollsAcross ? Number.POSITIVE_INFINITY : Math.min(sight[2], place[2]),
    scrollsDown ? Number.POSITIVE_INFINITY : Math.min(sight[3], place[3]),
  ]
}

/** What makes the page behind a dialog wider than `room`, if anything does. */
export function tooWideFor(page: Gtk.Widget, room: number): string[] {
  const least = leastWidth(page)
  return least > room ? [`over the edge by ${least - room}: ${tell(tooWide(page, room))}`] : []
}

export interface CutOff {
  /** Words that end in "…". */
  readonly words: string[]
  /** What reaches over an edge where nothing scrolls, or got less room than it needs. */
  readonly parts: string[]
}

/**
 * What one cannot see all of below `root`, by its words and what is around it. `isName`: words somebody gave
 * their game may be as long as they like, so they may end in "…".
 */
export function cutOff(root: Gtk.Widget, isName: (words: string) => boolean): CutOff {
  const words = new Set<string>()
  const parts = new Set<string>()
  const width = root.get_width()
  const walk = (widget: Gtk.Widget, sight: Sight): void => {
    // A scrollbar over the content is as low as it likes.
    if (widget instanceof Gtk.Scrollbar) return
    if (widget instanceof Gtk.Label && widget.get_layout().is_ellipsized() && !isName(widget.get_text())) {
      words.add(tell(widget))
    }
    const place = placeOf(widget, root)
    // The two shells of a bottom sheet are as high as the sheet, also while only its bar is seen: what lies in them counts.
    const parent = widget.get_parent()
    const isShell = [widget, parent].some((part) => part && typeOf(part) === 'AdwGizmo')
    if (place && !isShell && widget.get_width() > 0 && widget.get_height() > 0) {
      const across = Math.max(sight[0] - place[0], place[2] - sight[2])
      const down = Math.max(sight[1] - place[1], place[3] - sight[3])
      if (across > SLACK || down > SLACK) {
        const cause = across > SLACK ? tooWide(widget, width) : widget
        parts.add(`over the edge by ${Math.round(Math.max(across, down))}: ${tell(cause)}`)
        return
      }
    }
    const [across, down] = lacks(widget)
    const [scrollsAcross, scrollsDown] = [sight[2], sight[3]].map((edge) => edge === Number.POSITIVE_INFINITY)
    const isContent = widget.get_parent() instanceof Gtk.ScrolledWindow
    if (widget !== root && !(isContent && scrollsAcross) && across > SLACK) {
      parts.add(`lacks ${Math.round(across)} across: ${tell(widget)}`)
      return
    }
    if (widget !== root && !(isContent && (scrollsAcross || scrollsDown)) && down > SLACK) {
      parts.add(`lacks ${Math.round(down)} down: ${tell(widget)}`)
      return
    }
    const inside = sightIn(widget, sight, place)
    for (const child of shownIn(widget)) walk(child, inside)
  }
  walk(root, [0, 0, width, root.get_height()])
  return { words: [...words], parts: [...parts] }
}

/** The buttons and boxes that lie on one another over the same picture, in pairs. */
export function onOneAnother(root: Gtk.Widget): string[] {
  const own: string[] = []
  if (root instanceof Gtk.Overlay) {
    const child = root.get_child()
    const over = [...shownIn(root)].filter((widget) => widget !== child && widget.get_can_target() && wordsOf(widget))
    over.forEach((one, i) => {
      for (const other of over.slice(i + 1)) {
        const [a, b] = [placeOf(one, root), placeOf(other, root)]
        if (!a || !b) continue
        const across = Math.min(a[2], b[2]) - Math.max(a[0], b[0])
        const down = Math.min(a[3], b[3]) - Math.max(a[1], b[1])
        if (across > SLACK && down > SLACK) own.push(`${tell(one)} on ${tell(other)}`)
      }
    })
  }
  return [...own, ...[...shownIn(root)].flatMap(onOneAnother)]
}
