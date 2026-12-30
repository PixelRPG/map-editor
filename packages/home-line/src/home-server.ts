import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import Soup from '@girs/soup-3.0'
import { TextWire } from '@pixelrpg/engine/line'

import { PerDevice } from './per-device.ts'
import type { ServedFile } from './served-file.ts'

/** Where a page opens its socket. */
export const LINE_PATH = '/a-line'
/** In front of a game, with a secret behind it. */
const GAME_PATH = '/game/'
const PAGE = 'index.html'
/** The page is also at the code of the door, whatever is written there: whether it is right is not said here. */
const CODE_PATH = /^\/[A-Za-z0-9]{8}$/

/**
 * A caller who has asked for nothing after this is cut off. Browsers that try
 * `https` first wait for an answer nobody here can give, and take the right way
 * only once they are cut.
 */
const SILENT_MS = 1_000
/** A browser opens six and a socket; two pages of one device fit in, and a home behind one address. */
const MOST_CALLERS_FROM_ONE = 24
const MOST_CALLERS = 96
/** A page with a large game asks for some hundred files. */
const MOST_REQUESTS = 1_500
const REQUESTS_MS = 60_000
/** A page stops fetching when it hears that the game is changed, which takes a slow line a moment. */
const LAST_FILES_MS = 2_000
/** The longest message of a line, in the longest letters. */
const MOST_BYTES_IN_A_MESSAGE = 3 * 256 * 1024 + 16

const OK = 200
const BAD_REQUEST = 400
const NOT_FOUND = 404
const METHOD_NOT_ALLOWED = 405
const MISDIRECTED = 421
const TOO_MANY_REQUESTS = 429

export interface HomeServerOptions {
  /** This device in the home network. Only there it listens, on no other of its addresses. */
  readonly address: string
  /** The first of them that is free. The same each time, so that an address stays right. */
  readonly ports: readonly number[]
  /** The page, by path. `index.html` is what somebody gets who opens the address. */
  readonly page: ReadonlyMap<string, ServedFile>
  /** A page opened a socket. `from`: the address of its device. */
  readonly onWire: (wire: TextWire, from: string) => void
  /** One of them is closed, by whomever. */
  readonly onWireGone?: () => void
  /** So many of one device in a minute. */
  readonly mostRequests?: number
  /** So long the files of a game are still given after it was taken back. */
  readonly lastFilesMs?: number
}

/** Somebody with a connection. */
interface Caller {
  readonly socket: Gio.Socket
  readonly from: string
  hasAsked: boolean
}

/**
 * A small web server for the devices of one home: the page, the games that were
 * given to somebody, and a socket. Everything else gets a no.
 *
 * It takes a request only when it names this very address. A page of somebody
 * else that is open in the same home could get its own name to point here, and
 * then its browser would let it read everything.
 */
export class HomeServer {
  private readonly games = new Map<string, ReadonlyMap<string, ServedFile>>()
  /** Where the games are that were not taken back. */
  private readonly current = new Map<ReadonlyMap<string, ServedFile>, string>()
  private readonly sockets = new Set<Soup.WebsocketConnection>()
  private readonly callers = new Map<string, Caller>()
  private readonly requests: PerDevice
  private readonly soup = new Soup.Server()
  readonly port: number
  private readonly host: string

  private constructor(
    door: Gio.Socket,
    private readonly options: HomeServerOptions,
  ) {
    this.port = (door.get_local_address() as Gio.InetSocketAddress).get_port()
    this.host = `${options.address}:${this.port}`
    this.requests = new PerDevice(options.mostRequests ?? MOST_REQUESTS, REQUESTS_MS)
    this.prepare()
    // Soup takes the callers itself. Of a connection that is handed to it, it
    // hangs up after one answer without a word, and what the browser asks next
    // over it is lost. WebKit then goes without that file.
    this.soup.listen_socket(door, 0 as Soup.ServerListenOptions)
  }

  /** Throws when none of the ports is free, or the address is not ours. */
  static open(options: HomeServerOptions): HomeServer {
    let problem: unknown = new Error('no port to try')
    for (const port of options.ports) {
      const address = Gio.InetSocketAddress.new_from_string(options.address, port) as Gio.SocketAddress
      const door = Gio.Socket.new(address.get_family(), Gio.SocketType.STREAM, Gio.SocketProtocol.TCP)
      // A page asks for much at once, and whoever finds no room tries again only after a second.
      door.set_listen_backlog(MOST_CALLERS)
      try {
        door.bind(address, true)
        door.listen()
        return new HomeServer(door, options)
      } catch (error) {
        door.close()
        problem = error
      }
    }
    throw problem
  }

  /** So many sockets are open. */
  get wires(): number {
    return this.sockets.size
  }

  /** What somebody types. */
  get address(): string {
    return this.host
  }

  /**
   * Lay these files where nobody can guess it, for as long as this server is
   * there. Returns the folder, the same for the same files: whoever comes back
   * sees by it whether it is still the game they have.
   */
  share(files: ReadonlyMap<string, ServedFile>): string {
    const known = this.current.get(files)
    if (known !== undefined) return known
    const secret = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('')
    this.games.set(secret, files)
    const folder = `${GAME_PATH}${secret}/`
    this.current.set(files, folder)
    return folder
  }

  /** What was shared so far is given only for a moment more: a page may still fetch maps, and hears on its line that it need not. Whoever is in stays. */
  takeBack(): void {
    const old = [...this.games.keys()]
    this.current.clear()
    setTimeout(() => {
      for (const secret of old) this.games.delete(secret)
    }, this.options.lastFilesMs ?? LAST_FILES_MS)
  }

  /** Everybody is cut off, too. */
  close(): void {
    this.games.clear()
    this.current.clear()
    for (const socket of this.sockets) if (socket.get_state() === Soup.WebsocketState.OPEN) socket.close(1001, null)
    this.sockets.clear()
    this.soup.disconnect()
  }

  private prepare(): void {
    const { soup } = this
    // What came packed would only be measured once it is unpacked.
    soup.remove_websocket_extension(Soup.WebsocketExtensionDeflate.$gtype)
    soup.connect('request-started', (_soup, message) => this.call(message))
    // Soup asks only the handlers of the path that fits best.
    for (const path of ['/', LINE_PATH]) soup.add_early_handler(path, (_soup, message) => this.lookAt(message))
    soup.add_handler('/', (_soup, message, path) => this.answer(message, path))
    soup.add_websocket_handler(LINE_PATH, `http://${this.host}`, null, (_soup, message, path, socket) =>
      this.open(message, path, socket),
    )
  }

  /** Soup begins to listen to somebody: a new caller, or one who has had an answer. */
  private call(message: Soup.ServerMessage): void {
    const socket = message.get_socket()
    const there = message.get_remote_address() as Gio.InetSocketAddress
    if (!socket || this.callers.get(nameOf(there))?.socket === socket) return
    const from = there.get_address().to_string()
    // Nobody says when one is gone.
    for (const [name, one] of this.callers) if (one.socket.is_closed()) this.callers.delete(name)
    const all = [...this.callers.values()]
    if (all.length >= MOST_CALLERS || all.filter((one) => one.from === from).length >= MOST_CALLERS_FROM_ONE) {
      socket.close()
      return
    }
    const caller: Caller = { socket, from, hasAsked: false }
    this.callers.set(nameOf(there), caller)
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, SILENT_MS, () => {
      if (!caller.hasAsked) socket.close()
      return GLib.SOURCE_REMOVE
    })
  }

  /** The head of a request is here and nothing behind it: whoever gets a no is not read any further. */
  private lookAt(message: Soup.ServerMessage): void {
    const there = message.get_remote_address() as Gio.InetSocketAddress
    const caller = this.callers.get(nameOf(there))
    if (caller) caller.hasAsked = true
    const no = this.refusal(message)
    if (no === null) return
    message.set_status(no, null)
    message.get_response_headers().replace('Connection', 'close')
    if (!hasBody(message)) return
    // Soup answers only when it has read what comes with it, and that may be without an end.
    message.get_request_body().set_accumulate(false)
    GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
      caller?.socket.close()
      return GLib.SOURCE_REMOVE
    })
  }

  private refusal(message: Soup.ServerMessage): number | null {
    if (message.get_request_headers().get_one('Host') !== this.host) return MISDIRECTED
    if (message.get_method() !== 'GET') return METHOD_NOT_ALLOWED
    if (hasBody(message)) return BAD_REQUEST
    if (!this.requests.isFine(message.get_remote_host() ?? '')) return TOO_MANY_REQUESTS
    return null
  }

  private answer(message: Soup.ServerMessage, path: string): void {
    // Refused already.
    if (message.get_status() !== 0) return
    const file = this.fileAt(path)
    const head = message.get_response_headers()
    for (const [name, value] of this.rules) head.replace(name, value)
    if (!file) {
      message.set_status(NOT_FOUND, null)
      return
    }
    message.set_status(OK, null)
    head.set_content_type(file.type, null)
    if (file.isGzip) head.replace('Content-Encoding', 'gzip')
    message.get_response_body().append_bytes(file.bytes)
  }

  /** Looked up by its name and never made into a path of the disk. */
  private fileAt(path: string): ServedFile | null {
    if (path === '/' || CODE_PATH.test(path)) return this.options.page.get(PAGE) ?? null
    if (!path.startsWith(GAME_PATH)) return this.options.page.get(path.slice(1)) ?? null
    const [secret, ...rest] = path.slice(GAME_PATH.length).split('/')
    return this.games.get(secret)?.get(rest.join('/')) ?? null
  }

  private get rules(): ReadonlyArray<readonly [string, string]> {
    const own = `'self' data: blob:`
    const content = [
      `default-src 'none'`,
      `script-src 'self'`,
      `style-src 'self' 'unsafe-inline'`,
      `img-src ${own}`,
      `font-src ${own}`,
      `media-src ${own}`,
      `connect-src ${own} ws://${this.host}`,
      `base-uri 'none'`,
      `form-action 'none'`,
      `frame-ancestors 'none'`,
    ]
    return [
      // The next app at this address may be a newer one, with another page.
      ['Cache-Control', 'no-store'],
      ['Content-Security-Policy', content.join('; ')],
      ['X-Frame-Options', 'DENY'],
      ['X-Content-Type-Options', 'nosniff'],
      ['Cross-Origin-Resource-Policy', 'same-origin'],
      // The code is in the address.
      ['Referrer-Policy', 'no-referrer'],
    ]
  }

  private open(message: Soup.ServerMessage, path: string, socket: Soup.WebsocketConnection): void {
    // Soup takes everything below the path as well.
    if (path !== LINE_PATH) {
      socket.close(1008, null)
      return
    }
    socket.max_incoming_payload_size = MOST_BYTES_IN_A_MESSAGE
    // Newer than some systems we run on; those have no such limit.
    if ('max_total_message_size' in socket) Object.assign(socket, { max_total_message_size: MOST_BYTES_IN_A_MESSAGE })
    this.sockets.add(socket)
    const isOpen = () => socket.get_state() === Soup.WebsocketState.OPEN
    const wire = new TextWire({
      send: (text) => isOpen() && socket.send_text(text),
      close: (code) => isOpen() && socket.close(code ?? 1000, null),
    })
    const reader = new TextDecoder()
    socket.connect('message', (_socket, type, bytes) => {
      if (type === Soup.WebsocketDataType.TEXT) wire.frame(reader.decode(bytes.toArray()))
    })
    socket.connect('closed', () => {
      this.sockets.delete(socket)
      wire.cut(socket.get_close_code() || 1006)
      this.options.onWireGone?.()
    })
    this.options.onWire(wire, message.get_remote_host() ?? '')
  }
}

function hasBody(message: Soup.ServerMessage): boolean {
  const head = message.get_request_headers()
  return head.get_encoding() === Soup.Encoding.CHUNKED || head.get_content_length() > 0
}

const nameOf = (there: Gio.InetSocketAddress): string => `${there.get_address().to_string()} ${there.get_port()}`
