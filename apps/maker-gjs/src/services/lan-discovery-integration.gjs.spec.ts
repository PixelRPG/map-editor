/**
 * `LanPublisher` and `LanBrowser` against the real Avahi daemon, over the
 * system bus and the network of this machine. Skips itself where no daemon
 * runs (CI). Each run has a service type of its own, so that neither a second
 * run nor a real game nearby gets into it.
 */

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'

import { LanBrowser, type LanDiscoveryEvent, LanPublisher } from './lan-discovery.ts'
import { systemAvahi } from './system-avahi.ts'

const serviceType = () => `_pixelrpg${Math.floor(1000 + Math.random() * 9000)}._tcp`

async function daemonThere(): Promise<boolean> {
  let stop = () => {}
  const there = await new Promise<boolean>((resolve) => {
    stop = systemAvahi.watch(
      () => resolve(true),
      () => resolve(false),
    )
  })
  stop()
  return there
}

async function waitFor(predicate: () => boolean, timeoutMs = 20_000): Promise<boolean> {
  const end = Date.now() + timeoutMs
  while (!predicate() && Date.now() < end) await new Promise<void>((resolve) => setTimeout(resolve, 25))
  return predicate()
}

const NAME = 'Zoë\'s "Höhle"; <b>1</b>'
const advertisement = (port: number) => ({
  name: NAME,
  port,
  txt: {
    version: '1',
    kind: 'edit' as const,
    room: `r${port}`,
    host: 'Zoë',
    project: NAME,
    peers: '1/2',
    started: '1716968400',
  },
})

/** Every line an `avahi-browse` of an older app reads. */
function olderBrowser(type: string) {
  const flags = Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE
  const process = Gio.Subprocess.new(['avahi-browse', '-r', '-p', type], flags)
  const out = new Gio.DataInputStream({ base_stream: process.get_stdout_pipe()! })
  const lines: string[] = []
  const next = () =>
    out.read_line_async(GLib.PRIORITY_DEFAULT, null, (_source, result) => {
      const [line] = out.read_line_finish(result)
      if (line === null) return
      lines.push(new TextDecoder().decode(line))
      next()
    })
  next()
  return { lines, end: () => process.force_exit() }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('LAN discovery with the real Avahi daemon', async () => {
      if (!(await daemonThere())) {
        await it.skip('needs a running Avahi daemon')
        return
      }

      await it('sees a game that is shared later, with its name as it is, and sees it end', async () => {
        const type = serviceType()
        const events: LanDiscoveryEvent[] = []
        const browser = new LanBrowser(systemAvahi, type)
        const publisher = new LanPublisher(systemAvahi, type)
        browser.start((event) => events.push(event))
        try {
          expect(await waitFor(() => events.some((event) => event.kind === 'looking'))).toBe(true)
          publisher.publish(advertisement(8765))
          const isIt = (event: LanDiscoveryEvent) =>
            event.kind === 'resolved' &&
            event.service.name === NAME &&
            event.service.port === 8765 &&
            event.service.txt.project === NAME &&
            /^\d+\.\d+\.\d+\.\d+$/.test(event.service.address)
          expect(await waitFor(() => events.some(isIt))).toBe(true)
          publisher.close()
          expect(await waitFor(() => events.at(-1)?.kind === 'gone')).toBe(true)
        } finally {
          publisher.close()
          browser.close()
        }
      })

      await it('gives two games with one name a name each', async () => {
        const type = serviceType()
        const rooms = new Map<string, string>()
        const browser = new LanBrowser(systemAvahi, type)
        const publishers = [new LanPublisher(systemAvahi, type), new LanPublisher(systemAvahi, type)]
        browser.start((event) => {
          if (event.kind === 'resolved') rooms.set(event.service.txt.room, event.service.name)
        })
        try {
          for (const [index, publisher] of publishers.entries()) publisher.publish(advertisement(8765 + index))
          expect(await waitFor(() => rooms.size === 2)).toBe(true)
          expect(new Set(rooms.values()).size).toBe(2)
        } finally {
          for (const publisher of publishers) publisher.close()
          browser.close()
        }
      })

      if (!GLib.find_program_in_path('avahi-browse') || !GLib.find_program_in_path('avahi-publish-service')) {
        await it.skip('needs avahi-tools: an older app nearby')
        return
      }

      await it('sees the game of an older app, and is seen by one', async () => {
        const type = serviceType()
        const names: string[] = []
        const browser = new LanBrowser(systemAvahi, type)
        const publisher = new LanPublisher(systemAvahi, type)
        const older = olderBrowser(type)
        const theirs = Gio.Subprocess.new(
          ['avahi-publish-service', 'Older app', type, '9999', 'version=1', 'room=older'],
          Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE,
        )
        browser.start((event) => {
          if (event.kind === 'resolved') names.push(`${event.service.name} ${event.service.txt.room}`)
        })
        publisher.publish(advertisement(8765))
        try {
          expect(await waitFor(() => names.includes('Older app older'))).toBe(true)
          const resolved = (line: string) => line.startsWith('=') && line.includes('"room=r8765"')
          expect(await waitFor(() => older.lines.some(resolved))).toBe(true)
        } finally {
          theirs.force_exit()
          older.end()
          publisher.close()
          browser.close()
        }
      })
    })
  })
}
