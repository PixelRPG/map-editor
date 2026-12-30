import Gio from '@girs/gio-2.0'

/** An address set aside for examples (RFC 5737). It only makes the system choose a way out; nothing is sent there. */
const ANYWHERE = '192.0.2.1'

/** What homes give to their devices (RFC 1918). */
const HOME = /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/

export function isHomeAddress(address: string): boolean {
  return HOME.test(address) && Gio.InetAddress.new_from_string(address) !== null
}

/**
 * The address the other devices of this home reach this one at, `null` when it
 * is in no home network. A tunnel or a virtual machine has addresses of its
 * own; the one that leads out of the house is the one the others are on.
 */
export function homeAddress(): string | null {
  let socket: Gio.Socket | null = null
  try {
    socket = Gio.Socket.new(Gio.SocketFamily.IPV4, Gio.SocketType.DATAGRAM, Gio.SocketProtocol.UDP)
    socket.connect(Gio.InetSocketAddress.new_from_string(ANYWHERE, 9) as Gio.SocketAddress, null)
    const address = (socket.get_local_address() as Gio.InetSocketAddress).get_address().to_string()
    return isHomeAddress(address) ? address : null
  } catch {
    return null
  } finally {
    socket?.close()
  }
}
