import { createHash } from 'node:crypto'
import { gunzipSync, gzipSync } from 'node:zlib'

import {
  captureProjectSnapshot,
  fileNameProblem,
  fileProblem,
  type GameProjectResource,
  MAX_ALL_FILES_BYTES,
  namedFiles,
  parseProjectSnapshot,
  type ProjectFileKind,
  type ProjectFiles,
  type ProjectSnapshot,
  serializeProjectSnapshot,
} from '@pixelrpg/engine'

/** A sound, title picture or licence text of a game. It travels behind the game, which can begin without it. */
export interface LaterFile {
  readonly path: string
  readonly size: number
  /** {@link markOf} what is in it. */
  readonly mark: string
}

/** With what it is for, as the game says it. */
export interface NamedFile extends LaterFile {
  readonly kind: ProjectFileKind
}

/** A game on its way to somebody who plays along. */
export interface GamePack {
  /** Stands for exactly this state of it: the maps, the pictures and every later file. */
  readonly mark: string
  readonly bytes: Uint8Array
  readonly files: readonly NamedFile[]
}

/** What is in one. */
export interface UnpackedGame {
  readonly game: ProjectSnapshot
  /** In the order of the sender, who is asked for them by their place in it. */
  readonly files: readonly NamedFile[]
}

/** A checksum nobody finds other contents for. */
export function markOf(content: string | Uint8Array): string {
  return createHash('sha256').update(content).digest('hex')
}

const MARK = /^[0-9a-f]{64}$/

export function isMark(value: unknown): value is string {
  return typeof value === 'string' && MARK.test(value)
}

type ReadFile = (path: string, kind: ProjectFileKind) => Uint8Array | null

/** The open game as it is now, for playing: without the history of who built what. */
export async function gameNow(
  resource: GameProjectResource,
  pictures: ProjectFiles,
  read: ReadFile,
): Promise<UnpackedGame> {
  const { maps, ...rest } = await captureProjectSnapshot(resource, pictures)
  const files = [...namedFiles(rest.project, rest.spriteSets)].flatMap(([path, kind]): NamedFile[] => {
    const bytes = read(path, kind)
    // The game goes without it here too.
    return bytes && !fileProblem(path, kind, bytes) ? [{ path, kind, size: bytes.length, mark: markOf(bytes) }] : []
  })
  return { game: { ...rest, maps: maps.map(({ path, data }) => ({ path, data })) }, files }
}

/** The same for one that goes over the line. */
export async function packGame(
  resource: GameProjectResource,
  pictures: ProjectFiles,
  read: ReadFile,
): Promise<GamePack> {
  const { game, files } = await gameNow(resource, pictures, read)
  return sealed(game, files)
}

/** As it goes over the line. */
export function sealed(game: ProjectSnapshot, files: readonly NamedFile[]): GamePack {
  const said = files.map(({ path, size, mark }): LaterFile => ({ path, size, mark }))
  // No line of JSON has a line break in it.
  const text = `${JSON.stringify(said)}\n${serializeProjectSnapshot(game)}`
  return { mark: markOf(text), bytes: gzipSync(text), files }
}

/**
 * What came, checked as if somebody wanted to do harm with it: how big it gets,
 * where each part of it wants to go, and that it is what was announced. Throws
 * when it cannot be used, before anything is on the disk.
 */
export function unpackGame(bytes: Uint8Array, mark: string): UnpackedGame {
  // A few KB can unpack to gigabytes, so it is stopped on the way.
  const text = new TextDecoder().decode(gunzipSync(bytes, { maxOutputLength: MAX_ALL_FILES_BYTES }))
  if (markOf(text) !== mark) throw new Error('not the game that was announced')
  const end = text.indexOf('\n')
  const game = parseProjectSnapshot(text.slice(end + 1))
  const said: unknown = JSON.parse(text.slice(0, Math.max(0, end)))
  // What a file is for is read in the game and not taken from whoever sends it.
  const named = namedFiles(game.project, game.spriteSets)
  let room = MAX_ALL_FILES_BYTES - text.length
  const files = (Array.isArray(said) ? said : []).map((one: Partial<LaterFile> | null) => {
    const { path = '', size = -1, mark: ofFile } = one ?? {}
    const kind = named.get(path)
    if (!kind || !Number.isInteger(size) || size < 0 || !isMark(ofFile) || fileNameProblem(path, kind, size))
      throw new Error(`a file that does not belong to the game: ${JSON.stringify(path)}`)
    named.delete(path)
    room -= size
    return { path, size, mark: ofFile, kind }
  })
  if (room < 0) throw new Error('too much in one game')
  return { game, files }
}
