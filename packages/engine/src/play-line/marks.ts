import type { SpriteSetData } from '../types/data/SpriteSetData.ts'
import type { GameProjectData, MapData } from '../types/data/index.ts'

/*
 * Whether two devices have the same game. The project is compared with every scene, each map when
 * somebody comes to it and the sheets it is drawn from with it, so nothing has to be
 * loaded for it. Which file a sound has counts, for it may get another one in the run, and what is in the file is not
 * looked at. Of the pictures only those count that were drawn on in the run: with another one the game looks another
 * way and goes the same.
 */

/** A short sign for a project: the same for the same game, in whatever order and by whatever app it was written. */
export function gameMark(project: GameProjectData): string {
  return signOf([project, { sounds: (project.sounds ?? []).map(({ id, path }) => ({ id, file: path })) }])
}

/** The same for one map. */
export function mapMark(map: MapData): string {
  return signOf([map])
}

/** The same for a sheet, but for its picture. */
export function sheetMark(sheet: SpriteSetData): string {
  return signOf([sheet])
}

/** A picture as it crosses, a PNG as base64. */
export function pictureMark(picture: string): string {
  return signOf([picture])
}

/** A file, for whoever got it in pieces. */
export function fileMark(bytes: Uint8Array): string {
  let [one, two] = [0x811c9dc5, 0x1234567]
  // By hand and four at once, or a long piece of music would cost a frame.
  const whole = bytes.length & ~3
  for (let i = 0; i < whole; i += 4) {
    const word = bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24)
    one = Math.imul(one ^ word, 0x01000193)
    one ^= one >>> 15
    two = Math.imul(two ^ word, 0x5bd1e995)
    two ^= two >>> 13
  }
  for (const byte of bytes.subarray(whole)) {
    one = Math.imul(one ^ byte, 0x01000193)
    two = Math.imul(two ^ byte, 0x5bd1e995)
  }
  return [one, two, bytes.length].map((part) => (mixed(part) >>> 0).toString(36)).join('-')
}

const WITH = '/'

/** The mark of a sheet that was changed in the run, with the one of its picture where that crossed. */
export function drawnSheetMark(sheet: string, picture: string | null): string {
  return picture === null ? sheet : `${sheet}${WITH}${picture}`
}

/** Whether a scene takes the picture of that sheet as well, and not only what is said about it. */
export function asksForPicture(needed: string | undefined): boolean {
  return needed?.includes(WITH) ?? false
}

/** Of no use in a run: what only the editor knows, and where a file lies. */
const LEFT_OUT: ReadonlySet<string> = new Set(['editorData', 'path', 'unread', 'mapCategories', 'category'])

/** Their entries are found by their id, so their order says nothing. Where it does, as with layers or steps, it counts. */
const BY_ID: ReadonlySet<string> = new Set([
  'credits',
  'entityLibrary',
  'flags',
  'items',
  'maps',
  'objectPlacements',
  'routines',
  'sounds',
  'spriteSets',
  'sprites',
  'zones',
])

/** What a layer is when the file does not say it. */
const DEFAULTS: Readonly<Record<string, unknown>> = { visible: true, locked: false, plane: 'ground' }

function signOf(parts: readonly unknown[]): string {
  return [0x811c9dc5, 0x1234567].map((seed) => (hashOf(parts, seed, false) >>> 0).toString(36)).join('-')
}

function hashOf(value: unknown, seed: number, isBag: boolean): number {
  if (typeof value === 'string') return hashText(value, seed)
  if (Array.isArray(value)) return isBag ? hashBag(value, seed) : hashList(value, seed)
  if (value !== null && typeof value === 'object') return hashObject(value as Record<string, unknown>, seed)
  return hashText(`${typeof value} ${String(value)}`, seed)
}

function hashText(text: string, seed: number): number {
  let hash = seed ^ 0x5bd1e995
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    // The end of a line is written in two ways.
    if (code === 13 && text.charCodeAt(i + 1) === 10) continue
    hash = Math.imul(hash ^ code, 0x01000193)
  }
  return mixed(hash)
}

function hashList(list: readonly unknown[], seed: number): number {
  let hash = seed ^ 0x2545f491
  for (const entry of list) hash = mixed(Math.imul(hash, 31) ^ hashOf(entry, seed, false))
  return hash
}

/** A sum, so the order does not matter. Tiles that lie on one another keep theirs: it is what is seen. */
function hashBag(bag: readonly unknown[], seed: number): number {
  const piles = new Map<string, number>()
  let sum = 0
  for (const entry of bag) {
    const { x, y } = (entry ?? {}) as { x?: unknown; y?: unknown }
    let height = 0
    if (x !== undefined) {
      const cell = `${x},${y}`
      height = piles.get(cell) ?? 0
      piles.set(cell, height + 1)
    }
    sum = (sum + mixed(hashOf(entry, seed, false) + height)) | 0
  }
  return mixed(sum ^ bag.length)
}

function hashObject(object: Record<string, unknown>, seed: number): number {
  let sum = 0
  for (const key in object) {
    const value = object[key]
    if (LEFT_OUT.has(key) || isNothing(value) || DEFAULTS[key] === value) continue
    sum = (sum + mixed(Math.imul(hashText(key, seed), 31) ^ hashOf(value, seed, BY_ID.has(key)))) | 0
  }
  return mixed(sum ^ 0x3c6ef372)
}

/** Some apps leave out what is empty, others write it. */
function isNothing(value: unknown): boolean {
  if (value === undefined || value === null) return true
  if (typeof value !== 'object') return false
  for (const _ in value) return false
  return true
}

/** Every bit of `hash` counts for every bit of what comes out, or a sum of alike things would cancel out. */
function mixed(hash: number): number {
  let bits = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b)
  bits = Math.imul(bits ^ (bits >>> 13), 0xc2b2ae35)
  return bits ^ (bits >>> 16)
}
