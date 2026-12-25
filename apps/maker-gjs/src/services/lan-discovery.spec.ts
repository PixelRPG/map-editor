/**
 * Contract tests for the `avahi-browse` and `avahi-publish-service`
 * argv shapes. These live as plain unit tests (no subprocess
 * spawning) because the bugs they catch are configuration bugs
 * caught at the wrong layer — a CI that runs Avahi end-to-end
 * would catch them too, but at higher infra cost and only in the
 * GJS-runtime slot.
 *
 * The regression that motivated this suite (2026-05-30): joiner's
 * Welcome view stayed empty even when a host on the same LAN was
 * actively publishing. Root cause: `avahi-browse -t` exits after
 * its first scan; if the cold-start scan finds no services, the
 * subprocess dies and the maker never re-tries. Removing `-t`
 * keeps the subprocess alive for continuous monitoring.
 */

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it } from '@gjsify/unit'

import { AVAHI_BROWSE_ARGS, endingWithParent, SERVICE_TYPE } from './lan-discovery.ts'

const canSpawn = typeof (GLib as { find_program_in_path?: unknown }).find_program_in_path === 'function'

const isRunning = (pid: number) => GLib.file_test(`/proc/${pid}`, GLib.FileTest.EXISTS)

/** Start a program from a parent, kill the parent the hard way, and tell whether the program ends within 2 s. */
async function endsWithKilledParent(argv: string[]): Promise<boolean> {
  const flags = Gio.SubprocessFlags.STDOUT_PIPE
  const parent = Gio.Subprocess.new(['sh', '-c', '"$@" >/dev/null & echo $!; wait', 'sh', ...argv], flags)
  const out = new Gio.DataInputStream({ base_stream: parent.get_stdout_pipe()! })
  const pid = Number(new TextDecoder().decode(out.read_line(null)[0] ?? undefined))
  // `setpriv` has to ask first.
  await new Promise((resolve) => setTimeout(resolve, 300))
  if (!isRunning(pid)) throw new Error('the program did not start')
  parent.force_exit()
  const deadline = Date.now() + 2000
  while (isRunning(pid) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50))
  if (!isRunning(pid)) return true
  Gio.Subprocess.new(['kill', String(pid)], Gio.SubprocessFlags.NONE).wait(null)
  return false
}

export default async () => {
  await describe('endingWithParent', async () => {
    if (!canSpawn || !GLib.find_program_in_path('setpriv')) {
      await it.skip('needs GJS and setpriv: a program ends with the app that is killed')
      return
    }

    await it('ends the program when the app is killed', async () => {
      expect(await endsWithKilledParent(endingWithParent(['sleep', '30']))).toBe(true)
    })

    await it('says so when the program is not there', async () => {
      expect(() => endingWithParent(['no-such-program-here'])).toThrow()
    })
  })

  await describe('AVAHI_BROWSE_ARGS', async () => {
    await it('starts with `avahi-browse`', async () => {
      expect(AVAHI_BROWSE_ARGS[0]).toBe('avahi-browse')
    })

    await it('includes -r (resolve) so we get addresses + TXT', async () => {
      expect(AVAHI_BROWSE_ARGS).toContain('-r')
    })

    await it('includes -p (parsable line-oriented output)', async () => {
      expect(AVAHI_BROWSE_ARGS).toContain('-p')
    })

    await it('targets our service type', async () => {
      expect(AVAHI_BROWSE_ARGS).toContain(SERVICE_TYPE)
    })

    await it('does NOT include -t (terminate) — the bug the suite was created for', async () => {
      // `-t` makes avahi-browse exit after the initial scan. The
      // LanBrowser treats stdout EOF as "subprocess died" and
      // closes itself, so hosts that publish later go undiscovered.
      // Keep the subprocess long-running.
      expect(AVAHI_BROWSE_ARGS).not.toContain('-t')
    })

    await it('does NOT include -c (cache-only) — would be the same class of bug', async () => {
      // `-c` makes avahi-browse exit after dumping the cache.
      // Same EOF-kills-the-browser problem as -t. Listed
      // explicitly so a future "let's only see cached entries"
      // refactor can't slip past unit tests.
      expect(AVAHI_BROWSE_ARGS).not.toContain('-c')
    })
  })
}
