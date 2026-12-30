import { Engine, EngineEvent, type OptionStorage, StoragePlayerOptions } from '@pixelrpg/engine'
import { AudioContextFactory } from 'excalibur'

import { waitForPicture } from './lost-graphics.ts'
import { pageAssetRoot } from './page-assets.ts'
import { quietWhenHidden } from './quiet-when-hidden.ts'
import { reportReducedMotion } from './reduced-motion.ts'
import { reportSafeArea } from './safe-area.ts'
import { isPhone, reportTouchscreen } from './touchscreen.ts'
import { unlockAudioOnGesture } from './unlock-audio.ts'

/**
 * An engine on the canvas of this page that knows how the page is seen, touched
 * and heard. `storage`: where the player's options are kept; without it they
 * last as long as the page. Not begun yet: what the page has to say of its own
 * comes first.
 */
export function engineOnPage(canvas: HTMLCanvasElement, storage: OptionStorage | undefined): Engine {
  const engine = new Engine(canvas)
  // For the console and for `scripts/play-in-browser.mjs`: `pixelrpg.getRuntimeSnapshot()`.
  Object.assign(window, { pixelrpg: engine })
  engine.events.on(EngineEvent.ERROR, ({ message, cause }) => {
    console.error('[game-browser] engine error:', message, cause)
  })
  // How the player plays is device config: localStorage here, GSettings in the maker.
  const options = new StoragePlayerOptions(storage, navigator.languages, { largeLetters: isPhone(window, navigator) })
  window.addEventListener('storage', () => options.refresh())
  engine.setPlayerOptions(options)
  engine.setSoundAssetRoot(pageAssetRoot(document.baseURI))
  waitForPictureOnPage(engine, canvas)
  reportSafeArea(engine)
  reportReducedMotion(engine)
  reportTouchscreen(engine, navigator)
  quietWhenHidden(document, () => AudioContextFactory.create())
  unlockAudioOnGesture(window, () => AudioContextFactory.create())
  return engine
}

function waitForPictureOnPage(engine: Engine, canvas: HTMLCanvasElement): void {
  const box = document.getElementById('lost')
  const text = document.getElementById('lost-text')
  const button = document.getElementById('lost-reload')
  if (!box || !text || !button) return
  waitForPicture(engine, { canvas, box, text, button }, document)
}
