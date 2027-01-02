import { describe, expect, it } from '@gjsify/unit'
import { findSoundUsages, type GameProjectData, type MapData } from '@pixelrpg/engine'

import { buildGameSounds } from './game-sounds.model.ts'

const project = {
  name: 'Dogs',
  sounds: [
    { id: 'hurt', name: 'Hurt', path: 'builtin:hurt', kind: 'sfx' },
    { id: 'bark', name: { en: 'Bark', de: 'Bellen' }, path: 'sounds/bark.mp3', kind: 'sfx' },
    { id: 'song', name: 'Song', path: 'sounds/song.ogg', kind: 'music' },
  ],
  entityLibrary: [
    { id: 'dog', name: 'Dog', components: [{ type: 'actions', actions: [{ type: 'play-sfx', sound: 'bark' }] }] },
  ],
  gameSystems: { audio: { enabled: true, config: { door: 'bark' } } },
} as unknown as GameProjectData
const maps = [{ id: 'yard', name: 'Yard', objectPlacements: [], music: { soundId: 'song' } }] as unknown as MapData[]
const sheets = [{ id: 'floor', sprites: [{ id: 0, tileProperties: { footstepSound: 'bark' } }] }] as never

export default async () => {
  await describe('Game › Sounds', async () => {
    const model = buildGameSounds({
      project,
      maps,
      characterIds: [],
      usages: findSoundUsages(project, maps, sheets),
      sheetName: (id) => `Sheet ${id}`,
      locale: 'de',
    })

    await it('lists the sounds of one’s own, each with the way to where it is played', async () => {
      expect(model.own.map(({ name, kind }) => [name, kind])).toStrictEqual([
        ['Bellen', 'sfx'],
        ['Song', 'music'],
      ])
      const [bark, song] = model.own.map(({ usages }) =>
        usages.map((u) => [u.via, u.ownerName, u.link?.action ?? null]),
      )
      expect(bark).toStrictEqual([
        ['play-sfx', 'Dog', 'win.open-object'],
        ['ground', 'Sheet floor', 'win.open-tileset'],
        ['door', 'Dogs', null],
      ])
      expect(song).toStrictEqual([['music', 'Yard', 'win.open-scene-by-id']])
    })

    await it('says what the whole game sounds like; what the bank lacks is silent', async () => {
      expect(model.roles).toStrictEqual({ hit: 'hurt', step: '', door: 'bark', words: '' })
      expect(model.isOn).toBe(true)
    })

    await it('offers the sounds of carrying where the game has it', async () => {
      const gameSystems = { ...project.gameSystems, carrying: { enabled: true } }
      const { roles } = buildGameSounds({
        project: { ...project, gameSystems },
        maps,
        characterIds: [],
        usages: new Map(),
        sheetName: (id) => id,
        locale: 'de',
      })
      expect(roles).toStrictEqual({
        hit: 'hurt',
        step: '',
        door: 'bark',
        words: '',
        lift: '',
        throw: '',
        break: '',
        splash: '',
        stars: 'hurt',
      })
    })
  })
}
