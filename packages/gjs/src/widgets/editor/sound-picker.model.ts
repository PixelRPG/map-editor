// Pure model behind the sound picker: the list a sound choice offers, how a
// stored id is read back as a name, and what an imported file becomes in the
// bank. GTK-free (and gettext-free) so it can be specced; the caller owns
// every translated string.

import {
  type CreditEntry,
  isBuiltinSoundPath,
  type LocalizedText,
  markedId,
  resolveText,
  type SoundEntry,
  type SoundKind,
} from '@pixelrpg/engine'

/** One sound as the picker lists it: the stored id, the name shown and what it is for. */
export interface SoundChoice {
  value: string
  label: string
  kind: SoundKind
}

/** The sounds of `kind` (every sound when absent), named in `locale`: one's own first, else in bank order. */
export function soundChoices(
  sounds: readonly SoundEntry[],
  kind: SoundKind | undefined,
  locale: string,
): SoundChoice[] {
  const isOwn = ({ path }: SoundEntry) => !isBuiltinSoundPath(path)
  return sounds
    .filter((s) => kind === undefined || s.kind === kind)
    .toSorted((a, b) => Number(isOwn(b)) - Number(isOwn(a)))
    .map((s) => ({ value: s.id, label: resolveText(s.name as LocalizedText, locale, s.id), kind: s.kind }))
}

/** A sound's name for display; an id the bank lost reads `missing`, never the raw id. */
export function soundDisplayName(choices: readonly SoundChoice[], id: string, missing: string): string {
  if (!id) return ''
  return choices.find((c) => c.value === id)?.label ?? missing
}

/** The id for an imported file called `fileName`: a slug, made unique among `taken`; `idMark` as in the engine's `markedId`. */
export function importedSoundId(fileName: string, taken: readonly string[], idMark?: string): string {
  const stem = fileName.replace(/\.[^.]*$/, '')
  const name =
    stem
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'sound'
  const slug = markedId(name, idMark)
  if (!taken.includes(slug)) return slug
  let n = 2
  while (taken.includes(`${slug}-${n}`)) n++
  return `${slug}-${n}`
}

/** The name an imported file shows in the picker: the file name without its extension, spaces for dashes. */
export function importedSoundName(fileName: string): string {
  const stem = fileName
    .replace(/\.[^.]*$/, '')
    .replace(/[_-]+/g, ' ')
    .trim()
  return stem || fileName
}

/** The lower-case extension of `fileName` including the dot, or `''`. */
export function soundFileExtension(fileName: string): string {
  const m = /\.([A-Za-z0-9]+)$/.exec(fileName)
  return m ? `.${m[1].toLowerCase()}` : ''
}

/** The endings of the files the engine can play. */
export const SOUND_FILE_ENDINGS = ['ogg', 'wav', 'mp3', 'flac', 'opus'] as const

/**
 * Project-relative path an imported sound is copied to. `mark` is made of what
 * is in the file, so another sound of the same name, also one that somebody
 * else adds to their copy, gets a file of its own.
 */
export function importedSoundPath(id: string, mark: string, fileName: string): string {
  return `sounds/${id}-${mark}${soundFileExtension(fileName)}`
}

/** The bank entry and the credits line an imported file adds. */
export function importedSound(
  fileName: string,
  mark: string,
  kind: SoundKind,
  takenSoundIds: readonly string[],
  takenCreditIds: readonly string[],
  idMark?: string,
): { sound: SoundEntry; credit: CreditEntry } {
  const id = importedSoundId(fileName, takenSoundIds, idMark)
  const name = importedSoundName(fileName)
  let creditId = `sound-${id}`
  let n = 2
  while (takenCreditIds.includes(creditId)) creditId = `sound-${id}-${n++}`
  return {
    sound: { id, name, path: importedSoundPath(id, mark, fileName), kind },
    credit: { id: creditId, role: kind === 'music' ? 'music' : 'sound', name },
  }
}
