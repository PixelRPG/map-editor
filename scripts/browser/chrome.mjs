/**
 * Chrome through the DevTools protocol. `CHROME` names the program when it is
 * not `google-chrome`; `SLOWDOWN=4` makes the page's processor four times slower.
 */
import { connect, startBrowser } from './wire.mjs'

const KEYS = {
  Enter: { keyCode: 13, text: '\r' },
  Escape: { keyCode: 27 },
  Space: { key: ' ', keyCode: 32, text: ' ' },
  ArrowLeft: { keyCode: 37 },
  ArrowUp: { keyCode: 38 },
  ArrowRight: { keyCode: 39 },
  ArrowDown: { keyCode: 40 },
}

export async function openChrome(
  address,
  {
    width,
    height,
    touch = false,
    ratio = 1,
    languages = 'en-US,en',
    graphics = false,
    slowdown = Number(process.env.SLOWDOWN ?? 1),
  },
) {
  const { url, close, pid } = await startBrowser(
    process.env.CHROME ?? 'google-chrome',
    'chrome',
    (profile) => [
      '--headless=new',
      '--no-first-run',
      // WebGL without a graphics card, and with it where somebody measures.
      '--enable-unsafe-swiftshader',
      ...(graphics ? ['--use-angle=gl-egl', '--ignore-gpu-blocklist'] : ['--disable-gpu']),
      `--accept-lang=${languages}`,
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    /DevTools listening on (ws:\S+)/,
  )
  const errors = []
  const send = await connect(url, ({ method, params }) => {
    if (method === 'Runtime.exceptionThrown') {
      const { text, exception } = params.exceptionDetails
      errors.push(`${text} ${exception?.description ?? exception?.value ?? ''}`)
    }
    if (method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(params.type))
      errors.push(params.args.map((arg) => arg.description ?? arg.value).join(' '))
    if (method === 'Log.entryAdded' && params.entry.level === 'error')
      errors.push(`${params.entry.text} ${params.entry.url ?? ''}`)
  })
  const { targetInfos } = await send('Target.getTargets')
  let { targetId } = targetInfos.find(({ type }) => type === 'page')
  let sessionId
  const page = (method, params) => send(method, params, { sessionId })
  const visit = async () => {
    sessionId = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId
    await Promise.all([page('Runtime.enable'), page('Log.enable'), page('Page.enable')])
    await page('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: ratio, mobile: touch })
    if (touch) await page('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    if (slowdown > 1) await page('Emulation.setCPUThrottlingRate', { rate: slowdown })
    await page('Page.navigate', { url: address })
    // Chrome gives the address line the focus when it starts on `about:blank`, and refuses the full screen
    // to a page without it (`SuppressFullscreenFromUnfocusedView`). A person has clicked into the page.
    await page('Page.bringToFront')
  }
  await visit()

  const key = (type, code) => {
    const { text, ...rest } = KEYS[code] ?? { key: code.slice(-1).toLowerCase(), keyCode: code.charCodeAt(3) }
    return page('Input.dispatchKeyEvent', {
      type,
      code,
      key: rest.key ?? code,
      windowsVirtualKeyCode: rest.keyCode,
      ...(type === 'keyDown' && text && { text }),
    })
  }
  const finger = (type, ...points) => page('Input.dispatchTouchEvent', { type, touchPoints: points })
  const mouse = (type, x, y, buttons) =>
    page('Input.dispatchMouseEvent', { type, x, y, buttons, button: 'left', clickCount: 1 })
  return {
    name: 'Chrome',
    pid,
    errors,
    close,
    /** Anything else the protocol can do, such as a profile. */
    command: page,
    async evaluate(expression) {
      const { result, exceptionDetails } = await page('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      })
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
      return result.value
    },
    keyDown: (code) => key('keyDown', code),
    keyUp: (code) => key('keyUp', code),
    fingerDown: (x, y) => finger('touchStart', { x, y }),
    fingerMove: (x, y) => finger('touchMove', { x, y }),
    fingerUp: () => finger('touchEnd'),
    mouseDown: (x, y) => mouse('mousePressed', x, y, 1),
    mouseUp: (x, y) => mouse('mouseReleased', x, y, 0),
    reload: () => page('Page.reload'),
    /** Close the tab, and open the game in another one. */
    async reopen() {
      const old = targetId
      // First, for a browser without a tab ends.
      targetId = (await send('Target.createTarget', { url: 'about:blank' })).targetId
      await send('Target.closeTarget', { targetId: old })
      await visit()
    },
    shot: async () => Buffer.from((await page('Page.captureScreenshot')).data, 'base64'),
  }
}
