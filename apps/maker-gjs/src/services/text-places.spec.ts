import { describe, expect, it } from '@gjsify/unit'
import { type GameProjectData, type MapData, MapResource } from '@pixelrpg/engine'

import type { LoadedProject } from './project-loader.ts'
import type { ProjectStoreIo } from './project-store-persistence.ts'
import { ProjectStore } from './project-store.ts'

const says = (speaker: string, id = 's') => ({ id, type: 'show-text', text: 'Hm.', speaker })
const talks = (speaker: string) => [{ type: 'dialogue', lines: ['Hm.'], speaker }]
const does = (...actions: unknown[]) => [{ type: 'actions', actions }]
const person = (id: string, name: string) => ({ id, name, components: talks(name) })
const placed = (id: string, defId: string, overrides?: unknown) => ({
  id,
  layerId: 'l',
  tileX: 1,
  tileY: 1,
  defId,
  overrides,
})

/** A house where Holm lives; what `things` says stands in it. */
async function house(things: unknown[], change: (data: GameProjectData) => void = () => {}) {
  const data = {
    version: '1',
    id: 'p',
    name: 'P',
    startup: { initialMapId: 'hall' },
    maps: [{ id: 'hall', path: './maps/hall.json', type: 'map' }],
    spriteSets: [],
    entityLibrary: [person('holm', 'Mr Holm'), { id: 'scene', name: 'Scene', components: does(says('Mr Holm')) }],
    routines: [{ id: 'r', name: 'Greet', actions: [says('Mr Holm')] }],
  } as unknown as GameProjectData
  change(data)
  const mapData = {
    id: 'hall',
    name: 'Hall',
    version: '1.0.0',
    columns: 4,
    rows: 4,
    tileWidth: 16,
    tileHeight: 16,
    spriteSets: [],
    layers: [{ id: 'l', name: 'L', visible: true }],
    objectPlacements: things,
  } as unknown as MapData
  const map = new MapResource('maps/hall.json', { mapData, headless: true })
  await map.load()
  const io = {
    writeText: () => true,
    pathInFolder: (folder: string, path: string) => folder + path,
    exists: () => false,
  } as unknown as ProjectStoreIo
  const store = new ProjectStore(io)
  const resource = { path: '/tmp/names/game-project.json', data, spriteSets: new Map(), maps: new Map([['hall', map]]) }
  store.setProject({ projectPath: resource.path, resource } as unknown as LoadedProject)
  const rename = (id: string, name: string) => {
    const thing = store.findEntity(id)
    if (thing) store.upsertEntity({ ...thing, name }, 'objects')
  }
  /** Every speaker: a plain name, or the JSON of its languages. */
  const speakers = (holder: unknown) =>
    (JSON.stringify(holder).match(/(?<="speaker":)("[^"]*"|\{[^}]*\})/g) ?? []).map((name) =>
      name.replace(/^"|"$/g, ''),
    )
  const onMap = () => speakers(map.mapData.objectPlacements)
  const inLibrary = () => speakers([data.entityLibrary, data.routines])
  const translate = (id: string, de: string) => {
    const thing = store.findEntity(id)
    if (thing) store.upsertEntity({ ...thing, names: { de } }, 'objects')
  }
  return { rename, translate, onMap, inLibrary }
}

export default async () => {
  await describe('A person with a new name', async () => {
    await it('speaks under it on the map, in scenes and in routines', async () => {
      const { rename, onMap, inLibrary } = await house([
        placed('a', 'holm', { components: talks('Mr Holm') }),
        placed('b', 'scene', { components: does(says('Mr Holm'), says('Voice', 't')) }),
      ])
      rename('holm', 'Mrs Pell')
      expect(onMap()).toStrictEqual(['Mrs Pell', 'Mrs Pell', 'Voice'])
      expect(inLibrary()).toStrictEqual(['Mrs Pell', 'Mrs Pell', 'Mrs Pell'])
    })

    await it('speaks under it in the language it was written in, too', async () => {
      const { rename, translate, onMap, inLibrary } = await house(
        [placed('a', 'scene', { components: does(says('Mr Holm'), says('Voice', 't')) })],
        (data) => void Object.assign(data, { languages: { default: 'en', others: ['de'] } }),
      )
      const words = (en: string) => JSON.stringify({ en, de: 'Herr Holm' })
      translate('holm', 'Herr Holm')
      expect(onMap()).toStrictEqual([words('Mr Holm'), 'Voice'])
      rename('holm', 'Mr Hill')
      expect(onMap()).toStrictEqual([words('Mr Hill'), 'Voice'])
      expect(inLibrary()).toStrictEqual([words('Mr Hill'), words('Mr Hill'), words('Mr Hill')])
    })

    await it('keeps a name that only one map gives them', async () => {
      const { rename, onMap } = await house([
        placed('a', 'holm', { name: 'Mr Holm', components: talks('Mr Holm') }),
        placed('b', 'holm', { name: 'The butler', components: talks('The butler') }),
      ])
      rename('holm', 'Mrs Pell')
      expect(onMap()).toStrictEqual(['Mr Holm', 'The butler'])
    })

    await it('takes no words from somebody of the same name', async () => {
      const { rename, onMap, inLibrary } = await house(
        [placed('a', 'holm', { components: talks('Mr Holm') }), placed('b', 'twin', { components: talks('Mr Holm') })],
        (data) => void data.entityLibrary?.push(person('twin', 'Mr Holm') as never),
      )
      rename('holm', 'Mrs Pell')
      expect(onMap()).toStrictEqual(['Mrs Pell', 'Mr Holm'])
      expect(inLibrary()).toStrictEqual(['Mrs Pell', 'Mr Holm', 'Mr Holm', 'Mr Holm'])
    })

    await it('leaves everybody alone when a thing without that name gets one', async () => {
      const { rename, inLibrary } = await house([])
      rename('scene', 'The hall')
      expect(inLibrary()).toStrictEqual(['Mr Holm', 'Mr Holm', 'Mr Holm'])
    })
  })
}
