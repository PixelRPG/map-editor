/**
 * Every form of the app that stores a record again, with one that holds
 * everything and a field that only a newer app knows. Changing one thing keeps the rest.
 */

import { describe, expect, it } from '@gjsify/unit'
import {
  type CreditEntry,
  type EntityDefinition,
  entityToCharacter,
  type FlagData,
  type ItemDefinition,
  mergeCharacterIntoEntity,
  type RoutineDefinition,
  type SoundEntry,
  type TaskData,
} from '@pixelrpg/engine'

import { withCastMembership } from './cast-membership.ts'
import { creditFromDraft, draftOfCredit } from './credits-edit.ts'
import { renameFlag } from './flags-edit.ts'
import { draftOfItem, type ItemStore, saveItemForm } from './items-edit.ts'
import { copyEntity } from './entity-copy.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore } from './project-store.ts'
import type { ProjectStoreIo } from './project-store-persistence.ts'
import { saveRoutine } from './routines-edit.ts'
import { renameSound } from './sound-bank-edit.ts'
import { saveTask } from './tasks-edit.ts'

const newer = { fromNewer: { a: 1 } }
const spoken = { default: 'en', others: ['de'] }
const languages = { ...spoken, plain: 'en' }

const thing: EntityDefinition = {
  id: 'carlo',
  name: 'Cook Carlo',
  names: { de: 'Koch Carlo' },
  components: [
    { type: 'visual', spriteSetId: 'people', animationId: 'idle-down', ...newer },
    { type: 'movement', tilesPerSec: 3, ...newer },
  ],
  states: [{ id: 'open', components: [] }],
  editorData: { template: 'character', category: 'npc' },
  ...newer,
}
const item: ItemDefinition = {
  id: 'sword',
  name: { en: 'Sword', de: 'Schwert' },
  kind: 'gear',
  note: 'mine',
  stack: 3,
  icon: { spriteSetId: 'roguelike', spriteId: 2, ...newer },
  price: 5,
  use: { consumed: true, actions: [{ id: 's', type: 'stop' }], ...newer },
  slot: 'hand',
  swing: 'quick',
  modifiers: { attack: 2, ...newer },
  ...newer,
} as ItemDefinition
const routine: RoutineDefinition = { id: 'greet', name: 'Greet', note: 'hi', actions: [], ...newer }
const task: TaskData = {
  id: 'lamp',
  title: { en: 'Light the lamp', de: 'Mach Licht' },
  note: 'dark',
  showWhen: { type: 'has-item', itemId: 'sword' },
  doneWhen: { type: 'has-item', itemId: 'sword' },
  ...newer,
} as TaskData
const flag: FlagData = { id: 'lit', name: 'Lit', kind: 'yes-no', initial: false, scope: 'game', ...newer }
const credit: CreditEntry = { id: 'maya', name: 'Maya', role: 'art', license: 'CC0', url: 'https://a.b', ...newer }
const sound: SoundEntry = { id: 'dog', name: 'Dog', path: 'sounds/dog.ogg', kind: 'sfx', ...newer }

function open(): ProjectStore {
  const store = new ProjectStore({
    pathInFolder: (folder: string, path: string) => folder + path,
    writeText: () => true,
    exists: () => false,
    readInFolder: () => null,
  } as unknown as ProjectStoreIo)
  const lists = { entityLibrary: [thing], items: [item], routines: [routine], tasks: [task], flags: [flag] }
  const data = {
    version: '1',
    id: 'g',
    name: 'G',
    languages: spoken,
    maps: [],
    spriteSets: [],
    ...lists,
    sounds: [sound],
  }
  store.setProject({
    resource: { path: '/g/game-project.json', data: structuredClone(data), spriteSets: new Map(), maps: new Map() },
  } as unknown as LoadedProject)
  return store
}

export default async () => {
  await describe('A form keeps what it does not know', async () => {
    await it('of an item, whichever row was changed', async () => {
      const store = open()
      const opened = draftOfItem(item, languages)
      saveItemForm(store as ItemStore, { id: item.id, opened, draft: { ...opened, price: 9 } }, languages)
      expect(store.items()[0]).toStrictEqual({ ...item, price: 9 })
      const now = draftOfItem(store.items()[0], languages)
      saveItemForm(store as ItemStore, { id: item.id, opened: now, draft: { ...now, attack: 4 } }, languages)
      expect(store.items()[0].modifiers).toStrictEqual({ attack: 4, ...newer } as ItemDefinition['modifiers'])
    })

    await it('of a routine, and an emptied note is gone', async () => {
      const store = open()
      // What the page of a routine holds: its row, which knows these four.
      saveRoutine(store, { id: routine.id, name: 'Wave', note: 'hi', actions: [] })
      expect(store.routines()[0]).toStrictEqual({ ...routine, name: 'Wave' })
      saveRoutine(store, { id: routine.id, name: 'Wave', actions: [] })
      expect('note' in store.routines()[0]).toBe(false)
    })

    await it('of a task and a flag', async () => {
      const store = open()
      saveTask(store, { ...store.tasks()[0], note: 'darker' }, (title) => `${title}: done`)
      expect(store.tasks()[0]).toStrictEqual({ ...task, note: 'darker' })
      renameFlag(store, 'lit', 'Bright')
      expect(store.flags()[0]).toStrictEqual({ ...flag, name: 'Bright' })
    })

    await it('of a credit and a sound', async () => {
      const saved = creditFromDraft({ ...draftOfCredit(credit), license: '' }, credit)
      const { license: _license, ...left } = credit
      expect(saved).toStrictEqual(left)
      const store = open()
      renameSound(store, 'dog', 'Big dog', 'en')
      expect(store.sounds()[0]).toStrictEqual({ ...sound, name: 'Big dog' })
    })

    await it('of a figure and a copy of it', async () => {
      const character = entityToCharacter(thing)
      expect(character && mergeCharacterIntoEntity(thing, character)).toStrictEqual(thing)
      const back = withCastMembership(withCastMembership(thing, false), true)
      expect({ ...back, editorData: undefined }).toStrictEqual({ ...thing, editorData: undefined })
      const store = open()
      const copy = copyEntity(store, 'carlo', 'Cook Carlo 2')
      const { id: _id, name: _name, names: _names, ...rest } = thing
      const { id: _i, name: _n, names: _ns, ...copied } = store.findEntity(copy?.id ?? '') as EntityDefinition
      expect(copied).toStrictEqual(rest)
    })
  })
}
