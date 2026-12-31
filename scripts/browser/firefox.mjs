/** Firefox through WebDriver BiDi. `FIREFOX` names the program when it is not `firefox`. */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { reachPort } from './home-network.mjs'
import { connect, startBrowser } from './wire.mjs'

/** The code points WebDriver gives the keys that write nothing. */
export const KEYS = {
  Enter: '\uE006',
  Escape: '\uE00C',
  Space: ' ',
  ArrowLeft: '\uE012',
  ArrowUp: '\uE013',
  ArrowRight: '\uE014',
  ArrowDown: '\uE015',
}

/** `through`: it runs in another network (`home-network.mjs`). */
export async function openFirefox(
  address,
  { width, height, touch = false, ratio = 1, languages = 'en-US,en', through = [] },
) {
  const { url, close, pid } = await startBrowser(
    process.env.FIREFOX ?? 'firefox',
    'firefox',
    (profile) => {
      writeFileSync(
        join(profile, 'user.js'),
        `user_pref('dom.w3c_touch_events.enabled', ${touch ? 1 : 0});
user_pref('dom.maxtouchpoints.testing.value', ${touch ? 5 : 0});
user_pref('intl.accept_languages', '${languages}');
user_pref('webgl.force-enabled', true);
user_pref('datareporting.policy.dataSubmissionEnabled', false);
user_pref('app.update.disabledForTesting', true);
`,
      )
      // Not `about:blank`: there the address line keeps the focus, and a page without it gets no full screen.
      return ['--headless', '--no-remote', '--profile', profile, '--remote-debugging-port=0', 'data:text/html,']
    },
    /WebDriver BiDi listening on (ws:\S+)/,
    through,
  )
  if (through.length > 0) await reachPort(through, Number(new URL(url).port))
  const errors = []
  const send = await connect(`${url}/session`, ({ method, params }) => {
    if (method === 'log.entryAdded' && params.level === 'error') errors.push(params.text)
  })
  await send('session.new', { capabilities: {} })
  await send('session.subscribe', { events: ['log.entryAdded'] })
  const { contexts } = await send('browsingContext.getTree')
  let { context } = contexts[0]
  const visit = async (url = address) => {
    await send('browsingContext.setViewport', { context, viewport: { width, height }, devicePixelRatio: ratio })
    await send('browsingContext.navigate', { context, url, wait: 'none' })
  }
  await visit()

  const act = (source) => send('input.performActions', { context, actions: [source] })
  const key = (type, code) =>
    act({ type: 'key', id: 'keys', actions: [{ type, value: KEYS[code] ?? code.slice(-1).toLowerCase() }] })
  const finger = (...actions) => act({ type: 'pointer', id: 'finger', parameters: { pointerType: 'touch' }, actions })
  const mouse = (...actions) => act({ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions })
  return {
    name: 'Firefox',
    pid,
    errors,
    close,
    async evaluate(expression) {
      // As JSON, since BiDi has a notation of its own for objects.
      const answer = await send('script.evaluate', {
        expression: `Promise.resolve(${expression}).then((value) => JSON.stringify(value))`,
        target: { context },
        awaitPromise: true,
      })
      if (answer.type === 'exception') throw new Error(answer.exceptionDetails.text)
      return answer.result.type === 'string' ? JSON.parse(answer.result.value) : undefined
    },
    keyDown: (code) => key('keyDown', code),
    keyUp: (code) => key('keyUp', code),
    fingerDown: (x, y) => finger({ type: 'pointerMove', x, y }, { type: 'pointerDown', button: 0 }),
    fingerMove: (x, y) => finger({ type: 'pointerMove', x, y }),
    fingerUp: () => finger({ type: 'pointerUp', button: 0 }),
    mouseDown: (x, y) => mouse({ type: 'pointerMove', x, y }, { type: 'pointerDown', button: 0 }),
    mouseUp: () => mouse({ type: 'pointerUp', button: 0 }),
    reload: () => send('browsingContext.reload', { context, wait: 'none' }),
    visit,
    /** Close the tab, and open the game in another one. */
    async reopen() {
      const old = context
      // First, for a browser without a tab ends.
      context = (await send('browsingContext.create', { type: 'tab' })).context
      await send('browsingContext.close', { context: old })
      await visit()
    },
    shot: async () => Buffer.from((await send('browsingContext.captureScreenshot', { context })).data, 'base64'),
  }
}
