import type { GameProjectData } from '../types/index.ts'
import { isBuiltinSoundPath, isSoundKind, soundPathError, type SoundEntry } from '../types/data/SoundEntry.ts'
import { isHttpUrl } from '../types/data/CreditEntry.ts'

/** The sound of `project` with this stable `id`, or `undefined` when the bank has none. */
export function resolveSound(project: Pick<GameProjectData, 'sounds'>, id: string): SoundEntry | undefined {
  return project.sounds?.find((sound) => sound.id === id)
}

/**
 * Every problem in the project's sound bank, one line each, in file order.
 * Empty when the bank is sound. Pure: reads the data, touches no file.
 */
export function soundBankErrors(project: Pick<GameProjectData, 'sounds'>): string[] {
  const errors: string[] = []
  const seen = new Set<string>()
  for (const sound of project.sounds ?? []) {
    const label = `sound "${sound.id}"`
    if (seen.has(sound.id)) errors.push(`${label}: duplicate id`)
    seen.add(sound.id)
    if (!isSoundKind(sound.kind)) errors.push(`${label}: unknown kind "${String(sound.kind)}"`)
    const pathError = soundPathError(sound.path)
    if (pathError) errors.push(`${label}: ${pathError}`)
    if (sound.url !== undefined && !isHttpUrl(sound.url)) errors.push(`${label}: url must be an http(s) URL`)
  }
  return errors
}

/**
 * The project files the bank declares (`path`, `licenseFile`), which must
 * exist on disk. `builtin:<id>` paths name the starter bank and are not
 * files of the project, so they are left out; `unknownBuiltinSounds`
 * (builtin-sounds.ts) checks those against the shipped bank.
 */
export function soundFilesToCheck(project: Pick<GameProjectData, 'sounds'>): string[] {
  const files: string[] = []
  for (const sound of project.sounds ?? []) {
    for (const file of [sound.path, sound.licenseFile]) {
      if (file !== undefined && !isBuiltinSoundPath(file)) files.push(file)
    }
  }
  return files
}
