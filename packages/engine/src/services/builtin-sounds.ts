import type { GameProjectData } from '../types/index.ts'
import { BUILTIN_SOUND_PREFIX, isBuiltinSoundPath, type SoundEntry, type SoundKind } from '../types/data/SoundEntry.ts'

/** Directory of the shipped starter bank, relative to the engine package. */
export const BUILTIN_SOUND_ASSET_DIR = 'assets/sounds'

/** Licence text that travels with the bank, inside {@link BUILTIN_SOUND_ASSET_DIR}. */
export const BUILTIN_SOUND_LICENSE_FILE = 'LICENSE.txt'

interface BuiltinSoundSpec {
  id: string
  en: string
  de: string
  kind: SoundKind
  /** File name inside {@link BUILTIN_SOUND_ASSET_DIR}. */
  file: string
  url: string
  loop?: boolean
}

const KENNEY_IMPACT = 'https://kenney.nl/assets/impact-sounds'
const KENNEY_RPG = 'https://kenney.nl/assets/rpg-audio'
const KENNEY_INTERFACE = 'https://kenney.nl/assets/interface-sounds'

const SPECS: readonly BuiltinSoundSpec[] = [
  { id: 'step', en: 'Footstep', de: 'Schritt', kind: 'sfx', file: 'step.ogg', url: KENNEY_IMPACT },
  { id: 'open', en: 'Open door', de: 'Tür öffnen', kind: 'sfx', file: 'open.ogg', url: KENNEY_RPG },
  { id: 'chest', en: 'Open chest', de: 'Truhe öffnen', kind: 'sfx', file: 'chest.ogg', url: KENNEY_RPG },
  { id: 'pick-up', en: 'Pick up', de: 'Aufheben', kind: 'sfx', file: 'pick-up.ogg', url: KENNEY_RPG },
  { id: 'confirm', en: 'Confirm', de: 'Bestätigen', kind: 'sfx', file: 'confirm.ogg', url: KENNEY_INTERFACE },
  { id: 'cancel', en: 'Cancel', de: 'Abbrechen', kind: 'sfx', file: 'cancel.ogg', url: KENNEY_INTERFACE },
  { id: 'bump', en: 'Bump', de: 'Anstoßen', kind: 'sfx', file: 'bump.ogg', url: KENNEY_IMPACT },
  { id: 'hurt', en: 'Hurt', de: 'Treffer', kind: 'sfx', file: 'hurt.ogg', url: KENNEY_IMPACT },
  {
    id: 'forest-ambience',
    en: 'Forest ambience',
    de: 'Waldgeräusche',
    kind: 'music',
    file: 'forest-ambience.ogg',
    url: 'https://opengameart.org/content/forest-ambience',
    loop: true,
  },
]

/** The `id` of a `builtin:<id>` path, or `undefined` for any other path. */
export function builtinSoundId(path: string): string | undefined {
  return isBuiltinSoundPath(path) ? path.slice(BUILTIN_SOUND_PREFIX.length) : undefined
}

/**
 * The file of a `builtin:<id>` path relative to the engine's asset root
 * (`assets/sounds/<file>`), or `undefined` when the path is not a builtin or
 * the bank has no such id. Hosts join it to wherever they install the root.
 */
export function resolveBuiltinSoundFile(path: string): string | undefined {
  const id = builtinSoundId(path)
  const spec = id === undefined ? undefined : SPECS.find((s) => s.id === id)
  return spec ? `${BUILTIN_SOUND_ASSET_DIR}/${spec.file}` : undefined
}

/** Every file name of the starter bank, for guards that check the shipped assets. */
export function builtinSoundFiles(): string[] {
  return SPECS.map((s) => s.file)
}

/** The starter bank as sound entries a project can adopt unchanged. */
export function builtinSoundBank(): SoundEntry[] {
  return SPECS.map((s) => {
    const entry: SoundEntry = {
      id: s.id,
      name: { en: s.en, de: s.de },
      path: `${BUILTIN_SOUND_PREFIX}${s.id}`,
      kind: s.kind,
      license: 'CC0',
      url: s.url,
    }
    if (s.loop !== undefined) entry.loop = s.loop
    return entry
  })
}

/** The `builtin:` paths of the project's bank that name no sound of the starter bank. */
export function unknownBuiltinSounds(project: Pick<GameProjectData, 'sounds'>): string[] {
  const unknown: string[] = []
  for (const sound of project.sounds ?? []) {
    if (isBuiltinSoundPath(sound.path) && resolveBuiltinSoundFile(sound.path) === undefined) unknown.push(sound.path)
  }
  return unknown
}
