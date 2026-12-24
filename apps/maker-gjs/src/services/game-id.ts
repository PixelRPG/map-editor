import { createHmac } from 'node:crypto'

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'

/**
 * Which game on this computer the project in `folder` is, the same every time
 * it is shared: a guest finds their earlier copy by it. Made of the folder and
 * its birthday, so that a new game in a folder of the same name is another
 * one, and keyed with the machine id, so that it tells a guest nothing.
 * `undefined` where the disk or the system does not say; the code of the
 * session is then all there is to go by.
 */
export function gameIdOf(folder: string): string | undefined {
  try {
    const [, machine] = GLib.file_get_contents('/etc/machine-id')
    const info = Gio.File.new_for_path(folder).query_info('time::created', Gio.FileQueryInfoFlags.NONE, null)
    const born = info.get_attribute_uint64('time::created')
    if (!born || machine.length < 32) return undefined
    return createHmac('sha256', machine)
      .update(JSON.stringify([folder, born]))
      .digest('hex')
  } catch {
    return undefined
  }
}
