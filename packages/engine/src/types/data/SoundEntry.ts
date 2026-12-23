import { isHttpUrl } from './CreditEntry.ts'
import { isLocalizedText, type LocalizedText } from './LocalizedText.ts'

/** What a sound is for. A CLOSED set: music loops under a scene, sfx fire once on an event. */
export const SOUND_KINDS = ['music', 'sfx'] as const

export type SoundKind = (typeof SOUND_KINDS)[number]

/** Prefix of a path that names a sound of the starter bank instead of a project file. */
export const BUILTIN_SOUND_PREFIX = 'builtin:'

/**
 * One sound of a project's sound bank. Stored in `GameProjectData.sounds`;
 * actions and scenes will name a sound by its `id`, never by its path.
 */
export interface SoundEntry {
  /** Stable id (the key for references, edits and sync). Unique within the bank. */
  id: string
  /** What editor pickers show; authored text, so it may be per language. */
  name: LocalizedText
  /** Project-relative file, or `builtin:<id>` for a sound of the starter bank. */
  path: string
  kind: SoundKind
  /** Licence name, e.g. `CC0` or `CC BY 4.0`. */
  license?: string
  /** Project-relative licence text that travels with borrowed audio. */
  licenseFile?: string
  /** Source page. Only `http:` / `https:` URLs are valid. */
  url?: string
  /** Start over when it ends. Absent = the kind's default (music loops, sfx does not). */
  loop?: boolean
  /** Playback gain, 0 to 1. Absent = full. */
  volume?: number
}

export function isSoundKind(value: unknown): value is SoundKind {
  return typeof value === 'string' && (SOUND_KINDS as readonly string[]).includes(value)
}

/** True for a `builtin:<id>` path. */
export function isBuiltinSoundPath(path: string): boolean {
  return path.startsWith(BUILTIN_SOUND_PREFIX) && path.length > BUILTIN_SOUND_PREFIX.length
}

/** True when `path` stays inside the project directory: relative, no `..`, no backslash, no drive, no URL. */
export function isProjectRelativePath(path: unknown): path is string {
  if (typeof path !== 'string' || path.length === 0) return false
  if (path.includes('\\') || path.startsWith('/')) return false
  // Control characters: a URL drops tabs and line breaks, so they could hide what the checks below look for.
  if ([...path].some((ch) => ch < ' ')) return false
  // A drive letter, or a URL that would be fetched as it stands.
  if (/^[a-z][a-z0-9+.-]*:/i.test(path)) return false
  // The path ends up in a URL, where `%2e%2e` climbs like `..`.
  return !path.split('/').some((segment) => /^(\.|%2e){2}$/i.test(segment))
}

/** Why `path` is not a valid sound path, or `null` when it is. */
export function soundPathError(path: unknown): string | null {
  if (typeof path !== 'string' || path.length === 0) return 'path is required'
  if (path.startsWith(BUILTIN_SOUND_PREFIX)) {
    return isBuiltinSoundPath(path) ? null : 'builtin path needs an id'
  }
  return isProjectRelativePath(path) ? null : 'path must stay inside the project directory'
}

/** Why `value` is not a valid {@link SoundEntry}, or `null` when it is. */
export function soundEntryError(value: unknown): string | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return 'not an object'
  const v = value as Record<string, unknown>
  if (typeof v.id !== 'string' || v.id.length === 0) return 'id is required'
  if (!isLocalizedText(v.name)) return 'name must be a string or a map of strings'
  if (typeof v.name === 'string' && v.name.trim().length === 0) return 'name is required'
  const pathError = soundPathError(v.path)
  if (pathError) return pathError
  if (!isSoundKind(v.kind)) return `unknown kind "${String(v.kind)}"`
  if (v.license !== undefined && typeof v.license !== 'string') return 'license must be a string'
  if (v.licenseFile !== undefined && !isProjectRelativePath(v.licenseFile)) {
    return 'licenseFile must stay inside the project directory'
  }
  if (v.url !== undefined && (typeof v.url !== 'string' || !isHttpUrl(v.url))) return 'url must be an http(s) URL'
  if (v.loop !== undefined && typeof v.loop !== 'boolean') return 'loop must be a boolean'
  if (v.volume !== undefined && (typeof v.volume !== 'number' || !(v.volume >= 0 && v.volume <= 1))) {
    return 'volume must be a number from 0 to 1'
  }
  return null
}

export function isSoundEntry(value: unknown): value is SoundEntry {
  return soundEntryError(value) === null
}

/**
 * The entries of `list` that are valid, first occurrence of each id wins,
 * only the known fields copied — the guard credits get, so a peer cannot
 * make the project unsaveable or point a path outside the project.
 */
export function sanitizeSounds(list: readonly unknown[]): SoundEntry[] {
  const seen = new Set<string>()
  const out: SoundEntry[] = []
  for (const item of list) {
    if (!isSoundEntry(item) || seen.has(item.id)) continue
    seen.add(item.id)
    const entry: SoundEntry = {
      id: item.id,
      name: typeof item.name === 'string' ? item.name : { ...item.name },
      path: item.path,
      kind: item.kind,
    }
    if (item.license !== undefined) entry.license = item.license
    if (item.licenseFile !== undefined) entry.licenseFile = item.licenseFile
    if (item.url !== undefined) entry.url = item.url
    if (item.loop !== undefined) entry.loop = item.loop
    if (item.volume !== undefined) entry.volume = item.volume
    out.push(entry)
  }
  return out
}
