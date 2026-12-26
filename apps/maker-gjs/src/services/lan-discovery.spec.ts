import { describe, expect, it } from '@gjsify/unit'

import { type AvahiArgs, type AvahiBus, AvahiError, type AvahiSignal } from './avahi-bus.ts'
import {
  fitBytes,
  type LanDiscoveryEvent,
  LanBrowser,
  LanPublisher,
  type SessionAdvertisement,
} from './lan-discovery.ts'

const ENTRY_GROUP = 'org.freedesktop.Avahi.EntryGroup'
const BROWSER = 'org.freedesktop.Avahi.ServiceBrowser'
const RESOLVER = 'org.freedesktop.Avahi.ServiceResolver'

/** A daemon with nothing behind it: it answers as Avahi does and writes down what it was asked. */
class FakeAvahi implements AvahiBus {
  readonly calls: Array<{ path: string; method: string; values: unknown[] }> = []
  readonly taken = new Set<string>()
  private readonly listeners = new Set<{ iface: string; listener: AvahiSignal }>()
  private watcher: { there: () => void; gone: () => void } | null = null
  private made = 0
  /** Said about a new object before anybody could read what it is called. */
  before: Record<string, (path: string) => void> = {}

  constructor(private running = true) {}

  watch(there: () => void, gone: () => void) {
    this.watcher = { there, gone }
    if (this.running) there()
    else gone()
    return () => {
      this.watcher = null
    }
  }

  async call(path: string, _iface: string, method: string, args?: AvahiArgs): Promise<unknown[]> {
    const values = args?.values ?? []
    this.calls.push({ path, method, values })
    if (method === 'AddService' && this.taken.has(values[3] as string)) throw new AvahiError('CollisionError', 'taken')
    if (method === 'GetAlternativeServiceName') return [`${values[0]} #2`]
    if (!method.endsWith('New')) return []
    const made = `/${method}/${++this.made}`
    this.before[method]?.(made)
    return [made]
  }

  onSignal(iface: string, listener: AvahiSignal) {
    const entry = { iface, listener }
    this.listeners.add(entry)
    return () => this.listeners.delete(entry)
  }

  signal(iface: string, path: string, name: string, args: unknown[]) {
    for (const entry of [...this.listeners]) if (entry.iface === iface) entry.listener(path, name, args)
  }

  restart() {
    this.watcher?.gone()
    this.watcher?.there()
  }

  stop() {
    this.watcher?.gone()
  }

  get listening() {
    return this.listeners.size + (this.watcher ? 1 : 0)
  }

  asked(method: string) {
    return this.calls.filter((call) => call.method === method)
  }
}

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 5))
const hidden: SessionAdvertisement = { name: 'Forest', port: 4711, txt: { version: '1', kind: 'edit', find: 'ab12' } }

const seenOn = (iface: number, name = 'Forest') => [iface, 0, name, '_pixelrpg._tcp', 'local', 0]
const foundOn = (iface: number, address: string, name = 'Forest') => {
  const txt = [new TextEncoder().encode('room=r1')]
  return [iface, 0, name, '_pixelrpg._tcp', 'local', 'bob.local', 0, address, 4711, txt, 0]
}

async function browsing(avahi: FakeAvahi) {
  const events: LanDiscoveryEvent[] = []
  const browser = new LanBrowser(avahi)
  browser.start((event) => events.push(event))
  await settled()
  const path = '/ServiceBrowserNew/1'
  return { browser, events, item: (signal: string, args: unknown[]) => avahi.signal(BROWSER, path, signal, args) }
}

export default async () => {
  await describe('LanPublisher', async () => {
    await it('announces the game with its port and what it says about itself', async () => {
      const avahi = new FakeAvahi()
      new LanPublisher(avahi).publish(hidden)
      await settled()
      const [, , , name, type, , , port, txt] = avahi.asked('AddService')[0].values
      expect([name, type, port]).toStrictEqual(['Forest', '_pixelrpg._tcp', 4711])
      const said = (txt as Uint8Array[]).map((entry) => new TextDecoder().decode(entry))
      expect(said).toStrictEqual(['version=1', 'kind=edit', 'find=ab12'])
      expect(avahi.asked('Commit').length).toBe(1)
    })

    await it('takes another name when somebody nearby has the same one', async () => {
      const avahi = new FakeAvahi()
      avahi.taken.add('Forest')
      new LanPublisher(avahi).publish(hidden)
      await settled()
      expect(avahi.asked('AddService').map((call) => call.values[3])).toStrictEqual(['Forest', 'Forest #2'])
      avahi.signal(ENTRY_GROUP, avahi.asked('Commit')[0].path, 'StateChanged', [3, ''])
      await settled()
      expect(avahi.asked('AddService').at(-1)?.values[3]).toBe('Forest #2 #2')
      expect(avahi.asked('Commit').length).toBe(2)
    })

    await it('announces it again when the daemon was started anew', async () => {
      const avahi = new FakeAvahi()
      new LanPublisher(avahi).publish(hidden)
      await settled()
      avahi.restart()
      await settled()
      expect(avahi.asked('EntryGroupNew').length).toBe(2)
      expect(avahi.asked('Commit').length).toBe(2)
    })

    await it('takes the announcement back, also one that was still on its way', async () => {
      for (const announced of [true, false]) {
        const avahi = new FakeAvahi()
        const publisher = new LanPublisher(avahi)
        publisher.publish(hidden)
        if (announced) await settled()
        else while (avahi.asked('EntryGroupNew').length === 0) await Promise.resolve()
        expect(avahi.asked('Commit').length).toBe(announced ? 1 : 0)
        publisher.close()
        publisher.close()
        await settled()
        expect(avahi.asked('Free').length).toBe(1)
        expect(avahi.calls.at(-1)?.method).toBe('Free')
        expect(avahi.listening).toBe(0)
      }
    })

    await it('is no trouble without a daemon', async () => {
      const avahi = new FakeAvahi(false)
      const publisher = new LanPublisher(avahi)
      publisher.publish(hidden)
      publisher.close()
      await settled()
      expect(avahi.calls.length).toBe(0)
    })

    await it('cuts a name that is too long for the network between two letters', async () => {
      expect(fitBytes('Höhle', 2)).toBe('H')
      expect(fitBytes('Höhle', 3)).toBe('Hö')
      expect(new TextEncoder().encode(fitBytes('🌲'.repeat(40), 63)).length).toBe(60)
      const avahi = new FakeAvahi()
      new LanPublisher(avahi).publish({
        ...hidden,
        name: 'ä'.repeat(300),
        txt: { ...hidden.txt, find: 'ä'.repeat(300) },
      })
      await settled()
      const { values } = avahi.asked('AddService')[0]
      expect(new TextEncoder().encode(values[3] as string).length).toBe(62)
      expect((values[8] as Uint8Array[]).every((entry) => entry.length <= 255)).toBe(true)
    })
  })

  await describe('LanBrowser', async () => {
    await it('tells where a game is once it is found, and when it goes', async () => {
      const avahi = new FakeAvahi()
      const { events, item } = await browsing(avahi)
      item('ItemNew', seenOn(2))
      await settled()
      expect(events).toStrictEqual([{ kind: 'looking', possible: true }])
      avahi.signal(RESOLVER, '/ServiceResolverNew/2', 'Found', foundOn(2, '10.0.0.2'))
      const event = events[1]
      expect(event.kind === 'resolved' && [event.service.address, event.service.txt.room]).toStrictEqual([
        '10.0.0.2',
        'r1',
      ])
      item('ItemRemove', seenOn(2))
      expect(events[2]).toStrictEqual({ kind: 'gone', serviceName: 'Forest' })
    })

    await it('hears of a game before it has read what its question is called', async () => {
      const avahi = new FakeAvahi()
      avahi.before = {
        ServiceBrowserNew: (path) => avahi.signal(BROWSER, path, 'ItemNew', seenOn(2)),
        ServiceResolverNew: (path) => {
          avahi.signal(RESOLVER, '/of/somebody/else', 'Found', foundOn(2, '10.0.0.9'))
          avahi.signal(RESOLVER, path, 'Found', foundOn(2, '10.0.0.2'))
        },
      }
      const { events } = await browsing(avahi)
      expect(events.map((event) => event.kind)).toStrictEqual(['looking', 'resolved'])
      expect(events[1].kind === 'resolved' && events[1].service.address).toBe('10.0.0.2')
    })

    await it('keeps a game that is still there on another network', async () => {
      const avahi = new FakeAvahi()
      const { events, item } = await browsing(avahi)
      item('ItemNew', seenOn(2))
      item('ItemNew', seenOn(3))
      await settled()
      avahi.signal(RESOLVER, '/ServiceResolverNew/2', 'Found', foundOn(2, '10.0.0.2'))
      avahi.signal(RESOLVER, '/ServiceResolverNew/3', 'Found', foundOn(3, '10.0.0.3'))
      item('ItemRemove', seenOn(3))
      const last = events.at(-1)
      expect(last?.kind === 'resolved' && last.service.address).toBe('10.0.0.2')
      item('ItemRemove', seenOn(2))
      expect(events.at(-1)?.kind).toBe('gone')
    })

    await it('forgets all games when the daemon ends, and looks again when it is back', async () => {
      const avahi = new FakeAvahi()
      const { events, item } = await browsing(avahi)
      item('ItemNew', seenOn(2))
      await settled()
      avahi.signal(RESOLVER, '/ServiceResolverNew/2', 'Found', foundOn(2, '10.0.0.2'))
      avahi.restart()
      await settled()
      expect(events.slice(2)).toStrictEqual([
        { kind: 'gone', serviceName: 'Forest' },
        { kind: 'looking', possible: false },
        { kind: 'looking', possible: true },
      ])
      expect(avahi.asked('ServiceBrowserNew').length).toBe(2)
    })

    await it('says once that it cannot look without a daemon', async () => {
      const { events } = await browsing(new FakeAvahi(false))
      expect(events).toStrictEqual([{ kind: 'looking', possible: false }])
    })

    await it('gives everything back when it is closed', async () => {
      const avahi = new FakeAvahi()
      const { browser, events, item } = await browsing(avahi)
      item('ItemNew', seenOn(2))
      await settled()
      item('ItemNew', seenOn(3))
      browser.close()
      await settled()
      expect(avahi.asked('Free').map((call) => call.path)).toStrictEqual([
        '/ServiceBrowserNew/1',
        '/ServiceResolverNew/2',
        '/ServiceResolverNew/3',
      ])
      expect(avahi.listening).toBe(0)
      expect(events.length).toBe(1)
    })
  })
}
