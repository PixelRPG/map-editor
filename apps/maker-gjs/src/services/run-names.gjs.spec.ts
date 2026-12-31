/**
 * A run with others on the bus. It is one of its own, so nothing is said on the one of the
 * desktop, and it runs with the widgets, for only there is a `dbus-daemon` everywhere.
 */

import Gio from '@girs/gio-2.0'
import { describe, expect, it } from '@gjsify/unit'

import { newRunId, RunNamesOnBus } from './run-files.ts'

/** Not `Gio.TestDBus`: it forks this process for a watcher, which hangs and never ends. */
function startBus() {
  const program = ['dbus-daemon', '--session', '--nofork', '--nopidfile', '--print-address=1']
  const daemon = Gio.Subprocess.new(program, Gio.SubprocessFlags.STDOUT_PIPE)
  const said = Gio.DataInputStream.new(daemon.get_stdout_pipe() as Gio.InputStream)
  const [address] = said.read_line_utf8(null)
  return { address: address ?? '', stop: () => daemon.force_exit() }
}

export default async () => {
  await describe('the name of a run that is on', async () => {
    await it('belongs to one app, and is free again as soon as that one is gone', async () => {
      const { address, stop } = startBus()
      const flags = Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION
      const app = () => {
        const bus = Gio.DBusConnection.new_for_address_sync(address, flags, null, null)
        bus.set_exit_on_close(false)
        return { bus, names: new RunNamesOnBus('org.pixelrpg.maker', () => bus) }
      }
      const [first, second] = [app(), app()]
      const id = newRunId()
      expect(await second.names.isTaken(id)).toBe(false)
      expect([await first.names.claim(id), await first.names.claim(id)]).toStrictEqual([true, true])
      expect([await second.names.isTaken(id), await second.names.claim(id)]).toStrictEqual([true, false])
      await first.names.release(id)
      expect(await second.names.isTaken(id)).toBe(false)
      await first.names.claim(id)
      first.bus.close_sync(null)
      expect([await second.names.isTaken(id), await second.names.claim(id)]).toStrictEqual([false, true])
      // Without a bus nobody can tell, so it counts as one that is on.
      expect([await first.names.isTaken(id), await first.names.claim(id)]).toStrictEqual([true, false])
      second.bus.close_sync(null)
      stop()
    })
  })
}
