import { describe, expect, it } from '@gjsify/unit'

import { BUILT_IN_COMMANDS } from '../commands/registry.ts'
import { ACTION_TYPES } from '../types/data/ActionData.ts'
import type { ConditionLeaf } from '../types/data/Condition.ts'
import * as projectOperations from './project-operations.ts'
import type { RecordOp } from './project-record.ts'
import { PROJECT_SNAPSHOT_VERSION } from './project-snapshot.ts'
import type { ValueOp } from './project-values.ts'
import * as sessionProtocol from './session-protocol.ts'

/** What an app with this version understands: kinds of messages, and actions in the lists of the game. */
const WORDS = {
  version: 24,
  project:
    'credits.set entity.remove entity.upsert file.part file.wanted flag.remove flag.upsert item.remove item.upsert languages.set map.create.chunk map.editor-data map.mood.set map.music.set map.remove map.rename map.spritesets.set meta.update more-heroes.set player.set routine.remove routine.upsert sounds.set spriteset.add.chunk spriteset.moves spriteset.pixels spriteset.remove spriteset.update startup.set systems.set task.order task.remove task.upsert title.set ui.set ui.skin-picture.chunk',
  session:
    'end map-check map-copy map-differs map-wanted project-check snapshot-chunk snapshot-request snapshot-response',
  commands:
    'layer.add layer.duplicate layer.remove layer.rename layer.reorder layer.set-locked layer.set-plane layer.set-visibility map.floor map.resize object.place object.remove tile.cells tile.erase tile.fill tile.paint zone.edit zone.paint',
  actions:
    'ask call-routine camera-look-at change-counter change-gold change-mood change-music end-game equip friend-join friend-leave give-item go-away heal if leave-trace move-route open-bag play-sfx repeat save-game set-flag show-sign show-text stop take-item teleport unequip wait',
}

/** What a condition can ask. There is no list of it, so the type check fails for a new one: raise the versions, too. */
export const ASKED = {
  answered: true,
  'comes-along': true,
  counter: true,
  'flag-is': true,
  'has-gold': true,
  'has-item': true,
  players: true,
  'talked-to': true,
  'task-done': true,
} satisfies Record<Extract<ConditionLeaf, { type: string }>['type'], true>

/**
 * The project ops that are neither an edit of the record (`project-record.ts`) nor of one value
 * (`project-values.ts`), and who reads each. The type check fails for a kind of `ProjectOp` that
 * is in none of the three: an app would take it in and do nothing.
 */
export const OTHER_KINDS = {
  [projectOperations.FILE_PART_KIND]: 'SharedFiles',
  [projectOperations.FILE_WANTED_KIND]: 'SharedFiles',
  [projectOperations.MAP_CREATE_CHUNK_KIND]: 'MapCreateReassembler',
  [projectOperations.MAP_EDITOR_DATA_KIND]: 'GameMaps',
  [projectOperations.MAP_REMOVE_KIND]: 'GameMaps',
  [projectOperations.SKIN_PICTURE_CHUNK_KIND]: 'OpChunkReassembler',
  [projectOperations.SPRITESET_ADD_CHUNK_KIND]: 'SpriteSetAddReassembler',
  [projectOperations.SPRITESET_PIXELS_KIND]: 'PictureEdits',
  [projectOperations.SPRITESET_REMOVE_KIND]: 'ProjectStore',
} satisfies Record<Exclude<projectOperations.ProjectOp['kind'], (RecordOp | ValueOp)['kind']>, string>

const kindsOf = (module: object, prefix: string): string[] =>
  Object.entries(module)
    .filter(([name]) => name.endsWith('_KIND'))
    .map(([, kind]) => String(kind).replace(prefix, ''))
    .sort()

/** An app passes over a kind it does not know, and tells nobody. */
const ADVICE = 'raise PROJECT_SNAPSHOT_VERSION and LINE_VERSION, then write the new words and the version here'

export default async () => {
  await describe('what two apps can say to each other', async () => {
    await it(`is the same for everybody with one version: if this fails, ${ADVICE}`, async () => {
      expect({
        version: PROJECT_SNAPSHOT_VERSION,
        project: kindsOf(projectOperations, '__project/').join(' '),
        session: kindsOf(sessionProtocol, '__session/').join(' '),
        commands: Object.keys(BUILT_IN_COMMANDS).sort().join(' '),
        actions: [...ACTION_TYPES].sort().join(' '),
      }).toStrictEqual(WORDS)
    })
  })
}
