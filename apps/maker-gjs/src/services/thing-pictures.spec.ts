/** The sheet that comes along with a new thing. Copies the shipped packs, so most of it needs GLib (GJS). */

import GLib from '@girs/glib-2.0'
import { describe, expect, it } from '@gjsify/unit'
import {
  type EntityDefinition,
  type GameProjectData,
  type MapData,
  type ProjectOp,
  REQUIRED_ROLES,
  type SpriteSetAddPayload,
} from '@pixelrpg/engine'

import { FIGURES } from './figures.ts'
import { createThing } from './new-thing.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore, type ProjectStoreIo, type ProjectSyncSession } from './project-store.ts'
import { parseStarterPacks } from './starter-packs.ts'
import {
  bringPack,
  givePictures,
  packToBring,
  unseenEnemies,
  unseenPeople,
  withoutBlankPictures,
} from './thing-pictures.ts'

const GAMES = '../../games'
const hasGLib = typeof (GLib as { file_get_contents?: unknown }).file_get_contents === 'function'

const catalogue = () =>
  parseStarterPacks(JSON.parse(new TextDecoder().decode(GLib.file_get_contents(`${GAMES}/starter-packs.json`)[1]))).map(
    (pack) => ({ pack, descriptorPath: `${GAMES}/${pack.spriteSet}` }),
  )

const pack = (id: string, pictures: Record<string, number[]>) => ({
  pack: parseStarterPacks({
    packs: [{ id, name: id, spriteSet: 'a/b.json', license: 'CC0', credit: { id, role: 'art', name: id }, pictures }],
  })[0],
  descriptorPath: '/none.json',
})

const visualOf = (entity?: EntityDefinition) => entity?.components.find((c) => c.type === 'visual')

/** One person's editor, of a project without any sheet. */
function editor({ copies = true, maps = [] as MapData[] } = {}) {
  const data = {
    version: '1',
    id: 'p',
    name: 'P',
    startup: { initialMapId: 'm' },
    maps: [{ id: 'm', path: './maps/m.json', type: 'map' }],
    spriteSets: [],
    credits: [],
    gameSystems: { 'combat-action': { enabled: true } },
    entityLibrary: [],
  } as unknown as GameProjectData
  const files = new Set<string>()
  const io = {
    pathInFolder: (folder: string, path: string) => folder + path,
    writeText: (path: string) => !!files.add(path),
    copy: (_from: string, to: string) => copies && !!files.add(to),
    readBinary: () => new Uint8Array([1, 2, 3]),
    writeBinary: (path: string) => !!files.add(path),
    exists: () => false,
    readInFolder: () => null,
    delete: (path: string) => files.delete(path),
    remove: (path: string) => files.delete(path),
  }
  const store = new ProjectStore(io as unknown as ProjectStoreIo)
  const notices: string[] = []
  store.on('notice', ({ kind }) => notices.push(kind))
  store.setProject({
    resource: {
      path: '/tmp/thing-pictures-spec/game-project.json',
      data,
      spriteSets: new Map(),
      maps: new Map(maps.map((mapData) => [mapData.id, { mapData }])),
    },
  } as unknown as LoadedProject)
  const sent: (string | SpriteSetAddPayload)[] = []
  store.setCollabSession({
    sendProjectOp: (build: (stamp: { peerId: string; seq: number }) => ProjectOp) =>
      sent.push(build({ peerId: 'me', seq: sent.length }).kind),
    sendSpriteSetAdd: (payload: SpriteSetAddPayload) => sent.push(payload),
  } as unknown as ProjectSyncSession)
  return { store, data, sent, notices }
}

const make = (store: ProjectStore, packs: ReturnType<typeof catalogue>, template: string, figure?: string) =>
  createThing(
    store,
    packs.map((entry) => entry.pack),
    template,
    (msgid) => msgid,
    { figure },
  )!

const makeEnemy = (store: ProjectStore, packs: ReturnType<typeof catalogue>, figure?: string) =>
  make(store, packs, 'enemy', figure)

export default async () => {
  await describe('the picture of a new thing', async () => {
    await it('is looked for in a pack only when the project has none', async () => {
      const entries = [pack('plum', { enemy: [3] }), pack('tiles', { chest: [1, 2] })]
      const bare = { spriteSets: [] }
      expect(packToBring(entries, bare, 'enemy')?.pack.id).toBe('plum')
      expect(packToBring(entries, bare, 'chest')?.pack.id).toBe('tiles')
      expect(packToBring(entries, bare, 'npc')).toBe(null)
      const having = { spriteSets: [{ id: 'plum' }] } as unknown as GameProjectData
      expect(packToBring(entries, having, 'enemy')).toBe(null)
    })

    await it('is brought when it was chosen, even beside another that fits', async () => {
      const entries = [pack('plum', { enemy: [3] }), pack('corn', { enemy: [3] }), pack('tiles', { chest: [1] })]
      const having = (...ids: string[]) => ({ spriteSets: ids.map((id) => ({ id })) }) as unknown as GameProjectData
      expect(packToBring(entries, having('plum'), 'enemy', 'corn')?.pack.id).toBe('corn')
      expect(packToBring(entries, having('plum', 'corn'), 'enemy', 'corn')).toBe(null)
      expect(packToBring(entries, having('plum'), 'enemy', 'tiles')).toBe(null)
    })

    await it('comes along when the sheet of the game has an empty cell there', async () => {
      const entries = [pack('tiles', { key: [7], chest: [1, 2], sign: [5] }), pack('gold-key', { key: [0] })]
      const having = { spriteSets: [{ id: 'tiles' }] } as unknown as GameProjectData
      expect(packToBring(entries, having, 'key')).toBe(null)
      const drawn = withoutBlankPictures(entries, (id, sprite) => id === 'tiles' && [7, 2].includes(sprite))
      expect(drawn.map((entry) => Object.keys(entry.pack.pictures))).toStrictEqual([['sign'], ['key']])
      expect(packToBring(drawn, having, 'key')?.pack.id).toBe('gold-key')
    })

    await it('counts only the enemies nobody can see', async () => {
      const look = (spriteSetId: string) => ({ type: 'visual', spriteSetId, spriteId: 0 })
      const entityLibrary = [
        { id: 'bare', name: '', components: [look(''), { type: 'hostile' }] },
        { id: 'seen', name: '', components: [look('plum'), { type: 'hostile' }] },
        { id: 'chest', name: '', components: [look('')] },
      ]
      expect(unseenEnemies({ entityLibrary }).map(({ id }) => id)).toStrictEqual(['bare'])
      expect(unseenEnemies(null)).toStrictEqual([])
    })

    await it('counts the people nobody can see, and no marker or enemy', async () => {
      const look = (spriteSetId: string) => ({ type: 'visual', spriteSetId, spriteId: 0 })
      const route = { type: 'npc-route', behavior: 'still' }
      const thing = (id: string, template: string, ...components: EntityDefinition['components']) => ({
        id,
        name: '',
        components,
        editorData: { template },
      })
      const entityLibrary = [
        thing('bare', 'npc', look(''), route),
        thing('old', 'npc', look('')),
        thing('walker', 'custom', look(''), route),
        thing('seen', 'npc', look('people-child'), route),
        thing('enemy', 'enemy', look(''), route, { type: 'hostile' }),
        thing('spot', 'event', { type: 'trigger', on: 'walk-onto' }),
        thing('way', 'teleport', { type: 'teleport' }),
        thing('chest', 'chest', look('')),
      ]
      expect(unseenPeople({ entityLibrary }).map(({ id }) => id)).toStrictEqual(['bare', 'old', 'walker'])
      expect(unseenPeople(null)).toStrictEqual([])
    })

    if (!hasGLib) return

    await it('gives each person the figure that fits what they do, and takes it back', async () => {
      const { store, data } = editor()
      const made = ['still', 'route', 'wander', 'follow'].map(
        (behaviour) => createThing(store, [], 'npc', (msgid) => msgid, { behaviour })!.id,
      )
      const before = JSON.stringify(data)
      const offer = await givePictures(store, catalogue(), 'npc')
      expect(made.map((id) => visualOf(store.entities().find((e) => e.id === id))?.spriteSetId)).toStrictEqual([
        'people-merchant',
        'people-granny',
        'people-child',
        'people-child',
      ])
      expect(unseenPeople(data)).toStrictEqual([])
      offer?.undo()
      expect(JSON.stringify(data)).toBe(before)
    })

    await it('gives nobody the look of the hero', async () => {
      const { store, data } = editor()
      const visual = { type: 'visual', spriteSetId: 'people-child', spriteId: 3 }
      data.entityLibrary = [
        { id: 'hero', name: 'Hero', components: [visual], editorData: { template: 'character' } },
      ] as unknown as GameProjectData['entityLibrary']
      data.playerActorId = 'hero'
      const { id } = createThing(store, [], 'npc', (msgid) => msgid, { behaviour: 'wander' })!
      await givePictures(store, catalogue(), 'npc')
      expect(visualOf(store.entities().find((e) => e.id === id))?.spriteSetId).toBe('people-flute-boy')
    })

    await it('comes along for every template a pack has one for', async () => {
      const packs = catalogue()
      for (const template of [
        'npc',
        'enemy',
        'chest',
        'sign',
        'door',
        'lock',
        'item',
        'carriable',
        'breakable',
        'shop',
        'inn',
      ]) {
        const { store, data } = editor()
        const entry = packToBring(packs, data, template)
        expect(entry !== null).toBe(true)
        if (!entry || !(await bringPack(store, entry))) throw new Error(`no picture for ${template}`)
        const made = createThing(
          store,
          packs.map((p) => p.pack),
          template,
          (msgid) => msgid,
        )
        expect(visualOf(store.entities().find(({ id }) => id === made?.id))?.spriteSetId).toBe(entry.pack.id)
      }
    })

    await it('is there for the key of a gate, in a game from before it was drawn', async () => {
      const { store, data } = editor()
      await bringPack(store, catalogue().find((entry) => entry.pack.id === 'roguelike')!)
      const key = catalogue().find((entry) => entry.pack.id === 'roguelike')!.pack.pictures.key[0]
      const packs = withoutBlankPictures(catalogue(), (id, sprite) => id === 'roguelike' && sprite === key)
      await bringPack(store, packToBring(packs, data, 'key')!)
      const made = make(store, packs, 'lock')
      const look = visualOf(store.entities().find(({ id }) => id === made.keyThingId))
      expect([look?.spriteSetId, look?.spriteId]).toStrictEqual(['gold-key', 0])
    })

    await it('is the chosen figure, or another one when that is not there', async () => {
      const packs = catalogue()
      const { store, data } = editor()
      const wears = (id: string) => visualOf(store.entities().find((e) => e.id === id))?.spriteSetId
      await bringPack(store, packToBring(packs, data, 'enemy')!)
      expect(wears(makeEnemy(store, packs, 'corn').id)).toBe('plum')
      await bringPack(store, packToBring(packs, data, 'enemy', 'corn')!)
      expect(wears(makeEnemy(store, packs, 'corn').id)).toBe('corn')
      expect(wears(makeEnemy(store, packs).id)).toBe('plum')
    })

    await it('can be every figure, and each of them can walk', async () => {
      const packs = catalogue()
      for (const { id, label } of FIGURES) {
        const entry = packs.find((p) => p.pack.id === id)
        expect([entry?.pack.name, entry?.pack.figure]).toStrictEqual([label, true])
        // One template each, and a picture of standing: with any other it would keep that one while it walks.
        expect(Object.values(entry?.pack.pictures ?? {})).toStrictEqual([[3]])
        const sheet = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(entry!.descriptorPath)[1]))
        expect([sheet.id, sheet.name, sheet.properties.author]).toStrictEqual([id, label, 'PixelRPG'])
        const roles = sheet.characterAnimations.map((animation: { id: string }) => animation.id)
        for (const role of REQUIRED_ROLES) expect(roles).toContain(role)
        const standing = sheet.characterAnimations.find((animation: { id: string }) => animation.id === 'idle-down')
        expect(standing.frames.map((frame: { spriteId: number }) => frame.spriteId)).toStrictEqual([3])
      }
    })

    await it('is there for a person: for the others too, and gone with Undo', async () => {
      const packs = catalogue()
      for (const figure of ['people-merchant', 'people-granny', 'people-child']) {
        const { store, data, sent } = editor()
        const before = JSON.stringify(data)
        const brought = await bringPack(store, packToBring(packs, data, 'npc', figure)!)
        const made = make(store, packs, 'npc', figure)
        const look = visualOf(store.entities().find(({ id }) => id === made.id))
        expect([look?.spriteSetId, look?.spriteId]).toStrictEqual([figure, 3])
        expect(store.credits().map(({ id }) => id)).toStrictEqual([`${figure}-figure`])

        const sheet = sent.findIndex((op) => typeof op === 'object' && op.data.id === figure)
        expect(sheet >= 0 && sheet < sent.indexOf('__project/entity.upsert')).toBe(true)
        const peer = editor()
        peer.store.applyRemoteSpriteSetAdd(sent[sheet] as SpriteSetAddPayload)
        expect(peer.data.spriteSets.map(({ id }) => id)).toStrictEqual([figure])

        made.undo()
        expect(brought?.undo()).toBe(true)
        expect(JSON.stringify(data)).toBe(before)
      }
    })

    await it('reaches the others before the thing does, and says nothing by itself', async () => {
      const { store, data, sent, notices } = editor()
      const packs = catalogue()
      await bringPack(store, packToBring(packs, data, 'enemy')!)
      makeEnemy(store, packs)
      const sheet = sent.findIndex((op) => typeof op === 'object' && op.data.id === 'plum')
      expect(sheet >= 0 && sheet < sent.indexOf('__project/entity.upsert')).toBe(true)
      expect(notices).toStrictEqual([])

      const peer = editor()
      peer.store.applyRemoteSpriteSetAdd(sent[sheet] as SpriteSetAddPayload)
      expect(peer.data.spriteSets.map(({ id }) => id)).toStrictEqual(['plum'])
    })

    await it('goes with Undo, together with its credit', async () => {
      const { store, data, sent } = editor()
      const before = JSON.stringify(data)
      const packs = catalogue()
      const brought = await bringPack(store, packToBring(packs, data, 'enemy')!)
      expect(store.credits().map(({ id }) => id)).toStrictEqual(['plum-figure'])
      const made = makeEnemy(store, packs)
      made.undo()
      expect(brought?.undo()).toBe(true)
      expect(JSON.stringify(data)).toBe(before)
      expect(sent).toContain('__project/spriteset.remove')
    })

    await it('stays when somebody else is drawn with it, or a map paints with it', async () => {
      const packs = catalogue()
      const map = { id: 'm', name: 'M', spriteSets: [], layers: [] } as unknown as MapData
      const { store, data } = editor({ maps: [map] })
      const brought = await bringPack(store, packToBring(packs, data, 'enemy')!)
      const [first, second] = [makeEnemy(store, packs), makeEnemy(store, packs)]
      first.undo()
      expect(brought?.undo()).toBe(false)
      second.undo()
      map.layers.push({ sprites: [{ x: 0, y: 0, spriteSetId: 'plum', spriteId: 1 }] } as MapData['layers'][number])
      expect(brought?.undo()).toBe(false)
      expect(data.spriteSets.map(({ id }) => id)).toStrictEqual(['plum'])
    })

    await it('leaves a project alone when it cannot be copied', async () => {
      const { store, data, notices } = editor({ copies: false })
      const before = JSON.stringify(data)
      expect(await bringPack(store, packToBring(catalogue(), data, 'enemy')!)).toBe(null)
      expect(JSON.stringify(data)).toBe(before)
      // The caller says it, in words that name the picture.
      expect(notices).toStrictEqual([])
    })

    await it('is given to the enemies made without one, and taken back', async () => {
      const { store, data } = editor()
      const packs = catalogue()
      const { id } = makeEnemy(store, [])
      const before = JSON.stringify(data)
      const offer = await givePictures(store, packs, 'enemy')
      expect(visualOf(store.entities().find((e) => e.id === id))?.spriteSetId).toBe('plum')
      expect(unseenEnemies(data)).toStrictEqual([])
      offer?.undo()
      expect(JSON.stringify(data)).toBe(before)
    })

    await it('offers no way back once somebody chose another picture', async () => {
      const { store } = editor()
      const { id } = makeEnemy(store, [])
      const offer = await givePictures(store, catalogue(), 'enemy')
      const was = offer?.left()
      store.setCredits([])
      expect(offer?.left()).toBe(was)
      const enemy = store.entities().find((e) => e.id === id)!
      store.upsertEntity({ ...enemy, components: enemy.components.filter((c) => c.type !== 'visual') }, 'game')
      expect(offer?.left() === was).toBe(false)
    })
  })
}
