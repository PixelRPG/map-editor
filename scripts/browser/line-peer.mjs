// A device without a page for `line-in-browser.mjs`, which bundles this for GJS: it works out what it reads from
// stdin, line by line, and prints the answer, so the suite drives it with the words it has for a page.
import '@gjsify/webrtc/register'
import * as line from '@pixelrpg/engine/line'
import Gio from 'gi://Gio?version=2.0'
import GioUnix from 'gi://GioUnix?version=2.0'
import GLib from 'gi://GLib?version=2.0'

globalThis.line = line
const loop = new GLib.MainLoop(null, false)
const asked = new Gio.DataInputStream({ baseStream: new GioUnix.InputStream({ fd: 0, closeFd: false }) })

async function answer(id, expression) {
  try {
    // biome-ignore lint/security/noGlobalEval: that is what it is for, and only the suite talks to it
    const value = await (0, globalThis.eval)(expression)
    print(`ANSWER ${JSON.stringify({ id, value })}`)
  } catch (error) {
    print(`ANSWER ${JSON.stringify({ id, error: `${error}\n${error?.stack ?? ''}` })}`)
  }
}

const listen = () =>
  asked.read_line_async(GLib.PRIORITY_DEFAULT, null, (_stream, result) => {
    const [text] = asked.read_line_finish_utf8(result)
    // Whoever asked is gone.
    if (text === null) return loop.quit()
    const { id, expression } = JSON.parse(text)
    void answer(id, expression)
    listen()
  })
listen()
print('ANSWER {"id":0}')
loop.run()
