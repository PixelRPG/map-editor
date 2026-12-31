import type { Engine } from '@pixelrpg/engine'

/**
 * Hand the device's safe area (notch, rounded corners, home bar) to the
 * engine, so in-game UI stays clear of it. CSS can read `env()` and script
 * cannot, so an invisible probe carries the four values as its padding.
 * They are the canvas's insets because the canvas fills the page.
 */
export function reportSafeArea(engine: Engine): void {
  const probe = document.createElement('div')
  probe.style.cssText =
    'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'
  document.body.append(probe)

  const report = (): void => {
    const style = getComputedStyle(probe)
    engine.setUiInset({
      top: Number.parseFloat(style.paddingTop),
      right: Number.parseFloat(style.paddingRight),
      bottom: Number.parseFloat(style.paddingBottom),
      left: Number.parseFloat(style.paddingLeft),
    })
  }
  report()
  // Turning the device moves the insets to other edges.
  window.addEventListener('resize', report)
  window.screen.orientation?.addEventListener('change', report)
  // And whoever fills the whole screen has a notch over the game that was over the bar of the browser.
  document.addEventListener('fullscreenchange', report)
}
