import GLib from '@girs/glib-2.0'
import Soup from '@girs/soup-3.0'

type SocketFactory = NonNullable<Parameters<typeof import('@pixelrpg/engine/line').doorOverSocket>[1]>
type Listener = (event: { data?: unknown; code?: number; message?: string }) => void

/** The socket of a page that came from `origin`: the one of GJS says nothing of where it is from. */
export function pageSocket(origin: string): SocketFactory {
  return class {
    private readonly listeners = new Map<string, Listener[]>()
    private socket: Soup.WebsocketConnection | null = null

    constructor(url: string) {
      const session = new Soup.Session()
      const message = Soup.Message.new('GET', url)
      session.websocket_connect_async(message, origin, null, GLib.PRIORITY_DEFAULT, null, (_session, result) => {
        try {
          const socket = session.websocket_connect_finish(result)
          this.socket = socket
          socket.connect('message', (_socket, _type, bytes) =>
            this.tell('message', { data: new TextDecoder().decode(bytes.toArray()) }),
          )
          socket.connect('closed', () => this.tell('close', { code: socket.get_close_code() || 1006 }))
          this.tell('open', {})
        } catch (error) {
          this.tell('error', { message: String(error) })
        }
      })
    }

    send(text: string): void {
      this.socket?.send_text(text)
    }

    close(code = 1000): void {
      if (this.socket?.get_state() === Soup.WebsocketState.OPEN) this.socket.close(code, null)
    }

    addEventListener(kind: string, listener: Listener): void {
      this.listeners.set(kind, [...(this.listeners.get(kind) ?? []), listener])
    }

    private tell(kind: string, event: Parameters<Listener>[0]): void {
      for (const listener of this.listeners.get(kind) ?? []) listener(event)
    }
  } as SocketFactory
}
