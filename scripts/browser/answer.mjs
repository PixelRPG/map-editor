// How a GJS process of ours is driven (`gjs.mjs`): it works out what it reads from stdin, line by line, and prints the answer.
import Gio from 'gi://Gio?version=2.0'
import GioUnix from 'gi://GioUnix?version=2.0'
import GLib from 'gi://GLib?version=2.0'

async function answer(id, expression) {
  try {
    // biome-ignore lint/security/noGlobalEval: that is what it is for, and only the suite talks to it
    const value = await globalThis.eval(expression)
    print(`ANSWER ${JSON.stringify({ id, value })}`)
  } catch (error) {
    print(`ANSWER ${JSON.stringify({ id, error: `${error}\n${error?.stack ?? ''}` })}`)
  }
}

/** `onGone`: whoever asked is no longer there. */
export function answerStdin(onGone) {
  const asked = new Gio.DataInputStream({ baseStream: new GioUnix.InputStream({ fd: 0, closeFd: false }) })
  const listen = () =>
    asked.read_line_async(GLib.PRIORITY_DEFAULT, null, (_stream, result) => {
      const [text] = asked.read_line_finish_utf8(result)
      if (text === null) return onGone()
      const { id, expression } = JSON.parse(text)
      void answer(id, expression)
      listen()
    })
  listen()
  print('ANSWER {"id":0}')
}
