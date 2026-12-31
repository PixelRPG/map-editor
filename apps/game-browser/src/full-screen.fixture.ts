import { FullScreen, type ScreenPage, type ScreenView } from './full-screen.ts'

interface Rig {
  isOn?: boolean
  isEnabled?: boolean
  /** Whether the browser has the function at all. */
  isKnown?: boolean
  fillsAlready?: boolean
  refuses?: boolean
  /** Chromium: the page is there at once, and hears of it with the next picture (`nextPicture`). */
  tellsLate?: boolean
}

/** A page that goes to full screen and back without a browser. */
export function screenRig({
  isOn = false,
  isEnabled = true,
  isKnown = true,
  fillsAlready = false,
  refuses,
  tellsLate,
}: Rig = {}) {
  let untold = 0
  const requests: (FullscreenOptions | undefined)[] = []
  const kept = new Map<string, string>()
  const media = Object.assign(new EventTarget(), { matches: fillsAlready })
  const page = Object.assign(new EventTarget(), {
    hidden: false,
    fullscreenEnabled: isKnown ? isEnabled : undefined,
    fullscreenElement: (isOn ? {} : null) as Element | null,
    documentElement: {
      requestFullscreen: isKnown
        ? async (options?: FullscreenOptions) => {
            requests.push(options)
            if (refuses) throw new TypeError('not now')
            turn({} as Element)
          }
        : undefined,
    },
    exitFullscreen: async () => turn(null),
  })
  const turn = (element: Element | null): void => {
    page.fullscreenElement = element
    if (tellsLate) untold++
    else page.dispatchEvent(new Event('fullscreenchange'))
  }
  const view = Object.assign(new EventTarget(), { matchMedia: () => media })
  const [asView, asPage] = [view as unknown as ScreenView & EventTarget, page as unknown as ScreenPage & typeof page]
  const shelf = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  }
  return {
    screen: new FullScreen(asView, asPage, shelf),
    view: asView,
    page: asPage,
    shelf,
    kept,
    requests,
    /** By Escape, by a swipe, or by whatever the browser has for it. */
    left: () => turn(null),
    nextPicture() {
      for (; untold > 0; untold--) page.dispatchEvent(new Event('fullscreenchange'))
    },
    /** The window itself fills the screen, or not any more. */
    fill(matches: boolean) {
      media.matches = matches
      media.dispatchEvent(new Event('change'))
    },
    /** Let the browser do as it is asked, or not. */
    refuse(now: boolean) {
      refuses = now
    },
  }
}
