import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'

import { type AvahiBus, AvahiError } from './avahi-bus.ts'

const NAME = 'org.freedesktop.Avahi'
const TIMEOUT_MS = 10_000

function asAvahiError(err: unknown): unknown {
  if (!(err instanceof GLib.Error)) return err
  const remote = Gio.DBusError.get_remote_error(err)
  return remote ? new AvahiError(remote.split('.').pop() ?? remote, err.message) : err
}

/**
 * The daemon over the system bus. It drops all a client asked for as soon as
 * that client is gone, however it went, so nobody has to clean up after an
 * app that was killed.
 */
export const systemAvahi: AvahiBus = {
  watch(there, gone) {
    const id = Gio.bus_watch_name(Gio.BusType.SYSTEM, NAME, Gio.BusNameWatcherFlags.AUTO_START, there, gone)
    return () => Gio.bus_unwatch_name(id)
  },

  call(path, iface, method, args) {
    return new Promise((resolve, reject) => {
      const params = args ? new GLib.Variant(args.signature, args.values) : null
      const flags = Gio.DBusCallFlags.NONE
      Gio.DBus.system.call(NAME, path, iface, method, params, null, flags, TIMEOUT_MS, null, (bus, result) => {
        try {
          resolve((bus as Gio.DBusConnection).call_finish(result).deepUnpack() as unknown[])
        } catch (err) {
          reject(asAvahiError(err))
        }
      })
    })
  },

  onSignal(iface, listener) {
    let bus: Gio.DBusConnection
    try {
      bus = Gio.DBus.system
    } catch {
      // No system bus, as in a container: `watch` reports that nobody is there.
      return () => {}
    }
    // No object path: the daemon may speak of a new object before we have read what it is called.
    const id = bus.signal_subscribe(
      NAME,
      iface,
      null,
      null,
      null,
      Gio.DBusSignalFlags.NONE,
      (_bus, _sender, path, _iface, signal, params) => listener(path, signal, params.deepUnpack() as unknown[]),
    )
    return () => bus.signal_unsubscribe(id)
  },
}
