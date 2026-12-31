import {
  type GameProjectData,
  projectRoleSound,
  resolveText,
  type SoundEntry,
  type SoundKind,
  type SoundRole,
  type SoundUsage,
  type SoundUsageVia,
  soundRolesOf,
} from '@pixelrpg/engine'

import { isOwnSound } from './sound-bank-edit.ts'
import { type UsageOwnerRow, type UsageOwnersInput, usageOwnerLookup } from './usage-owner.model.ts'

/** The Game page's Sounds section as facts; `widgets/game/sounds-page.ts` owns the words. */

/** One place a sound is played. */
export interface SoundUsageRow extends UsageOwnerRow {
  readonly key: string
  readonly via: SoundUsageVia
}

/** One sound somebody put into the game. */
export interface SoundRow {
  readonly id: string
  readonly name: string
  readonly kind: SoundKind
  readonly usages: readonly SoundUsageRow[]
}

export interface GameSoundsModel {
  readonly own: readonly SoundRow[]
  /** The sound id for each thing the whole game has one sound for; `''` = none. Only what this game can be heard doing. */
  readonly roles: Readonly<Partial<Record<SoundRole, string>>>
  /** Whether sounds are switched on in the rules. */
  readonly isOn: boolean
}

export interface GameSoundsInput extends UsageOwnersInput {
  readonly project: UsageOwnersInput['project'] & Pick<GameProjectData, 'sounds' | 'gameSystems'>
  readonly usages: ReadonlyMap<string, readonly SoundUsage[]>
  /** What a sheet of pictures is called: a ground of it can have a step of its own. */
  sheetName(id: string): string
  /** The language the pickers name sounds in. */
  readonly locale: string
}

export function buildGameSounds(input: GameSoundsInput): GameSoundsModel {
  const { project, locale, usages } = input
  const bank = project.sounds ?? []
  const ownerOf = usageOwnerLookup(input)
  const rowOf = (usage: SoundUsage, i: number): SoundUsageRow => ({
    key: `${usage.mapId ?? ''}/${usage.placementId ?? `${usage.owner.kind}:${usage.owner.id}`}/${usage.via}/${i}`,
    via: usage.via,
    ...(usage.owner.kind === 'game' ? gameOwner(usage, input) : ownerOf(usage)),
  })
  const own = bank.filter(isOwnSound).map((sound: SoundEntry) => ({
    id: sound.id,
    name: resolveText(sound.name, locale, sound.id),
    kind: sound.kind,
    usages: (usages.get(sound.id) ?? []).map(rowOf),
  }))
  const roles = Object.fromEntries(
    soundRolesOf(project).map((role) => {
      const id = projectRoleSound(project, role)
      // A game whose bank has no such sound is silent there.
      return [role, bank.some((sound) => sound.id === id) ? id : '']
    }),
  ) as GameSoundsModel['roles']
  return { own, roles, isOn: project.gameSystems?.audio?.enabled !== false }
}

/** The whole game plays it, or the ground of a sheet. The first is chosen on this very page, so no tap leads there. */
function gameOwner({ via, owner }: SoundUsage, { project, sheetName }: GameSoundsInput): UsageOwnerRow {
  const isGround = via === 'ground'
  return {
    ownerKind: 'game',
    ownerName: isGround ? sheetName(owner.id) : (project.name ?? ''),
    mapName: null,
    link: isGround ? { action: 'win.open-tileset', target: owner.id } : null,
  }
}
