import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'

/** What came back to words said by hand, so that they can be ones no browser would say. */
export interface Answer {
  readonly status: number
  readonly head: string
  readonly body: string
  /** They were cut off, or it was finished. */
  readonly isClosed: boolean
  readonly ms: number
}

const NOT_YET = new GLib.Bytes(new Uint8Array())

/** Says `words` to a port of this computer and reads until they hang up, `until` is met, or for `ms`. */
export async function say(
  words: string | Uint8Array,
  port: number,
  {
    address = '127.0.0.1',
    ms = 3_000,
    until,
  }: { address?: string; ms?: number; until?: (text: string) => boolean } = {},
): Promise<Answer> {
  const begun = Date.now()
  const connection = await new Promise<Gio.SocketConnection>((resolve, reject) => {
    const client = new Gio.SocketClient()
    client.connect_to_host_async(address, port, null, (_client, result) => {
      try {
        resolve(client.connect_to_host_finish(result))
      } catch (error) {
        reject(error)
      }
    })
  })
  const cancel = new Gio.Cancellable()
  const timer = setTimeout(() => cancel.cancel(), ms)
  let text = ''
  let isClosed = false
  try {
    await write(connection.get_output_stream(), words)
    const input = connection.get_input_stream()
    while (!isClosed && !until?.(text)) {
      const bytes = await read(input, cancel)
      if (!bytes) break
      isClosed = bytes.get_size() === 0
      // One letter for each byte, whatever it is.
      text += Array.from(bytes.toArray(), (byte) => String.fromCharCode(byte)).join('')
    }
  } catch {
    isClosed = true
  } finally {
    clearTimeout(timer)
    connection.close(null)
  }
  const [head, ...rest] = text.split('\r\n\r\n')
  const status = Number(/^HTTP\/1\.\d (\d{3})/.exec(head)?.[1] ?? 0)
  return { status, head, body: rest.join('\r\n\r\n'), isClosed, ms: Date.now() - begun }
}

/** `null` = nothing came in time. */
function read(input: Gio.InputStream, cancel: Gio.Cancellable): Promise<GLib.Bytes | null> {
  return new Promise((resolve, reject) => {
    input.read_bytes_async(65536, GLib.PRIORITY_DEFAULT, cancel, (_input, result) => {
      try {
        resolve(input.read_bytes_finish(result) ?? NOT_YET)
      } catch (error) {
        if (cancel.is_cancelled()) resolve(null)
        else reject(error)
      }
    })
  })
}

function write(output: Gio.OutputStream, words: string | Uint8Array): Promise<void> {
  const bytes = typeof words === 'string' ? new TextEncoder().encode(words) : words
  return new Promise((resolve, reject) => {
    output.write_all_async(bytes, GLib.PRIORITY_DEFAULT, null, (_output, result) => {
      try {
        output.write_all_finish(result)
        resolve()
      } catch (error) {
        reject(error)
      }
    })
  })
}
