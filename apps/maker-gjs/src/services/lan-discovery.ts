import { type AvahiArgs, type AvahiBus, AvahiError } from './avahi-bus.ts'
import { scopedLogger } from './collab-log.ts'
import { type DiscoveredService, type LanDiscoveryEvent, parseFound } from './lan-discovery-parse.ts'
import { SerialQueue } from './serial-queue.ts'

const log = scopedLogger('lan-discovery')

/**
 * mDNS service type the editor + future multiplayer both advertise.
 * The TXT-record schema is documented in `docs/concepts/
 * collaboration-and-multiplayer.md` § 6.
 */
export const SERVICE_TYPE = '_pixelrpg._tcp'

const SERVER = 'org.freedesktop.Avahi.Server'
const ENTRY_GROUP = 'org.freedesktop.Avahi.EntryGroup'
const SERVICE_BROWSER = 'org.freedesktop.Avahi.ServiceBrowser'
const SERVICE_RESOLVER = 'org.freedesktop.Avahi.ServiceResolver'

/** Every network interface, and every protocol: `AVAHI_IF_UNSPEC`, `AVAHI_PROTO_UNSPEC`. */
const ANY = -1
/** `AVAHI_PROTO_INET`: the host listens on IPv4 only. */
const IPV4 = 0
/** `AVAHI_SERVER_RUNNING` and `AVAHI_ENTRY_GROUP_COLLISION`. */
const SERVER_RUNNING = 2
const GROUP_COLLISION = 3
/** A DNS label holds no more. */
const NAME_BYTES = 63
/** Nor one entry of a TXT record. */
const TXT_BYTES = 255
/** How many names to try when others on the network have the same one. */
const NAME_TRIES = 12

export interface SessionAdvertisement {
  /** Human-readable session label shown in the joiner's UI. */
  name: string
  /** TCP port the WebRTC offer endpoint (or signalling proxy) listens on. */
  port: number
  /** TXT records — drives the joiner's filter / status display. */
  txt: SessionTxt | HiddenSessionTxt
}

export interface SessionTxt {
  version: string
  kind: 'edit' | 'play'
  room: string
  host: string
  project: string
  peers?: string
  started: string
}

/** A game that is not listed: only its code leads to `find`. */
export interface HiddenSessionTxt {
  version: string
  kind: 'edit' | 'play'
  find: string
}

/** `text` cut so that it is no longer than `max` bytes, never in the middle of a letter. */
export function fitBytes(text: string, max: number): string {
  const encoder = new TextEncoder()
  let fitting = ''
  let used = 0
  for (const letter of text) {
    used += encoder.encode(letter).length
    if (used > max) break
    fitting += letter
  }
  return fitting
}

/**
 * Announces one shared game over mDNS. The daemon keeps the announcement only
 * as long as this app is connected to it, so a killed app takes it along.
 * Without a daemon nothing is announced and the code of the game still works.
 */
export class LanPublisher {
  private readonly queue = new SerialQueue()
  private stops: Array<() => void> = []
  private name = ''
  private group: string | null = null
  private started = false
  private closed = false

  constructor(
    private readonly bus: AvahiBus,
    private readonly serviceType = SERVICE_TYPE,
  ) {}

  publish(ad: SessionAdvertisement): void {
    if (this.closed) throw new Error('LanPublisher: already closed')
    if (this.started) throw new Error('LanPublisher: already publishing')
    this.started = true
    this.name = fitBytes(ad.name, NAME_BYTES)
    this.stops = [
      this.bus.onSignal(ENTRY_GROUP, (path, signal, [state]) => {
        if (path !== this.group || signal !== 'StateChanged' || state !== GROUP_COLLISION) return
        this.step(async () => {
          await this.takeOtherName()
          await this.announce(ad)
        })
      }),
      // The daemon renames the device when two have the same name; what was announced is void then.
      this.bus.onSignal(SERVER, (_path, signal, [state]) => {
        if (signal === 'StateChanged' && state === SERVER_RUNNING && this.group) this.step(() => this.announce(ad))
      }),
      this.bus.watch(
        () => this.step(() => this.announce(ad)),
        () => {
          this.group = null
        },
      ),
    ]
  }

  /** Stop advertising. Idempotent. */
  close(): void {
    if (this.closed) return
    this.closed = true
    for (const stop of this.stops) stop()
    // Behind a step that is still under way, which may be about to get a group.
    void this.queue.run(async () => {
      const group = this.group
      this.group = null
      if (group) await this.bus.call(group, ENTRY_GROUP, 'Free').catch(() => undefined)
    })
  }

  private step(task: () => Promise<void>): void {
    void this.queue
      .run(async () => {
        if (!this.closed) await task()
      })
      .catch((err: unknown) => log.warn('the game is not announced on the network', err))
  }

  private async announce(ad: SessionAdvertisement): Promise<void> {
    if (this.group) await this.bus.call(this.group, ENTRY_GROUP, 'Reset')
    else [this.group] = (await this.bus.call('/', SERVER, 'EntryGroupNew')) as [string]
    const group = this.group
    const txt = Object.entries(ad.txt).map(([key, value]) =>
      new TextEncoder().encode(fitBytes(`${key}=${value}`, TXT_BYTES)),
    )
    for (let tries = 1; ; tries++) {
      try {
        const values = [ANY, ANY, 0, this.name, this.serviceType, '', '', ad.port, txt]
        await this.bus.call(group, ENTRY_GROUP, 'AddService', { signature: '(iiussssqaay)', values })
        break
      } catch (err) {
        if (!(err instanceof AvahiError) || err.reason !== 'CollisionError' || tries === NAME_TRIES) throw err
        await this.takeOtherName()
      }
    }
    await this.bus.call(group, ENTRY_GROUP, 'Commit')
  }

  /** `My game` is `My game #2` where there is one already. */
  private async takeOtherName(): Promise<void> {
    const args = { signature: '(s)', values: [this.name] }
    ;[this.name] = (await this.bus.call('/', SERVER, 'GetAlternativeServiceName', args)) as [string]
  }
}

interface SeenService {
  name: string
  resolver: string | null
  service: DiscoveredService | null
}

/**
 * Looks for shared games on the network and tells about each one as it comes,
 * changes and goes. One game is seen once per network interface and protocol;
 * it is gone when it is gone on all of them.
 */
export class LanBrowser {
  private stops: Array<() => void> = []
  private browser: string | null = null
  private readonly seen = new Map<string, SeenService>()
  private onEvent: ((event: LanDiscoveryEvent) => void) | null = null
  private closed = false
  /** Questions to the daemon whose answer, the path of a new object, is not here yet. */
  private asking = 0
  /** What the daemon said about objects we do not know yet: an app that is busy reads the answer last. */
  private readonly early: Array<{ path: string; hear: () => void }> = []

  constructor(
    private readonly bus: AvahiBus,
    private readonly serviceType = SERVICE_TYPE,
  ) {}

  start(onEvent: (event: LanDiscoveryEvent) => void): void {
    if (this.closed) throw new Error('LanBrowser: already closed')
    if (this.onEvent) throw new Error('LanBrowser: already running')
    this.onEvent = onEvent
    this.stops = [
      this.bus.onSignal(SERVICE_BROWSER, (path, signal, args) => {
        this.hear(path, path === this.browser, () => {
          if (signal === 'ItemNew') void this.appeared(args)
          if (signal === 'ItemRemove') this.disappeared(args)
        })
      }),
      this.bus.onSignal(SERVICE_RESOLVER, (path, signal, args) => {
        if (signal !== 'Found') return
        const isKnown = [...this.seen.values()].some(({ resolver }) => resolver === path)
        this.hear(path, isKnown, () => this.found(path, args))
      }),
      this.bus.watch(
        () => void this.look(),
        () => {
          log.info('no Avahi daemon: games nearby are not listed, their codes still work')
          this.forgetAll()
          this.onEvent?.({ kind: 'looking', possible: false })
        },
      ),
    ]
  }

  /** Stop browsing. Idempotent. */
  close(): void {
    if (this.closed) return
    this.closed = true
    for (const stop of this.stops) stop()
    this.onEvent = null
    if (this.browser) this.free(this.browser, SERVICE_BROWSER)
    for (const { resolver } of this.seen.values()) if (resolver) this.free(resolver, SERVICE_RESOLVER)
    this.browser = null
    this.seen.clear()
    this.early.length = 0
  }

  private hear(path: string, isKnown: boolean, hear: () => void): void {
    if (isKnown) hear()
    else if (this.asking > 0) this.early.push({ path, hear })
  }

  /** Ask for a new object. `take` says which one it is; then what came about it before is heard. */
  private async ask(method: string, args: AvahiArgs, take: (path: string) => void): Promise<void> {
    this.asking++
    try {
      const [path] = (await this.bus.call('/', SERVER, method, args)) as [string]
      take(path)
      const ours = this.early.filter((one) => one.path === path)
      for (const { hear } of ours) hear()
    } finally {
      if (--this.asking === 0) this.early.length = 0
    }
  }

  private async look(): Promise<void> {
    try {
      const values = [ANY, ANY, this.serviceType, '', 0]
      await this.ask('ServiceBrowserNew', { signature: '(iissu)', values }, (path) => {
        if (this.closed) return this.free(path, SERVICE_BROWSER)
        this.browser = path
        this.onEvent?.({ kind: 'looking', possible: true })
      })
    } catch (err) {
      log.warn('cannot look for games nearby', err)
      this.onEvent?.({ kind: 'looking', possible: false })
    }
  }

  private async appeared(args: unknown[]): Promise<void> {
    const key = seenKey(args)
    if (this.seen.has(key)) return
    const [iface, protocol, name, type, domain] = args
    const item: SeenService = { name: name as string, resolver: null, service: null }
    this.seen.set(key, item)
    try {
      const values = [iface, protocol, name, type, domain, IPV4, 0]
      await this.ask('ServiceResolverNew', { signature: '(iisssiu)', values }, (path) => {
        if (this.seen.get(key) === item) item.resolver = path
        else this.free(path, SERVICE_RESOLVER)
      })
    } catch (err) {
      log.warn('cannot ask a game nearby where it is', err)
    }
  }

  private found(resolver: string, args: unknown[]): void {
    const item = [...this.seen.values()].find((one) => one.resolver === resolver)
    const service = item && parseFound(args)
    if (!service) return
    item.service = service
    this.onEvent?.({ kind: 'resolved', service })
  }

  private disappeared(args: unknown[]): void {
    const key = seenKey(args)
    const item = this.seen.get(key)
    if (!item) return
    this.seen.delete(key)
    if (item.resolver) this.free(item.resolver, SERVICE_RESOLVER)
    if (!item.service) return
    const other = [...this.seen.values()].find((one) => one.name === item.name && one.service)?.service
    this.onEvent?.(other ? { kind: 'resolved', service: other } : { kind: 'gone', serviceName: item.name })
  }

  private forgetAll(): void {
    const names = new Set([...this.seen.values()].filter((item) => item.service).map((item) => item.name))
    this.browser = null
    this.seen.clear()
    for (const serviceName of names) this.onEvent?.({ kind: 'gone', serviceName })
  }

  private free(path: string, iface: string): void {
    // The daemon may have gone, and the object with it.
    this.bus.call(path, iface, 'Free').catch(() => undefined)
  }
}

/** Interface, protocol, name: what makes one sighting of a service. */
function seenKey([iface, protocol, name]: unknown[]): string {
  return `${iface};${protocol};${name}`
}

export type { DiscoveredService, LanDiscoveryEvent }
