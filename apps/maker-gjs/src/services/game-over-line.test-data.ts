import { LineEvents, type LineMessage, PROJECT_SNAPSHOT_VERSION, type ProjectSnapshot } from '@pixelrpg/engine'

import { GameGiver, type GameArrival, type GameStore, GameTaker } from './game-over-line.ts'
import { type GamePack, type LaterFile, markOf, type NamedFile, sealed, type UnpackedGame } from './game-pack.ts'

type Line = ConstructorParameters<typeof GameTaker>[0]

/** Two ends of one line in this process. What is said on it is text, as on a real one. */
export function linePair() {
  const said: LineMessage[] = []
  const end = () => ({ events: new LineEvents() as Line['events'], isOpen: true, send: (_: LineMessage) => {} })
  const [host, guest] = [end(), end()]
  const connect = (from: typeof host, to: typeof host) => {
    from.send = (message) => {
      said.push(message)
      const text = JSON.stringify(message)
      setTimeout(() => to.isOpen && to.events.emit('message', JSON.parse(text)), 0)
    }
  }
  connect(host, guest)
  connect(guest, host)
  const cut = () => {
    for (const one of [host, guest]) {
      one.isOpen = false
      one.events.emit('ended', { by: 'lost' })
    }
  }
  return { host: host as Line, guest: guest as Line, said, cut }
}

const OGG = new TextEncoder().encode('OggS')

/** A sound of `size` bytes, another one for each `seed`. */
export function sound(size: number, seed = 1): Uint8Array {
  const bytes = Uint8Array.from({ length: size }, (_, at) => (at * 31 + seed * 7 + (at >> 8)) & 0xff)
  bytes.set(OGG)
  return bytes
}

/** A small game that names `files`, with `words` in it to make it another one. */
export function smallGame(files: ReadonlyMap<string, Uint8Array> = new Map(), words = 'Meadow'): ProjectSnapshot {
  return {
    version: PROJECT_SNAPSHOT_VERSION,
    projectFilename: 'game-project.json',
    project: {
      version: '1.0.0',
      id: 'g',
      name: words,
      maps: [{ id: 'm', type: 'map', name: 'M', path: 'maps/m.json' }],
      spriteSets: [],
      sounds: [...files.keys()].map((path, at) => ({ id: `s${at}`, kind: 'sfx', name: path, path })),
      startup: { initialMapId: 'm' },
    },
    maps: [],
    spriteSets: [],
  } as unknown as ProjectSnapshot
}

export const listed = (files: ReadonlyMap<string, Uint8Array>): NamedFile[] =>
  [...files].map(([path, bytes]) => ({ path, kind: 'sound' as const, size: bytes.length, mark: markOf(bytes) }))

/** The cache of a guest, without a disk. */
export class MemoryStore implements GameStore {
  readonly games = new Map<string, UnpackedGame>()
  readonly files = new Map<string, Uint8Array>()
  onAdded: () => void = () => {}
  find = (mark: string) => (this.games.has(mark) ? `/${mark}/game-project.json` : null)
  place = async (mark: string, game: UnpackedGame) => {
    this.games.set(mark, game)
    return `/${mark}/game-project.json`
  }
  missing = (mark: string) =>
    (this.games.get(mark)?.files ?? [])
      .map((file, at) => ({ ...file, at }))
      .filter(({ path }) => !this.files.has(`${mark}/${path}`))
  add = (mark: string, { path }: LaterFile, bytes: Uint8Array) => {
    this.files.set(`${mark}/${path}`, bytes)
    this.onAdded()
    return true
  }
}

/** A host with a game, and what a guest hears of it. */
export function giving(files: ReadonlyMap<string, Uint8Array> = new Map()) {
  /** `onDisk`: what lies there when a file is read, which can be another thing than when the game was packed. */
  const state = { game: smallGame(files), files, onDisk: new Map(files), packed: 0, onPack: () => {} }
  const giver = new GameGiver({
    pack: async (): Promise<GamePack> => {
      state.packed++
      await Promise.resolve()
      state.onPack()
      return sealed(state.game, listed(state.files))
    },
    read: ({ path }) => state.onDisk.get(path) ?? null,
  })
  const come = (store = new MemoryStore(), now?: () => number, onProgress: (share: number) => void = () => {}) => {
    const line = linePair()
    const heard = { progress: [] as number[], ready: [] as string[], files: [] as unknown[], failed: [] as string[] }
    const on: GameArrival = {
      onProgress: (share) => {
        heard.progress.push(share)
        onProgress(share)
      },
      onReady: (path) => heard.ready.push(path),
      onFiles: (result) => heard.files.push(result),
      onFailed: (error) => heard.failed.push(String(error)),
    }
    giver.give(line.host)
    const taker = new GameTaker(line.guest, store, on, now)
    return { ...line, store, heard, taker }
  }
  return { state, giver, come }
}
