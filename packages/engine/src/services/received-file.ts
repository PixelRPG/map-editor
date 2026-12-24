import { isBuiltinSoundPath, isProjectRelativePath } from '../types/data/SoundEntry.ts'
import type { GameProjectData, SpriteSetData } from '../types/index.ts'
import { base64ToBytes } from '../utils/base64.ts'
import { pngSize } from './skin-file.ts'

/**
 * The files of a game that came from somebody else: which ones it names, and
 * whether the bytes that arrived for one may be stored. Pure, so everything is
 * decided before the first byte is written.
 */

/** What a file is for. It decides which endings and how many bytes it may have. */
export type ProjectFileKind = 'sound' | 'picture' | 'text'

/** Why a file is left out. */
export type FileProblem = 'path' | 'ending' | 'size' | 'content'

const MiB = 1024 * 1024

export const MAX_FILE_BYTES: Readonly<Record<ProjectFileKind, number>> = {
  sound: 10 * MiB,
  picture: 10 * MiB,
  text: 256 * 1024,
}

/** All files of one game together. */
export const MAX_ALL_FILES_BYTES = 64 * MiB

/** A small PNG can unpack to gigabytes, so its measures count as well. */
export const MAX_PICTURE_SIDE = 4096

const startsWith = (bytes: Uint8Array, text: string, at = 0) =>
  [...text].every((char, i) => bytes[at + i] === char.charCodeAt(0))

const isOgg = (bytes: Uint8Array) => startsWith(bytes, 'OggS')

/** An ID3 tag, or the first frame: eleven set bits and a layer that exists. */
const isMp3 = (bytes: Uint8Array) =>
  startsWith(bytes, 'ID3') || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 && (bytes[1] & 0x06) !== 0)

function isPicture(bytes: Uint8Array): boolean {
  const size = pngSize(bytes)
  return !!size && [size.width, size.height].every((side) => side > 0 && side <= MAX_PICTURE_SIDE)
}

function isText(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return true
  } catch {
    return false
  }
}

/** Every ending there is, and what a file with it has to look like. */
const ENDINGS: Readonly<Record<ProjectFileKind, Readonly<Record<string, (bytes: Uint8Array) => boolean>>>> = {
  sound: {
    ogg: isOgg,
    opus: isOgg,
    wav: (bytes) => startsWith(bytes, 'RIFF') && startsWith(bytes, 'WAVE', 8),
    mp3: isMp3,
    flac: (bytes) => startsWith(bytes, 'fLaC'),
  },
  picture: { png: isPicture },
  text: { txt: isText, md: isText },
}

const looksRight = (path: string, kind: ProjectFileKind) => {
  const ending = /\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase() ?? ''
  return Object.hasOwn(ENDINGS[kind], ending) ? ENDINGS[kind][ending] : null
}

/** Why a file of `size` bytes cannot be taken, before there are bytes to look at; `null` when it can. */
export function fileNameProblem(path: string, kind: ProjectFileKind, size = 0): FileProblem | null {
  if (!isProjectRelativePath(path)) return 'path'
  if (!looksRight(path, kind)) return 'ending'
  return size > MAX_FILE_BYTES[kind] ? 'size' : null
}

/** Why `bytes` may not be stored as `path`, or `null` when they may. */
export function fileProblem(path: string, kind: ProjectFileKind, bytes: Uint8Array): FileProblem | null {
  return fileNameProblem(path, kind, bytes.length) ?? (looksRight(path, kind)?.(bytes) ? null : 'content')
}

const URL_START = /^[a-z][a-z0-9+.-]*:/i

/**
 * `path`, named by a file in `folder`, seen from the project folder and
 * without `.` and `..`. `null` when it leads out of the project.
 */
export function projectPathFrom(folder: string, path: string): string | null {
  if (path.startsWith('/') || URL_START.test(path)) return null
  const out: string[] = []
  for (const segment of `${folder}/${path}`.split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment !== '..') out.push(segment)
    else if (out.pop() === undefined) return null
  }
  const joined = out.join('/')
  return isProjectRelativePath(joined) ? joined : null
}

const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))

/** The licence text a sprite set names, seen from the project folder, or `null`. */
export function licenceFileOf(descriptorPath: string, set: SpriteSetData): string | null {
  const file: unknown = set.properties?.licenseFile
  return typeof file === 'string' ? projectPathFrom(folderOf(descriptorPath), file) : null
}

/**
 * The files a game names beside its maps, its sheets and its window picture:
 * sounds, the title picture and licence texts, by their path in the project.
 * Nothing that is missing here is ever read for somebody else or taken from them.
 */
export function namedFiles(
  project: Pick<GameProjectData, 'sounds' | 'startup'>,
  spriteSets: Iterable<{ path: string; data: SpriteSetData }> = [],
): Map<string, ProjectFileKind> {
  const files = new Map<string, ProjectFileKind>()
  const add = (path: string | null | undefined, kind: ProjectFileKind) => {
    const inside = typeof path === 'string' ? projectPathFrom('', path) : null
    if (inside && !files.has(inside)) files.set(inside, kind)
  }
  for (const sound of project.sounds ?? []) {
    if (!isBuiltinSoundPath(sound.path)) add(sound.path, 'sound')
    add(sound.licenseFile, 'text')
  }
  add(project.startup?.title?.image?.path, 'picture')
  for (const { path, data } of spriteSets) add(licenceFileOf(path, data), 'text')
  return files
}

/** What `base64` holds, or `null` when that is not a file of this kind that may be stored as `path`. */
export function receivedFile(path: string, kind: ProjectFileKind, base64: unknown): Uint8Array | null {
  if (typeof base64 !== 'string' || base64.length > (MAX_FILE_BYTES[kind] * 4) / 3 + 4) return null
  // Not every platform refuses what is no base64.
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) return null
  try {
    const bytes = base64ToBytes(base64)
    return fileProblem(path, kind, bytes) ? null : bytes
  } catch {
    return null
  }
}

const PNG_URL = 'data:image/png;base64,'

/**
 * A sheet from somebody else as it may be stored. Its picture is a file beside
 * it or inside it. An address on the web would tell its owner who opens the
 * game, so it is replaced by the name of a file that is not there: the picture
 * counts as missing, now and whenever the copy is opened again. That name is
 * fixed, because an id can be made to read as an address. A ":" anywhere counts
 * as one: a URL parser passes over spaces and tabs in front of it.
 */
export function receivedSheet(set: SpriteSetData): SpriteSetData {
  const path: unknown = set.image?.path
  if (!set.image || typeof path !== 'string' || !/^\/|[:\\]/.test(path)) return set
  if (path.startsWith(PNG_URL) && receivedFile('sheet.png', 'picture', path.slice(PNG_URL.length))) return set
  return { ...set, image: { ...set.image, path: 'missing.png' } }
}
