// The window `webkit.mjs` has WebKitWebDriver open, for GJS: `gjs -m webkit-window.js <width> <height> <languages> <touch>`.
// Its own and not the MiniBrowser, which is in Fedora's development package,
// keeps its console to itself, has one language and a bar in the page's place.
import GLib from 'gi://GLib'
import Gtk from 'gi://Gtk?version=4.0'
import WebKit from 'gi://WebKit?version=6.0'
import System from 'system'

const [width, height, languages, touch] = ARGV

/** What goes wrong on the page, from its first line on. */
const REPORT = `(() => {
  const words = (value) => value instanceof Error ? value.message + '\\n' + value.stack : String(value)
  const tell = (...said) => window.webkit.messageHandlers.wrong.postMessage(said.map(words).join(' '))
  for (const kind of ['error', 'assert']) {
    const own = console[kind].bind(console)
    console[kind] = (...said) => {
      if (kind === 'error' || !said.shift()) tell(...said)
      own(...said)
    }
  }
  addEventListener('error', ({ error, message, target }) => tell(error ?? message ?? 'Not loaded: ' + target.src), true)
  addEventListener('unhandledrejection', ({ reason }) => tell(reason))
})()`
/** The hidden screen has no touchscreen, so the page is told of one. */
const TOUCH = `Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 })`

Gtk.init()
const context = new WebKit.WebContext()
context.set_automation_allowed(true)
context.set_preferred_languages(languages.split(','))

const content = new WebKit.UserContentManager()
content.register_script_message_handler('wrong', null)
content.connect('script-message-received::wrong', (_content, value) =>
  printerr(`WRONG ${JSON.stringify(value.to_string())}`),
)
for (const source of [REPORT, ...(touch === 'touch' ? [TOUCH] : [])]) {
  const { ALL_FRAMES } = WebKit.UserContentInjectedFrames
  const { START } = WebKit.UserScriptInjectionTime
  content.add_script(WebKit.UserScript.new(source, ALL_FRAMES, START, null, null))
}

const view = new WebKit.WebView({
  webContext: context,
  networkSession: WebKit.NetworkSession.new_ephemeral(),
  userContentManager: content,
  isControlledByAutomation: true,
})
// Off unless a program asks for it, as a browser does.
view.get_settings().enable_webrtc = true
// No bar of its own: the page has the whole window.
const window = new Gtk.Window({
  child: view,
  decorated: false,
  defaultWidth: Number(width),
  defaultHeight: Number(height),
})
context.connect('automation-started', (_context, session) => session.connect('create-web-view', () => view))
// The end of the session closes the page, and the driver waits for the program to go.
view.connect('close', () => System.exit(0))
window.present()
view.load_uri('about:blank')

new GLib.MainLoop(null, false).run()
