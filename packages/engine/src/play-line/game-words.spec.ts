/** What the leader of a run says of the game, and what a friend says they lack: read as from a stranger. */

import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition, GameProjectData, SpriteSetData } from '../types/data/index.ts'
import {
  CREDITS_SET_KIND,
  ENTITY_REMOVE_KIND,
  ENTITY_UPSERT_KIND,
  FLAG_UPSERT_KIND,
  GAME_SYSTEMS_SET_KIND,
  ITEM_UPSERT_KIND,
  LANGUAGES_SET_KIND,
  ROUTINE_UPSERT_KIND,
  TASK_ORDER_KIND,
  TASK_REMOVE_KIND,
  TASK_UPSERT_KIND,
} from '../sync/project-operations.ts'
import { MAX_PICTURE_SIDE } from '../services/received-file.ts'
import { type GameMarks, gameMarksIn, lacksIn, lacksOf } from './game-marks.ts'
import { projectWordIn, sheetWordIn } from './game-words.ts'
import { gameMark } from './marks.ts'

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const ANN = { id: 'ann', name: 'Ann', components: [{ type: 'collision' }] } as unknown as EntityDefinition
const upsert = (entity: unknown) => ({ kind: ENTITY_UPSERT_KIND, payload: { entity } })
const PROJECT = {
  version: '1',
  id: 'p',
  name: 'P',
  startup: { initialMapId: 'a' },
  maps: [{ id: 'a', name: 'A', path: 'maps/a.json', type: 'map' }],
  spriteSets: [],
  entityLibrary: [ANN],
} as unknown as GameProjectData
const SHEET = {
  version: '1.0.0',
  id: 'coat',
  name: 'Coat',
  image: { id: 'coat', path: 'coat.png', type: 'image' },
  spriteWidth: 16,
  spriteHeight: 16,
  columns: 2,
  rows: 1,
  sprites: [{ id: 0 }, { id: 1 }],
} as unknown as SpriteSetData
const NEEDS: GameMarks = { game: 'g', maps: { m: 'x', n: 'y' }, sheets: { coat: 'z' } }
const PEAR = { id: 'pear', name: 'Pear', kind: 'key' }
const TASK = { id: 't', title: 'Find Ann', doneWhen: { type: 'flag-is', flag: 'f' } }
const LANGUAGES = { default: 'en', others: ['de'] }
const over = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

export default async () => {
  await describe('a word about the game of a run', async () => {
    await it('says the same after the line as before it', async () => {
      const edits = [
        upsert(ANN),
        { kind: ENTITY_REMOVE_KIND, payload: { entityId: 'bo' } },
        { kind: ITEM_UPSERT_KIND, payload: { item: PEAR } },
        {
          kind: FLAG_UPSERT_KIND,
          payload: { flag: { id: 'f', name: 'f', kind: 'yes-no', initial: true, scope: 'game' } },
        },
        { kind: ROUTINE_UPSERT_KIND, payload: { routine: { id: 'r', name: 'r', actions: [] } } },
        { kind: ITEM_UPSERT_KIND, payload: { item: { ...PEAR, isGone: true } } },
        { kind: TASK_UPSERT_KIND, payload: { task: TASK } },
        { kind: TASK_REMOVE_KIND, payload: { taskId: 't' } },
        { kind: TASK_ORDER_KIND, payload: { taskIds: ['u', 't'] } },
        { kind: LANGUAGES_SET_KIND, payload: { languages: LANGUAGES, plainTextLanguage: 'en' } },
        // One of a newer app is in the file of a game as well.
        {
          kind: GAME_SYSTEMS_SET_KIND,
          payload: { gameSystems: { tasks: { enabled: true, config: {} }, x: { enabled: false } } },
        },
      ]
      expect(projectWordIn(over({ edits }))).toStrictEqual({ edits })
      const whole = projectWordIn(over({ whole: PROJECT }))
      expect(whole && 'whole' in whole && whole.whole.entityLibrary).toStrictEqual([ANN])
    })

    await it('brings somebody with a component of a newer app, so that both have the same game', async () => {
      const newer = { ...ANN, components: [...ANN.components, { type: 'made-up', n: 1 }] }
      expect(projectWordIn(over({ edits: [upsert(newer)] }))).toStrictEqual({ edits: [upsert(newer)] })
      const word = projectWordIn(over({ whole: { ...PROJECT, entityLibrary: [newer] } }))
      expect(word && 'whole' in word && gameMark(word.whole)).toBe(gameMark({ ...PROJECT, entityLibrary: [newer] }))
    })

    await it('brings a whole game with an item that is gone from it, which no file of a game may have', async () => {
      const items = [PEAR, { ...PEAR, id: 'plum', isGone: true }]
      const word = projectWordIn(over({ whole: { ...PROJECT, items } }))
      expect(word && 'whole' in word && word.whole.items).toStrictEqual(items as GameProjectData['items'])
      const broken = projectWordIn({
        whole: { ...PROJECT, items: [null, { ...PEAR, id: 'plum', name: 5, isGone: true }, PEAR] },
      })
      expect(broken && 'whole' in broken && broken.whole.items).toStrictEqual([PEAR] as GameProjectData['items'])
    })

    await it('takes no edit that cannot be used, and nothing beside one', async () => {
      const broken = [
        upsert({ ...ANN, id: 7 }),
        upsert({ ...ANN, components: 'x' }),
        upsert({ ...ANN, components: [{ type: 'made-up' }, { type: 'shop', stock: 'x' }] }),
        upsert(null),
        { kind: ENTITY_REMOVE_KIND, payload: { entityId: '' } },
        { kind: ITEM_UPSERT_KIND, payload: { item: { name: 'no id' } } },
        { kind: FLAG_UPSERT_KIND, payload: { flag: { id: 'f' } } },
        { kind: ROUTINE_UPSERT_KIND, payload: {} },
        { kind: ITEM_UPSERT_KIND, payload: { item: { ...PEAR, isGone: 'yes' } } },
        { kind: TASK_UPSERT_KIND, payload: { task: { ...TASK, doneWhen: { type: 'made-up' } } } },
        { kind: TASK_UPSERT_KIND, payload: { task: { ...TASK, title: 5 } } },
        { kind: TASK_REMOVE_KIND, payload: { taskId: 4 } },
        { kind: TASK_ORDER_KIND, payload: { taskIds: 'ab' } },
        { kind: TASK_ORDER_KIND, payload: { taskIds: ['a', null] } },
        { kind: LANGUAGES_SET_KIND, payload: { languages: LANGUAGES } },
        { kind: LANGUAGES_SET_KIND, payload: { languages: { default: 'de' }, plainTextLanguage: 'en' } },
        { kind: LANGUAGES_SET_KIND, payload: { languages: LANGUAGES, plainTextLanguage: '../x' } },
        { kind: GAME_SYSTEMS_SET_KIND, payload: {} },
        { kind: GAME_SYSTEMS_SET_KIND, payload: { gameSystems: [] } },
        { kind: GAME_SYSTEMS_SET_KIND, payload: { gameSystems: { tasks: true } } },
        { kind: GAME_SYSTEMS_SET_KIND, payload: { gameSystems: { tasks: { enabled: 1 } } } },
        { kind: GAME_SYSTEMS_SET_KIND, payload: { gameSystems: { tasks: { enabled: true, config: 'x' } } } },
        // A thing of the game, and nothing a run takes.
        { kind: CREDITS_SET_KIND, payload: { credits: [] } },
        { kind: '__proto__', payload: {} },
        null,
      ]
      const kept = broken.filter((edit) => {
        const word = projectWordIn({ edits: [edit, upsert(ANN)] })
        return word && 'edits' in word && word.edits.length > 1
      })
      expect(kept).toStrictEqual([])
      const more = { ...upsert(ANN), payload: { entity: ANN, before: { ...ANN, name: 'Bo' } }, peerId: 'x' }
      expect(projectWordIn({ edits: [more] })).toStrictEqual({ edits: [upsert(ANN)] })
      for (const word of [null, 3, [], {}, { edits: 5 }, { whole: 'x' }, { whole: {} }])
        expect(projectWordIn(word)).toBe(null)
    })

    await it('takes no project whose files lie outside of it', async () => {
      const maps = [{ ...PROJECT.maps[0], path: '../../a.json' }]
      expect(projectWordIn({ whole: { ...PROJECT, maps } })).toBe(null)
    })

    await it('takes a sheet with the picture that came with it, and never asks where it lies', async () => {
      const paths = ['coat.png', 'https://example.org/who-plays.png', '/etc/passwd'].map((path) => {
        const data = { ...SHEET, image: { ...SHEET.image, path } }
        return sheetWordIn(over({ id: 'coat', data, picture: PNG }))
      })
      expect(new Set(paths.map((word) => word?.data?.image?.path))).toStrictEqual(new Set(['missing.png']))
      expect(paths.map((word) => word?.picture)).toStrictEqual([PNG, PNG, PNG])
    })

    await it('takes a picture alone for a sheet that was only drawn on, and nothing at all when it is none', async () => {
      expect(sheetWordIn(over({ id: 'coat', picture: PNG }))).toStrictEqual({ id: 'coat', picture: PNG })
      const broken = ['https://example.org/a.png', 'AAAA', '', 7, null].map((picture) => ({ id: 'coat', picture }))
      expect([...broken, { id: '../coat', picture: PNG }].filter((word) => sheetWordIn(word))).toStrictEqual([])
    })

    await it('takes the sheet without a picture that is none', async () => {
      const pictures = ['https://example.org/a.png', 'AAAA', '', 7, null].map((picture) =>
        sheetWordIn({ id: 'coat', data: SHEET, picture }),
      )
      expect(pictures.map((word) => word && 'picture' in word)).toStrictEqual(Array(5).fill(false))
    })

    await it('takes no sheet that would be cut into more pictures than any has', async () => {
      const huge = [
        { columns: 1e9 },
        { columns: MAX_PICTURE_SIDE, rows: MAX_PICTURE_SIDE },
        { columns: 1.5 },
        { rows: -1 },
        { spriteWidth: 1e-9 },
        { spriteHeight: 'x' },
        { spacing: -16 },
        { margin: null, columns: '2' },
        { sprites: 7 },
      ]
      expect(huge.filter((change) => sheetWordIn({ id: 'coat', data: { ...SHEET, ...change } }))).toStrictEqual([])
      for (const id of ['../coat', 'a/b', '', 7]) expect(sheetWordIn({ id, data: SHEET })).toBe(null)
      for (const word of [null, {}, { id: 'coat' }, { id: 'coat', data: 'x' }]) expect(sheetWordIn(word)).toBe(null)
    })
  })

  await describe('the marks of a game', async () => {
    await it('say what somebody lacks, and nothing when it is all the same', async () => {
      expect(lacksOf(NEEDS, NEEDS)).toBe(null)
      const own = { game: 'g', maps: { m: 'x', n: 'old' }, sheets: {} }
      expect(lacksOf(NEEDS, own)).toStrictEqual({ game: false, maps: ['n'], sheets: ['coat'] })
      expect(gameMarksIn(over(NEEDS))).toStrictEqual(NEEDS)
    })

    await it('ask for nothing that was not needed, and for each once', async () => {
      const lacks = { game: 'yes', maps: ['m', 'm', 'secret'], sheets: ['coat', 'coat', 'toString'] }
      expect(lacksIn(lacks, NEEDS)).toStrictEqual({ game: false, maps: ['m'], sheets: ['coat'] })
      expect(
        [null, { maps: ['__proto__'], sheets: [] }, {}, { maps: 'm', sheets: [] }, { maps: [] }].map((one) =>
          lacksIn(one, NEEDS),
        ),
      ).toStrictEqual(Array(5).fill(null))
    })

    await it('are none with a part that cannot be read', async () => {
      const broken = [null, {}, { ...NEEDS, game: 7 }, { ...NEEDS, maps: 'x' }, { game: 'g', maps: {} }]
      expect(broken.map(gameMarksIn)).toStrictEqual(Array(5).fill(null))
    })
  })
}
