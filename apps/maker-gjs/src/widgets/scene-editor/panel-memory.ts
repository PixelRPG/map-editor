/** What the side panel shows again on a wide window. */
export interface PanelAgain<Focus> {
  readonly isOpen: boolean
  /** What had the keyboard in it; `null` when that was elsewhere. */
  readonly focus: Focus | null
}

/** The page of the chosen thing. */
const THING_PAGE = 'selected'

/**
 * How the person left the side panel, for the moments that take it away: a
 * test run, a phone width (which has a sheet in its place), both one after the
 * other, and a chosen thing whose page takes the place of another. Decides
 * only; the view moves the panel.
 */
export class PanelMemory<Focus> {
  /** Whether the inspector was out when the run started, so Stop can restore it. */
  private _inspectorBeforeRun = false
  /** The drawer and its focus as the person left them, kept while the phone layout has no drawer. */
  private _inspectorBeforePhone = false
  private _focusBeforePhone: Focus | null = null
  /** The page of the panel that a chosen thing took the place of. */
  private _pageBeforeThing: string | null = null

  /** A run begins, not one that starts anew: that would remember what the run left. */
  runBegins(isPhone: boolean, isOpen: boolean): void {
    this._inspectorBeforeRun = isPhone ? this._inspectorBeforePhone : isOpen
    this._inspectorBeforePhone = false
  }

  /** Whether the panel is open again; on a phone that waits for {@link becameWide}, and this is `null`. */
  runEnds(isPhone: boolean): boolean | null {
    const isOpen = this._inspectorBeforeRun
    this._inspectorBeforeRun = false
    if (!isPhone) return isOpen
    this._inspectorBeforePhone = isOpen
    return null
  }

  becamePhone(isOpen: boolean, focus: Focus | null): void {
    this._focusBeforePhone = focus
    this._inspectorBeforePhone = isOpen
  }

  becameWide(): PanelAgain<Focus> {
    const focus = this._focusBeforePhone
    this._focusBeforePhone = null
    return { isOpen: this._inspectorBeforePhone, focus }
  }

  /** A thing was chosen while `page` was open. Answers whether the page has to change for it. */
  thingShown(page: string): boolean {
    if (page === THING_PAGE) return false
    this._pageBeforeThing = page
    return true
  }

  /** The person goes on to paint while `page` is open: the page to go back to, `null` to stay. */
  thingLeft(page: string): string | null {
    const before = this._pageBeforeThing
    this._pageBeforeThing = null
    return page === THING_PAGE ? before : null
  }
}
