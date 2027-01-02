import GLib from '@girs/glib-2.0'
import { describe, expect, it } from '@gjsify/unit'
import {
  chunkSpriteSetAdd,
  createItemUpsertOp,
  createSpriteSetUpdateOp,
  type CreditEntry,
  type EntityDefinition,
  FakeRTCPeerConnection,
  findSpriteInfoForTileId,
  firstGidOfAdded,
  type GameProjectData,
  InMemoryTransport,
  type ItemDefinition,
  type MapCreatePayload,
  type MapData,
  type PictureMovement,
  PlaceObjectCommand,
  PROJECT_CHECK_KIND,
  projectDigest,
  type ProjectOp,
  type RoutineDefinition,
  RenameLayerCommand,
  rtcFactoryFor,
  type SoundEntry,
  type SpriteSetAddPayload,
  type SpriteSetData,
  type TaskData,
} from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { CollabSession } from './collab-session.ts'
import { creditFromDraft, draftOfCredit, replaceCredit } from './credits-edit.ts'
import { turnSystemOn } from './hero-kit.ts'
import { addLanguage, makeDefaultLanguage, removeLanguage } from './languages-edit.ts'
import { editSkin } from './look-edit.ts'
import { draftOfItem, EMPTY_ITEM_DRAFT, type ItemDraft, saveItemForm } from './items-edit.ts'
import { createThing } from './new-thing.ts'
import { noFiles } from './no-files.test-data.ts'
import type { LoadedProject } from './project-loader.ts'
import { draftMapData } from './project-store-maps.ts'
import { createTask } from './tasks-edit.ts'
import { RecentWords, textsOf } from './recent-words.ts'
import { ProjectStore, type ProjectStoreNotice, type ProjectSyncSession } from './project-store.ts'
import { sheetOf } from './sheet.fixture'

const IO = noFiles()

const sign: EntityDefinition = {
  id: 'sign',
  name: 'Sign',
  components: [{ type: 'visual', spriteSetId: 'a', spriteId: 1 }],
}
const key: ItemDefinition = { id: 'key', name: { en: 'Key', de: 'Schlüssel' }, kind: 'thing' }
const greet: RoutineDefinition = { id: 'greet', name: 'Greet', actions: [] }
const lamp: TaskData = {
  id: 'lamp',
  title: 'Light the lamp',
  doneWhen: { type: 'flag-is', flag: 'lit', equals: true },
}
const maya: CreditEntry = { id: 'maya', name: 'Maya', role: 'art' }
const dog: SoundEntry = { id: 'dog', name: 'Dog', path: 'sounds/dog.ogg', kind: 'sfx' }

const game = (): GameProjectData =>
  JSON.parse(
    JSON.stringify({
      version: '1',
      id: 'game',
      name: 'Game',
      languages: { default: 'en', others: ['de'] },
      startup: { initialMapId: 'map-1' },
      maps: ['map-1', 'map-2', 'map-3'].map((id) => ({ id, path: `./maps/${id}.json`, type: 'map' })),
      properties: { author: 'Us', version: '1' },
      credits: [maya],
      sounds: [dog],
      spriteSets: [],
      entityLibrary: [sign],
      items: [key],
      routines: [greet],
      tasks: [lamp],
      flags: ['lit', 'dusk'].map((id) => ({ id, name: id, kind: 'yes-no', initial: false, scope: 'game' })),
    }),
  )

const mapOf = (mapData: MapData) => ({
  mapData,
  takeSpriteSets: () => false,
  dropSpriteSet: () => {},
  tilesOf: () => [],
})
const maps = () =>
  new Map(['map-1', 'map-2'].map((id) => [id, mapOf(draftMapData(id, id, { columns: 2, rows: 2 }, { x: 0, y: 0 }))]))
const tiles = () =>
  sheetOf({
    version: '1',
    id: 'tiles',
    name: 'Tiles',
    spriteWidth: 16,
    spriteHeight: 16,
    columns: 2,
    rows: 1,
    sprites: [0, 1].map((col) => ({ id: col, col, row: 0 })),
  } as SpriteSetData)
const theMap = (store: ProjectStore) => store.mapDatas()[0]
const theSheet = (store: ProjectStore) => store.resource?.spriteSets.get('tiles')?.data

/** What of the operations the app on one side understands: an older one knows whole records only. */
type Version = 'new' | 'old'

/** What an app from before this change sends, and what it reads of what it gets. */
function asOld(op: ProjectOp): ProjectOp {
  const { seen: _seen, ...rest } = JSON.parse(JSON.stringify(op)) as ProjectOp & { seen?: number }
  delete (rest.payload as { before?: unknown }).before
  return rest as ProjectOp
}

/** One person: a real store, and the edits that are still on their way to them. */
class Person {
  readonly store: ProjectStore
  readonly arriving: (ProjectOp | SpriteSetAddPayload | MapCreatePayload)[] = []
  /** What this person was told. */
  readonly notices: ProjectStoreNotice[] = []
  other!: Person
  private seq = 0
  readonly session: ProjectSyncSession

  constructor(isGuest: boolean, version: Version, io = IO) {
    this.store = new ProjectStore(io)
    this.session = {
      isGuest,
      pictureTurn: isGuest ? 'guest' : 'host',
      sendProjectOp: (build) => {
        const op = build({ peerId: isGuest ? 'guest' : 'host', seq: this.seq++ })
        // The guest asks for the files the game names; there are none here.
        if (op.kind.startsWith('__project/file.')) return
        this.other.arriving.push(version === 'old' ? asOld(op) : (JSON.parse(JSON.stringify(op)) as ProjectOp))
      },
      sendSpriteSetAdd: (payload) => void this.other.arriving.push(JSON.parse(JSON.stringify(payload))),
      sendMapCreate: (payload) => void this.other.arriving.push(JSON.parse(JSON.stringify(payload))),
      sendSkinPicture() {},
      sendMapEdit() {},
      onProjectOpReceived: null,
      onSpriteSetAddReceived: null,
      onMapCreateReceived: null,
      onSkinPictureReceived: null,
    }
    const known = maps()
    this.store.setProject({
      resource: {
        path: '/game/game-project.json',
        data: game(),
        spriteSets: new Map([['tiles', tiles()]]),
        maps: known,
        addMap: (mapData: MapData) => void known.set(mapData.id, mapOf(structuredClone(mapData))),
      },
    } as unknown as LoadedProject)
    this.store.on('notice', (notice) => {
      if (['overruled', 'removed-under', 'sheet-kept', 'sheet-back', 'sheet-deleted'].includes(notice.kind))
        this.notices.push(notice)
    })
    this.store.setCollabSession(this.session)
  }

  /** Take in what has arrived, or the first `count` of it. */
  receive(count = this.arriving.length): void {
    for (const op of this.arriving.splice(0, count)) {
      if ('imageBase64' in op) this.session.onSpriteSetAddReceived?.(op)
      else if ('reference' in op) this.session.onMapCreateReceived?.(op)
      else this.session.onProjectOpReceived?.(op)
    }
  }

  get data(): GameProjectData {
    if (!this.store.data) throw new Error('no project')
    return this.store.data
  }
}

/** A map is written to a path that GLib puts together; Node has none. */
const hasGLibPaths = typeof (GLib as { path_get_dirname?: unknown }).path_get_dirname === 'function'

const PICTURE = () => GLib.file_get_contents('../../games/harvest/spritesets/forest.png')[1]

/** Two people whose first map lists a sheet nobody draws with yet. */
function sharedSheet(byGuest: boolean) {
  const picture = PICTURE()
  const io = noFiles({ readBinary: () => picture })
  const people = [false, true].map((isGuest) => new Person(isGuest, 'new', io))
  const [host, guest] = people
  host.other = guest
  guest.other = host
  for (const { store, data } of people) {
    const ref = { id: 'tiles', type: 'spriteset' as const, firstGid: 1 }
    data.spriteSets = [{ ...ref, path: './spritesets/tiles.json' }]
    theMap(store).spriteSets = [{ ...ref, path: '../spritesets/tiles.json' }]
  }
  return byGuest ? { deleter: guest, user: host } : { deleter: host, user: guest }
}

type Edit = (store: ProjectStore) => void
type Look = (data: GameProjectData) => unknown

function pair(hostVersion: Version = 'new', guestVersion: Version = 'new') {
  const host = new Person(false, hostVersion)
  const guest = new Person(true, guestVersion)
  host.other = guest
  guest.other = host
  return { host, guest }
}

const item = (store: ProjectStore) => store.items()[0]
const record = (data: GameProjectData) => [
  data.entityLibrary,
  data.items,
  data.routines,
  data.tasks,
  data.flags,
  data.playerActorId,
  data.name,
  data.properties,
  data.credits,
  data.sounds,
  data.languages,
  data.plainTextLanguage,
  data.gameSystems,
  data.ui,
  data.startup,
]

/** Both edit in the same moment, once with each of them as the host, and get each other's edit in either order. */
function crossed(one: Edit, two: Edit, look: Look): unknown[] {
  const results: unknown[] = []
  for (const [hosts, joins] of [
    [one, two],
    [two, one],
  ]) {
    for (const hostFirst of [true, false]) {
      const { host, guest } = pair()
      hosts(host.store)
      joins(guest.store)
      for (const person of hostFirst ? [host, guest] : [guest, host]) person.receive()
      expect(record(guest.data)).toStrictEqual(record(host.data))
      expect(projectDigest(guest.data)).toBe(projectDigest(host.data))
      results.push(look(host.data))
    }
  }
  return results
}

const always = (value: unknown) => [value, value, value, value]
const nobody = () => {}

/** The languages of the game after one step of the Languages page. */
const languages =
  (step: typeof addLanguage, code: string): Edit =>
  (store) => {
    const { default: first, others } = store.languages()
    const next = step({ default: first, others }, code)
    if (next) store.setLanguages(next)
  }
const credit =
  (id: string): Edit =>
  (store) =>
    store.setCredits([...store.credits(), { ...maya, id }])
const sound =
  (id: string): Edit =>
  (store) =>
    store.setSounds([...store.sounds(), { ...dog, id, path: `sounds/${id}.ogg` }])
const tint =
  (colour: string): Edit =>
  (store) =>
    editSkin(store, (skin) => ({ ...skin, tint: colour }), nobody)
const display =
  (id: string): Edit =>
  (store) =>
    void store.setUi({ section: 'hud', value: { ...store.data?.ui?.hud, [id]: { hidden: true } } })
const start =
  (mapId: string): Edit =>
  (store) =>
    void store.maps.setStartMap(mapId)

/** Two settings of one block, and what the game says once both people have changed one each. */
const SETTINGS: Record<string, [one: Edit, two: Edit, look: Look, both: unknown]> = {
  'who two further players are': [
    (store) => store.setMoreHero(2, 'sign', 'cast'),
    (store) => store.setMoreHero(4, 'sign', 'cast'),
    ({ moreHeroes }) => moreHeroes,
    ['sign', '', 'sign'],
  ],
  'the name and the author': [
    (store) => store.renameProject('Forest'),
    (store) => store.editProjectProperties({ author: 'Mia' }),
    ({ name, properties }) => [name, properties],
    ['Forest', { author: 'Mia', version: '1', gameTitle: 'Forest' }],
  ],
  'the version and the description': [
    (store) => store.editProjectProperties({ version: '2' }),
    (store) => store.editProjectProperties({ description: 'Trees' }),
    ({ properties }) => properties,
    { author: 'Us', version: '2', description: 'Trees' },
  ],
  'two things that are meant to be so': [
    (store) => store.setMeantSo({ kind: 'item', id: 'key' }, true),
    (store) => store.setMeantSo({ kind: 'scene', id: 'wave' }, true),
    ({ properties }) => properties,
    { author: 'Us', version: '1', 'meantSo.item.key': true, 'meantSo.scene.wave': true },
  ],
  'two parts of one credit': [
    (store) => store.setCredits([{ ...maya, name: 'Maya M.' }]),
    (store) => store.setCredits([{ ...maya, license: 'CC0' }]),
    ({ credits }) => credits,
    [{ ...maya, name: 'Maya M.', license: 'CC0' }],
  ],
  'a credit that goes and one that comes': [
    (store) => store.setCredits([]),
    credit('tom'),
    ({ credits }) => credits,
    [{ ...maya, id: 'tom' }],
  ],
  'a credit that goes and the same one changed': [
    (store) => store.setCredits([]),
    (store) => store.setCredits([{ ...maya, license: 'CC0' }]),
    ({ credits }) => credits,
    [],
  ],
  'two new sounds': [
    sound('cat'),
    sound('owl'),
    ({ sounds }) => sounds?.map(({ id }) => id).sort(),
    ['cat', 'dog', 'owl'],
  ],
  'two new languages': [
    languages(addLanguage, 'fr'),
    languages(addLanguage, 'es'),
    ({ languages }) => [languages?.default, languages?.others.toSorted()],
    ['en', ['de', 'es', 'fr']],
  ],
  'a new language and another first one': [
    languages(addLanguage, 'fr'),
    languages(makeDefaultLanguage, 'de'),
    ({ languages, plainTextLanguage }) => [languages?.default, languages?.others.toSorted(), plainTextLanguage],
    ['de', ['en', 'fr'], 'en'],
  ],
  'a language that goes and one that comes': [
    languages(removeLanguage, 'de'),
    languages(addLanguage, 'fr'),
    ({ languages }) => languages,
    { default: 'en', others: ['fr'] },
  ],
  'a language that goes and becomes the first one': [
    languages(removeLanguage, 'de'),
    languages(makeDefaultLanguage, 'de'),
    ({ languages }) => languages,
    { default: 'de', others: ['en'] },
  ],
  'two rules': [
    (store) => store.setGameSystemEnabled('tasks', true),
    (store) => store.setGameSystemConfig('combat-action', 'heroGetsUp', true),
    ({ gameSystems }) => gameSystems,
    { tasks: { enabled: true }, 'combat-action': { enabled: false, config: { heroGetsUp: true } } },
  ],
  'the picture of the windows and their colour': [
    (store) => editSkin(store, (skin) => ({ ...skin, base: 'night' }), nobody),
    tint('#ff0000'),
    ({ ui }) => ui,
    { skin: { base: 'night', tint: '#ff0000' } },
  ],
  'two displays': [
    display('health'),
    display('gold'),
    ({ ui }) => ui,
    { hud: { health: { hidden: true }, gold: { hidden: true } } },
  ],
}

const lang = { default: 'en', others: ['de'], plain: 'en' }
const thing =
  (template: string, name: string): Edit =>
  (store) =>
    void createThing(store, [], template, (text) => text, { name })

/** The same kind of thing made by both: how, and which list it lands in. */
const NEW_ONES: Record<string, [make: (name: string) => Edit, list: (data: GameProjectData) => { id: string }[]]> = {
  sign: [(name) => thing('sign', name), ({ entityLibrary = [] }) => entityLibrary],
  'gate with its key': [
    (name) => thing('lock', name),
    ({ entityLibrary = [], items = [] }) => [...entityLibrary, ...items],
  ],
  item: [
    () => (store) => void saveItemForm(store, { id: null, draft: LAMP, opened: LAMP }, lang),
    ({ items = [] }) => items,
  ],
  'item from a picker': [() => (store) => void store.createItem('Lamp'), ({ items = [] }) => items],
  flag: [() => (store) => void store.createFlag('Open'), ({ flags = [] }) => flags],
  routine: [() => (store) => void store.createRoutine('Wave'), ({ routines = [] }) => routines],
  'task with its flag': [
    () => (store) => void createTask(store, 'Find it', (title) => title),
    ({ tasks = [], flags = [] }) => [...tasks, ...flags],
  ],
}
const LAMP: ItemDraft = { ...EMPTY_ITEM_DRAFT, name: 'Lamp' }

// Node has no GLib to build the path of a file with.
const itWithFiles = typeof GLib.path_get_dirname === 'function' ? it : it.skip

/** Both make their edits, and hear of each other only then; `look` at both games, which must be the same. */
function crossedFiles(one: Edit[], two: Edit[], look: (store: ProjectStore) => unknown): unknown[] {
  return [
    [one, two],
    [two, one],
  ].flatMap(([hosts, joins]) =>
    [true, false].map((hostFirst) => {
      const { host, guest } = pair()
      for (const edit of hosts) edit(host.store)
      for (const edit of joins) edit(guest.store)
      for (const person of hostFirst ? [host, guest] : [guest, host]) person.receive()
      expect(look(guest.store)).toStrictEqual(look(host.store))
      expect(guest.session.projectRecord?.digest()).toBe(host.session.projectRecord?.digest())
      return look(host.store)
    }),
  )
}

export default async () => {
  await describe('how a picture moves, and the rest of its sheet', async () => {
    await itWithFiles('are two things: a new name for the sheet does not take back how it moves', async () => {
      const { host, guest } = pair()
      guest.store.sheets.renameSpriteSet('tiles', 'Garden')
      host.store.sheets.setMovement('tiles', new Map([[0, { way: 'bobs' }]]))
      host.store.sheets.setTileTags('tiles', new Map([[1, ['Lamp']]]))
      guest.receive()
      host.receive()
      const of = ({ store }: Person) => {
        const { name, sprites = [] } = theSheet(store) ?? {}
        return [name, sprites[0].moves, sprites[1].tags]
      }
      expect([host, guest].map(of)).toStrictEqual([0, 1].map(() => ['Garden', { way: 'bobs' }, ['Lamp']]))
    })
  })

  await describe('how all tiles of a ground move', async () => {
    const [BOBS, FLOWS, SWAYS]: PictureMovement[] = [{ way: 'bobs' }, { way: 'flows' }, { way: 'sways' }]
    const both = (movement?: PictureMovement) => new Map([0, 1].map((id) => [id, movement]))
    const movesOf = ({ store }: Person) => theSheet(store)?.sprites.map(({ moves }) => moves)

    await itWithFiles('is one message', async () => {
      const { host, guest } = pair()
      host.store.sheets.setMovement('tiles', both(FLOWS))
      expect(guest.arriving.length).toBe(1)
      guest.receive()
      expect(movesOf(guest)).toStrictEqual([FLOWS, FLOWS])
    })

    await itWithFiles('leaves a friend the tile they chose for in the same moment, whoever that is', async () => {
      const people = pair()
      const { host, guest } = people
      host.store.sheets.setMovement('tiles', both(FLOWS))
      guest.store.sheets.setMovement('tiles', new Map([[1, BOBS]]))
      for (const one of [host, guest]) one.receive()
      expect([host, guest].map(movesOf)).toStrictEqual([0, 1].map(() => [FLOWS, BOBS]))
      // The guest's edits count as the later ones, and of these the last.
      host.store.sheets.setMovement('tiles', new Map([[1, FLOWS]]))
      guest.store.sheets.setMovement('tiles', both(SWAYS))
      guest.store.sheets.setMovement('tiles', new Map([[0, BOBS]]))
      for (const one of [host, guest]) one.receive()
      expect([host, guest].map(movesOf)).toStrictEqual([0, 1].map(() => [BOBS, SWAYS]))
    })

    await itWithFiles('takes what the host chooses for other tiles while ours are on their way', async () => {
      const { host, guest } = pair()
      guest.store.sheets.setMovement('tiles', new Map([[0, BOBS]]))
      for (const movement of [FLOWS, SWAYS, undefined]) {
        host.store.sheets.setMovement('tiles', new Map([[1, movement]]))
        guest.receive()
        expect(movesOf(guest)).toStrictEqual([BOBS, movement])
      }
      guest.store.sheets.setMovement('tiles', new Map([[1, SWAYS]]))
      host.receive(1)
      host.store.sheets.setMovement('tiles', new Map([[0, FLOWS]]))
      guest.receive()
      host.receive()
      expect([host, guest].map(movesOf)).toStrictEqual([0, 1].map(() => [FLOWS, SWAYS]))
    })
  })

  await describe('two people edit the project in the same moment', async () => {
    await it('keeps two fields of one thing, item, routine and task', async () => {
      expect(
        crossed(
          (store) => store.upsertEntity({ ...sign, name: 'Wood sign' }, 'objects'),
          (store) => store.upsertEntity({ ...sign, components: [{ ...sign.components[0], spriteId: 7 }] }, 'objects'),
          ({ entityLibrary }) => entityLibrary,
        ),
      ).toStrictEqual(always([{ id: 'sign', name: 'Wood sign', components: [{ ...sign.components[0], spriteId: 7 }] }]))
      expect(
        crossed(
          (store) => store.upsertItem({ ...item(store), kind: 'key', price: 5 }),
          (store) => store.upsertItem({ ...item(store), name: { en: 'Key', de: 'Dietrich' } }),
          ({ items }) => items,
        ),
      ).toStrictEqual(always([{ id: 'key', name: { en: 'Key', de: 'Dietrich' }, kind: 'key', price: 5 }]))
      expect(
        crossed(
          (store) => store.upsertRoutine({ ...greet, name: 'Say hello' }),
          (store) => store.upsertRoutine({ ...greet, note: 'at the door' }),
          ({ routines }) => routines,
        ),
      ).toStrictEqual(always([{ id: 'greet', name: 'Say hello', note: 'at the door', actions: [] }]))
      expect(
        crossed(
          (store) => store.upsertTask({ ...lamp, title: 'Light it' }),
          (store) => store.upsertTask({ ...lamp, note: 'at night' }),
          ({ tasks }) => tasks,
        ),
      ).toStrictEqual(always([{ ...lamp, title: 'Light it', note: 'at night' }]))
    })

    await it('keeps two fields of a very big thing', async () => {
      const lines = 'あ'.repeat(35_000)
      const big = { ...sign, components: [...sign.components, { type: 'talk', lines }] }
      const people = pair()
      for (const { store } of [people.host, people.guest]) {
        store.upsertEntity(big, 'objects')
        store.upsertEntity({ ...big, name: 'Book' }, 'objects')
      }
      people.host.receive()
      people.guest.receive()
      people.host.store.upsertEntity({ ...big, name: 'Old book' }, 'objects')
      people.guest.store.upsertEntity({ ...big, name: 'Book', editorData: { icon: 'book' } }, 'objects')
      people.host.receive()
      people.guest.receive()
      for (const { data } of [people.host, people.guest])
        expect(data.entityLibrary).toStrictEqual([{ ...big, name: 'Old book', editorData: { icon: 'book' } }])
    })

    await it('ends with one value of the same field, the guest edit being the later one', async () => {
      const named =
        (name: string): Edit =>
        (store) =>
          void store.upsertRoutine({ ...greet, name })
      expect(crossed(named('A'), named('B'), ({ routines }) => routines?.[0].name)).toStrictEqual(['B', 'B', 'A', 'A'])
    })

    await it('keeps both when two people make the same kind of thing', async () => {
      for (const [kind, [make, list]] of Object.entries(NEW_ONES)) {
        const before = list(game()).length
        const alone = new Person(false, 'new')
        alone.store.setCollabSession(null)
        make('Old')(alone.store)
        const made = list(alone.data).length - before
        const counts = crossed(
          make('Old'),
          make('New'),
          (data) => new Set(list(data).map(({ id }) => id)).size - before,
        )
        expect([kind, ...counts]).toStrictEqual([kind, ...always(2 * made)])
      }
    })

    await itWithFiles('gives two new maps of one name an id each', async () => {
      const { host, guest } = pair()
      const [one, two] = [host, guest].map(({ store }) => store.maps.createMap('Cave', { columns: 4, rows: 4 }))
      expect([one, two].every((id) => id?.startsWith('cave-'))).toBe(true)
      expect(one === two).toBe(false)
      host.store.setCollabSession(null)
      expect(host.store.maps.createMap('Cave', { columns: 4, rows: 4 })).toBe('cave')
    })

    await itWithFiles('puts two new maps beside each other, in one place for both', async () => {
      for (const hostFirst of [true, false]) {
        const people = pair()
        const { host, guest } = people
        const ids = [host, guest].map(({ store }) => store.maps.createMap('Cave', { columns: 20, rows: 14 }) ?? '')
        for (const person of hostFirst ? [host, guest, host, guest] : [guest, host, guest]) person.receive()
        const places = ({ store }: Person) =>
          ids.map((id) => {
            const { atlasX, atlasY } = store.resource?.maps.get(id)?.mapData?.editorData ?? {}
            return { atlasX, atlasY }
          })
        expect(places(guest)).toStrictEqual(places(host))
        const [one, two] = places(host)
        expect(one.atlasX === two.atlasX && one.atlasY === two.atlasY).toBe(false)
      }
    })

    await itWithFiles('has one name, music and mood of a map, chosen by the guest', async () => {
      const edits = (who: string): Edit[] => [
        (store) => void store.maps.renameMap('map-1', `Cave ${who}`),
        (store) => void store.maps.setMapMusic('map-1', { soundId: `song-${who}` }),
        (store) => void store.maps.setMapMood('map-1', who === 'a' ? 'night' : 'fog'),
      ]
      const of = (who: string) => [`Cave ${who}`, { soundId: `song-${who}` }, who === 'a' ? 'night' : 'fog']
      const seen = crossedFiles(edits('a'), edits('b'), (store) => {
        const { name, music, mood } = theMap(store)
        return [name, music, mood]
      })
      expect(seen).toStrictEqual([of('b'), of('b'), of('a'), of('a')])
    })

    await itWithFiles('tells the host whose name of a map was written over', async () => {
      const { host, guest } = pair()
      host.store.maps.renameMap('map-1', 'Cave')
      guest.store.maps.renameMap('map-1', 'Forest')
      host.receive()
      guest.receive()
      expect(host.notices).toStrictEqual([{ kind: 'overruled', words: 'Cave', theirs: 'Forest' }])
      expect(guest.notices).toStrictEqual([])
    })

    await itWithFiles('tells the host whose translation of a name was written over', async () => {
      const { host, guest } = pair()
      host.store.maps.setMapName('map-1', { en: 'Mill', de: 'Mühle' })
      guest.receive()
      host.receive()
      host.store.maps.setMapName('map-1', { en: 'Mill', de: 'Alte Mühle' })
      guest.store.maps.setMapName('map-1', { en: 'Mill', de: 'Windmühle' })
      host.receive()
      guest.receive()
      host.store.setGameName({ en: 'Bell', de: 'Glocke' })
      guest.store.setGameName({ en: 'Bell', de: 'Klingel' })
      host.receive()
      guest.receive()
      expect(host.notices).toStrictEqual([
        { kind: 'overruled', words: 'Alte Mühle', theirs: 'Windmühle' },
        { kind: 'overruled', words: 'Glocke', theirs: 'Klingel' },
      ])
      expect(host.store.data).toStrictEqual(guest.store.data)
    })

    await itWithFiles('keeps every edit of one sheet', async () => {
      const one: Edit[] = [
        (store) => store.sheets.renameSpriteSet('tiles', 'Meadow'),
        (store) => void store.sheets.setTerrain('tiles', { id: 'path', name: 'Path', tiles: { '255': 0 } }),
      ]
      const two: Edit[] = [
        (store) => store.sheets.setTileSurface('tiles', 1, 'water'),
        (store) => void store.sheets.setTerrain('tiles', { id: 'sand', name: 'Sand', tiles: { '255': 1 } }),
      ]
      const seen = crossedFiles(one, two, theSheet) as SpriteSetData[]
      for (const { name, sprites, terrains } of seen) {
        expect([name, sprites[1].tileProperties?.surface]).toStrictEqual(['Meadow', 'water'])
        expect(terrains?.map(({ id }) => id).sort()).toStrictEqual(['path', 'sand'])
      }
    })

    await itWithFiles('ends with the same maps and sheets however the edits cross', async () => {
      let state = 11
      const next = (below: number) => {
        state = (state * 48271) % 2147483647
        return state % below
      }
      const edits: ((n: number) => Edit)[] = [
        (n) => (store) => void store.maps.renameMap('map-1', `Map ${n}`),
        (n) => (store) => void store.maps.setMapMusic('map-2', n % 3 ? { soundId: `s${n}`, volume: n / 10 } : null),
        (n) => (store) =>
          void store.maps.setMapMood('map-1', n % 3 ? (['night', 'fog', 'cave'] as const)[n % 3] : null),
        (n) => (store) => void store.maps.setStartMap(`map-${1 + (n % 3)}`),
        (n) => (store) => store.sheets.renameSpriteSet('tiles', `Tiles ${n}`),
        (n) => (store) => store.sheets.setTileSurface('tiles', n % 2, `kind-${n}`),
        (n) => (store) =>
          void store.sheets.setTerrain('tiles', { id: `t${n % 4}`, name: `T${n}`, tiles: { '255': n % 2 } }),
        (n) => (store) => void store.sheets.removeTerrain('tiles', `t${n % 4}`),
      ]
      for (let round = 0; round < 60; round++) {
        const { host, guest } = pair()
        for (let step = 0; step < 24; step++) {
          const person = next(2) ? host : guest
          if (next(2)) edits[next(edits.length)](next(10))(person.store)
          else person.receive(next(person.arriving.length + 1))
        }
        host.receive()
        guest.receive()
        // As it is saved: a list that was emptied may be there as `undefined` on one side.
        const saved = ({ store }: Person) =>
          JSON.parse(JSON.stringify([store.mapDatas(), theSheet(store), store.maps.startMapId()]))
        expect(saved(guest)).toStrictEqual(saved(host))
        expect(guest.session.projectRecord?.digest()).toBe(host.session.projectRecord?.digest())
      }
    })

    await itWithFiles('does not compare the games while a new sheet of the friend is loading', async () => {
      const folder = GLib.dir_make_tmp('pixelrpg-sheet-XXXXXX')
      GLib.mkdir_with_parents(`${folder}/spritesets`, 0o755)
      const picture = GLib.file_get_contents('../../games/harvest/spritesets/forest.png')[1]
      const sheet = { ...tiles().data, id: 'new', name: 'New', image: { id: 'main', path: 'new.png', type: 'image' } }
      const stamp = (seq: number) => ({ peerId: 'host', seq })
      /** A network that was away brings all of it at once. */
      const burst = (digest?: string) => {
        const session = new CollabSession({
          role: 'joiner',
          signalling: new InMemoryTransport(),
          peerId: 'guest',
          rtcFactory: rtcFactoryFor(new FakeRTCPeerConnection()),
        })
        const store = new ProjectStore(
          noFiles({
            writeText: (path, text) => GLib.file_set_contents(path, text),
            writeBinary: (path, bytes) => GLib.file_set_contents(path, bytes),
          }),
        )
        const resource = { path: `${folder}/game-project.json`, data: game(), spriteSets: new Map(), maps: maps() }
        store.setProject({ resource } as unknown as LoadedProject)
        store.setCollabSession(session)
        let differs = false
        session['events'].on('drifted', () => {
          differs = true
        })
        const payload = { data: sheet as unknown as SpriteSetData, imageBase64: GLib.base64_encode(picture) }
        const edited = { ...payload.data, name: 'Newer' }
        const check = { digest, nextSeq: 2, seen: 0 }
        for (const op of [
          ...chunkSpriteSetAdd({ transferId: 't', payload }).map((chunk, i) => ({ ...chunk, ...stamp(i) })),
          { ...createSpriteSetUpdateOp({ ...stamp(0), data: edited, before: payload.data }), seen: 0 },
          { ...createItemUpsertOp({ ...stamp(1), item: { ...key, price: 5 }, before: key }), seen: 0 },
          ...(digest ? [{ kind: PROJECT_CHECK_KIND, payload: check, ...stamp(2) }] : []),
        ])
          session.peer.events.emit('op-received', { op })
        return { session, store, differs: () => differs }
      }
      const loaded = async ({ store }: { store: ProjectStore }) => {
        const name = () => store.resource?.spriteSets.get('new')?.data?.name
        await until(() => name() === 'Newer')
        expect(name()).toBe('Newer')
      }
      const first = burst()
      await loaded(first)
      const second = burst(first.session.projectRecord?.digest())
      await loaded(second)
      // And it does ask again: another game is still noticed.
      const other = burst('another game')
      expect(other.differs()).toBe(false)
      await loaded(other)
      await until(other.differs)
      expect(other.differs()).toBe(true)
      // Asked before that one, and so answered before it.
      expect(second.differs()).toBe(false)
      for (const { session } of [first, second, other]) session.close()
    })

    await describe('one deletes a sheet the other one uses in the same moment', async () => {
      const visual = { type: 'visual', spriteSetId: 'tiles', spriteId: 1 }
      const uses: Record<string, Edit> = {
        paints: (store) => {
          theMap(store).layers[0].sprites = [{ x: 0, y: 0, spriteSetId: 'tiles', spriteId: 1 }]
        },
        'gives it to a person': (store) => void store.upsertEntity({ ...sign, components: [visual] }, 'cast'),
      }
      for (const [how, use] of Object.entries(uses)) {
        for (const byGuest of [true, false]) {
          for (const deleterFirst of [true, false]) {
            const title = `${how}, ${byGuest ? 'guest' : 'host'} deletes and hears ${deleterFirst ? 'first' : 'last'}`
            await itWithFiles(title, async () => {
              const { deleter, user } = sharedSheet(byGuest)
              expect(deleter.store.deleteSpriteSet('tiles')).not.toBe(null)
              expect(theMap(deleter.store).spriteSets).toStrictEqual([])
              use(user.store)
              // A stroke is an edit of the map, and comes on its own way.
              if (how === 'paints') use(deleter.store)
              if (deleterFirst) deleter.receive()
              user.receive()
              deleter.receive()
              user.receive()
              for (const { store, data } of [deleter, user]) {
                expect(data.spriteSets.map(({ id }) => id)).toStrictEqual(['tiles'])
                expect(theMap(store).spriteSets?.map(({ id }) => id)).toStrictEqual(['tiles'])
                expect(store.deleteSpriteSet('tiles')).toBe(null)
              }
              await new Promise((resolve) => setTimeout(resolve, 50))
              expect(user.notices).toStrictEqual([{ kind: 'sheet-kept', name: 'Tiles' }])
              expect(deleter.notices).toStrictEqual([{ kind: 'sheet-back', name: 'Tiles' }])
            })
          }
        }
      }

      await itWithFiles('and is rid of it on both sides when nobody uses it', async () => {
        const { deleter, user } = sharedSheet(true)
        deleter.store.deleteSpriteSet('tiles')
        user.receive()
        expect(user.data.spriteSets).toStrictEqual([])
        expect(theMap(user.store).spriteSets).toStrictEqual([])
        expect([deleter.arriving, deleter.notices]).toStrictEqual([[], []])
        expect(user.notices).toStrictEqual([{ kind: 'sheet-deleted', name: 'Tiles', spriteSetId: 'tiles' }])
      })

      await itWithFiles('and it is gone from the copy of a map that was made in that moment', async () => {
        const { deleter, user } = sharedSheet(true)
        deleter.store.deleteSpriteSet('tiles')
        user.store.maps.duplicateMap('map-1', 'Copy')
        user.receive()
        expect(user.store.mapDatas().map(({ spriteSets }) => spriteSets ?? [])).toStrictEqual([[], [], []])
      })

      await itWithFiles('and has it again on both sides when that is taken back', async () => {
        const { deleter, user } = sharedSheet(true)
        const offer = deleter.store.deleteSpriteSet('tiles')
        user.receive()
        const was = offer?.left()
        offer?.undo()
        await new Promise((resolve) => setTimeout(resolve, 50))
        user.receive()
        await new Promise((resolve) => setTimeout(resolve, 50))
        expect([was, offer?.left()]).toStrictEqual([true, false])
        for (const { store, data } of [deleter, user]) {
          expect(data.spriteSets.map(({ id }) => id)).toStrictEqual(['tiles'])
          expect(theMap(store).spriteSets?.map(({ id }) => id)).toStrictEqual(['tiles'])
        }
        expect(deleter.notices).toStrictEqual([])
        expect(user.notices.map(({ kind }) => kind)).toStrictEqual(['sheet-deleted'])
      })
    })

    await describe('a sheet that was deleted comes back on every map', async () => {
      const onMaps = ({ store }: Person) =>
        Object.fromEntries(store.mapDatas().map(({ name, spriteSets = [] }) => [name, spriteSets.map(({ id }) => id)]))
      const everywhere = { 'map-1': ['tiles'], 'map-2': [], Copy: ['tiles'] }
      const settle = () => new Promise((resolve) => setTimeout(resolve, 50))
      const both = async (people: Pair) => {
        for (let i = 0; i < 4; i++) {
          for (const person of [people.deleter, people.user]) person.receive()
          await settle()
        }
        return [onMaps(people.deleter), onMaps(people.user)]
      }
      type Pair = ReturnType<typeof sharedSheet>

      for (const byGuest of [true, false]) {
        const who = byGuest ? 'the guest' : 'the host'

        await itWithFiles(`${who}: also on one that was made right before`, async () => {
          const people = sharedSheet(byGuest)
          people.deleter.store.maps.duplicateMap('map-1', 'Copy')
          const offer = people.deleter.store.deleteSpriteSet('tiles')
          await settle()
          offer?.undo()
          expect(await both(people)).toStrictEqual([everywhere, everywhere])
        })

        await itWithFiles(`${who}: also on one that was away meanwhile`, async () => {
          const people = sharedSheet(byGuest)
          const { store } = people.deleter
          store.maps.duplicateMap('map-1', 'Copy')
          const id = store.mapDatas()[2]?.id ?? ''
          const map = store.maps.removeMap(id)
          const sheet = store.deleteSpriteSet('tiles')
          map?.undo()
          expect(onMaps(people.deleter)).toStrictEqual({ 'map-1': [], 'map-2': [], Copy: [] })
          sheet?.undo()
          expect(await both(people)).toStrictEqual([everywhere, everywhere])
        })

        // What the friend does is under way while the sheet goes and comes back.
        const deeds: Record<string, [Edit, object]> = {
          'copies a map': [(store) => void store.maps.duplicateMap('map-1', 'Copy'), everywhere],
          'puts it on another': [
            (store) => void store.mapSheets.put('map-2', 'tiles'),
            { 'map-1': ['tiles'], 'map-2': ['tiles'] },
          ],
        }
        for (const [deed, [act, expected]] of Object.entries(deeds)) {
          for (const heard of ['before the undo', 'after it']) {
            await itWithFiles(`${who} deletes, the friend ${deed}, heard of ${heard}`, async () => {
              const people = sharedSheet(byGuest)
              const { deleter, user } = people
              act(user.store)
              const offer = deleter.store.deleteSpriteSet('tiles')
              if (heard === 'before the undo') deleter.receive()
              await settle()
              offer?.undo()
              expect(await both(people)).toStrictEqual([expected, expected])
              expect(deleter.notices).toStrictEqual([])
            })
          }
        }
      }

      for (const byGuest of [true, false]) {
        await itWithFiles(`${byGuest ? 'the guest' : 'the host'} brings it back from the list, for both`, async () => {
          const people = sharedSheet(byGuest)
          const { deleter, user } = people
          deleter.store.deleteSpriteSet('tiles')
          await both(people)
          expect([deleter, user].map(({ store }) => store.deletedSheets.toBringBack().length)).toStrictEqual([1, 0])
          // The friend goes on: a new map, and the one it was on is gone.
          user.store.maps.duplicateMap('map-1', 'Copy')
          user.store.maps.removeMap('map-1')
          await both(people)
          expect(await deleter.store.comingSheets.bringBack('tiles')).toBe('tiles')
          const without = { 'map-2': [], Copy: [] }
          expect(await both(people)).toStrictEqual([without, without])
          for (const { data } of [deleter, user]) expect(data.spriteSets.map(({ id }) => id)).toStrictEqual(['tiles'])
          expect(deleter.store.deletedSheets.toBringBack()).toStrictEqual([])
        })

        await itWithFiles(`${byGuest ? 'the guest' : 'the host'} brings it back on its map, for both`, async () => {
          const people = sharedSheet(byGuest)
          people.deleter.store.deleteSpriteSet('tiles')
          await both(people)
          await people.deleter.store.comingSheets.bringBack('tiles')
          const there = { 'map-1': ['tiles'], 'map-2': [] }
          expect(await both(people)).toStrictEqual([there, there])
          expect(people.deleter.notices).toStrictEqual([])
        })
      }

      await itWithFiles('from the list beside one that a friend added with its id', async () => {
        const people = sharedSheet(false)
        const { deleter, user } = people
        const data = { ...theSheet(user.store), name: 'New' }
        deleter.store.deleteSpriteSet('tiles')
        await both(people)
        await user.store.comingSheets.import({ data, sourcePath: '', image: PICTURE() } as never, { isPack: true })
        await both(people)
        const id = await deleter.store.comingSheets.bringBack('tiles')
        const there = { 'map-1': [id], 'map-2': [] }
        expect(await both(people)).toStrictEqual([there, there])
        for (const one of [deleter, user]) expect(one.data.spriteSets.map((ref) => ref.id)).toStrictEqual(['tiles', id])
      })

      await itWithFiles('but not one that is new and has the same id', async () => {
        const people = sharedSheet(false)
        const { deleter, user } = people
        const data = theSheet(deleter.store)
        deleter.store.deleteSpriteSet('tiles')
        user.receive()
        const image = PICTURE()
        await deleter.store.comingSheets.import({ data, sourcePath: '', image } as never, { isPack: true })
        const none = { 'map-1': [], 'map-2': [] }
        expect(await both(people)).toStrictEqual([none, none])
        expect(user.data.spriteSets.map(({ id }) => id)).toStrictEqual(['tiles'])
      })
    })

    await it('makes plain ids as long as one works alone', async () => {
      const { store } = new Person(false, 'new')
      store.setCollabSession(null)
      expect([store.createItem('lamp'), store.createItem('lamp')]).toStrictEqual(['lamp', 'lamp-2'])
      expect(createThing(store, [], 'chest', (text) => text)?.id).toBe('chest')
    })

    await it('leaves what somebody removed gone', async () => {
      expect(
        crossed(
          (store) => store.removeItem('key'),
          (store) => store.upsertItem({ ...item(store), price: 5 }),
          ({ items }) => items,
        ),
      ).toStrictEqual(always([]))
      expect(
        crossed(
          (store) => store.removeEntity('sign', 'objects'),
          (store) => store.upsertEntity({ ...sign, name: 'Wood sign' }, 'objects'),
          ({ entityLibrary }) => entityLibrary,
        ),
      ).toStrictEqual(always([]))
    })

    await it('puts two new tasks in one order', async () => {
      const added =
        (id: string): Edit =>
        (store) =>
          void store.upsertTask({ ...lamp, id })
      expect(crossed(added('a'), added('b'), ({ tasks }) => tasks?.map(({ id }) => id))).toStrictEqual([
        ['lamp', 'a', 'b'],
        ['lamp', 'a', 'b'],
        ['lamp', 'b', 'a'],
        ['lamp', 'b', 'a'],
      ])
    })

    await it('agrees on two new items of one id, and on what comes into one list', async () => {
      const added =
        (price: number): Edit =>
        (store) =>
          void store.upsertItem({ ...key, id: 'gem', price })
      crossed(added(1), added(2), ({ items }) => items)
      crossed(credit('a'), credit('b'), ({ credits }) => credits)
      const flag =
        (name: string): Edit =>
        (store) =>
          void store.upsertFlag({ ...store.flags()[0], name })
      crossed(flag('A'), flag('B'), ({ flags }) => flags)
      crossed(
        (store) => store.renameProject('Forest'),
        (store) => store.setPlayerActor('sign', 'cast'),
        ({ name, playerActorId }) => [name, playerActorId],
      )
    })

    for (const [what, [one, two, look, both]] of Object.entries(SETTINGS)) {
      await it(`keeps ${what}`, async () => {
        expect(crossed(one, two, look)).toStrictEqual(always(both))
      })
    }

    await it('keeps both sheets that two people put on one map, each under its own numbers', async () => {
      if (!hasGLibPaths) return
      const sheets = ['castle', 'boat']
      const put =
        (id: string): Edit =>
        (store) => {
          for (const sheet of sheets) {
            store.data?.spriteSets.push({
              id: sheet,
              path: `./spritesets/${sheet}.json`,
              type: 'spriteset',
              firstGid: 1,
            })
            store.resource?.spriteSets.set(sheet, tiles() as never)
          }
          store.mapSheets.put('map-1', id)
        }
      for (const hostFirst of [true, false]) {
        const { host, guest } = pair()
        put('castle')(host.store)
        put('boat')(guest.store)
        for (const person of hostFirst ? [host, guest] : [guest, host]) person.receive()
        const [here, there] = [host, guest].map(({ store }) => theMap(store).spriteSets ?? [])
        expect(here).toStrictEqual(there)
        expect(here.map(({ id }) => id).sort()).toStrictEqual(['boat', 'castle'])
        expect(new Set(here.map(({ firstGid }) => firstGid)).size).toBe(2)
        expect(guest.session.projectRecord?.digest()).toBe(host.session.projectRecord?.digest())
      }
    })

    await it('shows a tile of each new sheet as what it was painted with, whoever hears of it first', async () => {
      if (!hasGLibPaths) return
      const room = 0x10000
      // Two ids that ask for the same place, and two that do not.
      const places = new Map<number, string>()
      let twins: [string, string] | null = null
      for (let i = 0; !twins; i++) {
        const place = firstGidOfAdded(`sheet-${i}`, [], () => 0)
        const other = places.get(place)
        if (other) twins = [`sheet-${i}`, other]
        else places.set(place, `sheet-${i}`)
      }
      for (const [mine, theirs] of [twins, [...twins].reverse(), ['castle', 'boat']]) {
        for (const hostFirst of [true, false]) {
          const { host, guest } = pair()
          const sheets = [mine, theirs]
          for (const [person, own] of [
            [host, mine],
            [guest, theirs],
          ] as const) {
            for (const id of sheets) {
              person.store.data?.spriteSets.push({ id, path: `./${id}.json`, type: 'spriteset', firstGid: 1 })
              person.store.resource?.spriteSets.set(id, tiles() as never)
            }
            person.store.mapSheets.put('map-1', own)
          }
          for (const person of hostFirst ? [host, guest] : [guest, host]) person.receive()
          const [here, there] = [host, guest].map(({ store }) => theMap(store).spriteSets ?? [])
          expect(here).toStrictEqual(there)
          expect(guest.session.projectRecord?.digest()).toBe(host.session.projectRecord?.digest())
          const at = sheets.map((id) => here.find((ref) => ref.id === id)?.firstGid ?? 0)
          expect(Math.abs(at[0] - at[1]) >= room && at.every((first) => first >= room)).toBe(true)
          // A stroke travels as the number of the tile.
          for (const { store } of [host, guest]) {
            const map = { mapData: theMap(store), getAllSpriteSetResources: () => new Map() }
            const named = at.map((first) => findSpriteInfoForTileId(map as never, first + 1))
            expect(named).toStrictEqual(sheets.map((spriteSetId) => ({ spriteSetId, spriteId: 1 })))
          }
        }
      }
    })

    await it('has one start map, first language and colour, chosen by the guest', async () => {
      const last = ['B', 'B', 'A', 'A']
      const pick = (a: string, b: string) => last.map((who) => (who === 'A' ? a : b))
      expect(crossed(start('map-2'), start('map-3'), ({ startup }) => startup.initialMapId)).toStrictEqual(
        pick('map-2', 'map-3'),
      )
      expect(crossed(tint('#111111'), tint('#222222'), ({ ui }) => ui?.skin?.tint)).toStrictEqual(
        pick('#111111', '#222222'),
      )
    })

    await it('tells whose words were written over what is there now, and nobody else', async () => {
      const both = (one: Edit, two: Edit) => {
        const { host, guest } = pair()
        one(host.store)
        two(guest.store)
        host.receive()
        guest.receive()
        // One of them removes a credit the other one changes: that has a word of its own, further down.
        const overruled = ({ notices }: Person) => notices.filter(({ kind }) => kind === 'overruled')
        expect(overruled(guest)).toStrictEqual([])
        return overruled(host)
      }
      const told = (words = '', theirs = '') => [{ kind: 'overruled', words, theirs }]
      const named =
        (name: string): Edit =>
        (store) =>
          void store.renameProject(name)
      const german =
        (de: string): Edit =>
        (store) =>
          void store.upsertItem({ ...item(store), name: { en: 'Key', de } })
      expect(both(named('Forest'), named('Meadow'))).toStrictEqual(told('Forest', 'Meadow'))
      expect(both(german('Dietrich'), german('Haken'))).toStrictEqual(told('Dietrich', 'Haken'))
      expect(both(tint('#111111'), tint('#222222'))).toStrictEqual(told())
      expect(both(start('map-2'), start('map-3'))).toStrictEqual(told())
      expect(
        both(
          (store) => store.setPlayerActor('sign', 'cast'),
          (store) => store.setPlayerActor(null, 'cast'),
        ),
      ).toStrictEqual([])
      expect(both(named('Forest'), named('Forest'))).toStrictEqual([])
      for (const [one, two] of Object.values(SETTINGS)) expect(both(one, two)).toStrictEqual([])
    })

    await it('says nothing where one came after the other', async () => {
      const { host, guest } = pair()
      host.store.renameProject('Forest')
      guest.receive()
      guest.store.renameProject('Meadow')
      host.receive()
      expect([host.notices, guest.notices]).toStrictEqual([[], []])
    })

    /** By what is removed: an edit of it, the removal, and how it is named afterwards. */
    const REMOVED: Record<string, [edit: Edit, remove: Edit, name: string, words: string]> = {
      'a thing': [
        (store) => void store.upsertEntity({ ...sign, name: 'Signpost' }, 'objects'),
        (store) => void store.removeEntity('sign', 'objects'),
        'Signpost',
        'Signpost',
      ],
      'an item, by its other language': [
        (store) => void store.upsertItem({ ...item(store), name: { en: 'Key', de: 'Haken' } }),
        (store) => void store.removeItem(key.id),
        'Key',
        'Haken',
      ],
      'an item, by its price': [
        (store) => void store.upsertItem({ ...item(store), price: 7 }),
        (store) => void store.removeItem(key.id),
        'Key',
        '',
      ],
      'a flag': [
        (store) => void store.upsertFlag({ ...store.flags()[1], name: 'Bright' }),
        (store) => void store.removeFlag('dusk'),
        'Bright',
        'Bright',
      ],
      'a routine': [
        (store) => void store.upsertRoutine({ ...store.routines()[0], name: 'Wave' }),
        (store) => void store.removeRoutine(greet.id),
        'Wave',
        'Wave',
      ],
      'a task': [
        (store) => void store.upsertTask({ ...store.tasks()[0], title: 'Find it' }),
        (store) => void store.removeTask(lamp.id),
        'Find it',
        'Find it',
      ],
      'a credit': [
        (store) => store.setCredits([{ ...maya, name: 'Maya M.' }]),
        (store) => store.setCredits([]),
        'Maya M.',
        'Maya M.',
      ],
    }

    for (const [what, [edit, remove, name, words]] of Object.entries(REMOVED)) {
      await it(`tells who changed something that the friend removed in the same moment: ${what}`, async () => {
        for (const editorIsHost of [true, false]) {
          for (const editorFirst of [true, false]) {
            const { host, guest } = pair()
            const [editor, remover] = editorIsHost ? [host, guest] : [guest, host]
            edit(editor.store)
            remove(remover.store)
            for (const one of editorFirst ? [editor, remover] : [remover, editor]) one.receive()
            expect(editor.notices).toStrictEqual([{ kind: 'removed-under', name, words }])
            expect(remover.notices).toStrictEqual([])
            expect(record(guest.data)).toStrictEqual(record(host.data))
            expect(guest.session.projectRecord?.digest()).toBe(host.session.projectRecord?.digest())
          }
        }
      })
    }

    await it('says nothing where the friend saw the change, removed another thing, or both removed it', async () => {
      const [edit, remove] = REMOVED['a thing']
      const removeItem = REMOVED['an item, by its price'][1]
      for (const editorIsHost of [true, false]) {
        const quiet: [(editor: Person, remover: Person) => void][] = [
          [(editor, remover) => (edit(editor.store), remover.receive(), remove(remover.store))],
          [(editor, remover) => (edit(editor.store), removeItem(remover.store))],
          [(editor, remover) => (edit(editor.store), remove(editor.store), remove(remover.store))],
        ]
        for (const [play] of quiet) {
          const { host, guest } = pair()
          const [editor, remover] = editorIsHost ? [host, guest] : [guest, host]
          play(editor, remover)
          host.receive()
          guest.receive()
          expect([host.notices, guest.notices]).toStrictEqual([[], []])
          expect(record(guest.data)).toStrictEqual(record(host.data))
        }
      }
    })

    await it('is told when they renamed a map the friend deletes', async () => {
      if (!hasGLibPaths) return
      for (const editorIsHost of [true, false]) {
        const { host, guest } = pair()
        const [editor, remover] = editorIsHost ? [host, guest] : [guest, host]
        editor.store.maps.renameMap('map-2', 'Forest')
        remover.store.maps.removeMap('map-2')
        editor.receive()
        remover.receive()
        expect(editor.notices).toStrictEqual([{ kind: 'removed-under', name: 'Forest', words: 'Forest' }])
        expect(remover.notices).toStrictEqual([])
        // One the friend had seen is no news.
        editor.store.maps.renameMap('map-1', 'Cave')
        remover.receive()
        remover.store.maps.removeMap('map-1')
        editor.receive()
        expect(editor.notices.length).toBe(1)
      }
    })

    await it('starts the game on one map when somebody deletes the one the other chose', async () => {
      if (!hasGLibPaths) return
      for (const editorIsHost of [true, false]) {
        const { host, guest } = pair()
        const [editor, remover] = editorIsHost ? [host, guest] : [guest, host]
        for (const { store } of [host, guest]) store.maps.setStartMap('map-3')
        host.receive()
        guest.receive()
        editor.store.maps.setStartMap('map-2')
        remover.store.maps.removeMap('map-2')
        for (let i = 0; i < 2; i++) for (const person of [host, guest]) person.receive()
        const starts = [host, guest].map(({ store }) => store.maps.startMapId())
        expect(starts[1]).toBe(starts[0])
        expect(host.data.maps.some(({ id }) => id === starts[0])).toBe(true)
      }
    })

    await it('gives back only the words of edits the friend had not seen, on a slow line too', async () => {
      const [, remove] = REMOVED['a thing']
      const named = (name: string) => (store: ProjectStore) => void store.upsertEntity({ ...sign, name }, 'objects')
      for (const editorIsHost of [true, false]) {
        const { host, guest } = pair()
        const [editor, remover] = editorIsHost ? [host, guest] : [guest, host]
        named('One')(editor.store)
        named('Two')(editor.store)
        named('Three')(editor.store)
        // The rest is still on its way when they remove it.
        remover.receive(1)
        remove(remover.store)
        editor.receive()
        remover.receive()
        expect(editor.notices).toStrictEqual([{ kind: 'removed-under', name: 'Three', words: 'Three' }])
        expect(record(guest.data)).toStrictEqual(record(host.data))
      }
    })

    await it('stays quiet beside an older app, and loses no more than before', async () => {
      const [edit, remove] = REMOVED['a thing']
      for (const [hostVersion, guestVersion] of [
        ['old', 'new'],
        ['new', 'old'],
      ] as const) {
        const { host, guest } = pair(hostVersion, guestVersion)
        const [editor, remover] = hostVersion === 'new' ? [host, guest] : [guest, host]
        edit(editor.store)
        remove(remover.store)
        editor.receive()
        expect(editor.notices).toStrictEqual([])
        expect(editor.data.entityLibrary).toStrictEqual([])
      }
    })

    /** Both write one line: `one` leaves it first, `two` sees that and writes over it. */
    const oneLine = (one: Edit, two: Edit, firstIsHost: boolean) => {
      const { host, guest } = pair()
      const [first, second] = firstIsHost ? [host, guest] : [guest, host]
      one(first.store)
      second.receive()
      second.store.isWritingOver = () => true
      two(second.store)
      second.store.isWritingOver = () => false
      return { host, guest, first, second }
    }
    const LINES: Record<string, [(words: string) => Edit, Look]> = {
      'the name of the game': [(name) => (store) => store.renameProject(name), ({ name }) => name],
      'a text of an item': [
        (de) => (store) => void store.upsertItem({ ...item(store), name: { en: 'Key', de } }),
        ({ items }) => (items?.[0].name as Record<string, string>).de,
      ],
      'a credit': [(name) => (store) => store.setCredits([{ ...maya, name }]), ({ credits }) => credits?.[0].name],
      'the name of a thing': [
        (name) => (store) => void store.upsertEntity({ ...sign, name }, 'objects'),
        ({ entityLibrary }) => entityLibrary?.[0].name,
      ],
    }

    for (const [what, [write, look]] of Object.entries(LINES)) {
      await it(`tells who left a shared line first, and gives the words back: ${what}`, async () => {
        for (const firstIsHost of [true, false]) {
          const { host, guest, first, second } = oneLine(write('Forest'), write('Meadow'), firstIsHost)
          first.receive()
          expect(second.notices).toStrictEqual([])
          const [notice, ...rest] = first.notices
          if (notice?.kind !== 'overruled') throw new Error(`${firstIsHost}: nothing said`)
          expect([notice.words, notice.theirs, rest]).toStrictEqual(['Forest', 'Meadow', []])
          notice.takeMine?.()
          second.receive()
          expect([look(host.data), look(guest.data)]).toStrictEqual(['Forest', 'Forest'])
          expect(guest.session.projectRecord?.digest()).toBe(host.session.projectRecord?.digest())
          // Now the other one is written over, and hears it as well.
          expect(second.notices.map((one) => one.kind === 'overruled' && one.words)).toStrictEqual(['Meadow'])
        }
      })
    }

    await it('gives back the name of a map, which is no part of the record', async () => {
      if (!hasGLibPaths) return
      const rename =
        (name: string): Edit =>
        (store) =>
          void store.maps.renameMap('map-1', name)
      for (const firstIsHost of [true, false]) {
        const { host, guest, first, second } = oneLine(rename('Forest'), rename('Meadow'), firstIsHost)
        first.receive()
        const [notice] = first.notices
        if (notice?.kind === 'overruled') notice.takeMine?.()
        second.receive()
        expect([host, guest].map(({ data }) => data.maps[0].name)).toStrictEqual(['Forest', 'Forest'])
        expect(guest.session.projectRecord?.digest()).toBe(host.session.projectRecord?.digest())
      }
    })

    await it('gives back the name of a map in the language that was written over', async () => {
      if (!hasGLibPaths) return
      const translate =
        (de: string): Edit =>
        (store) =>
          void store.maps.setMapName('map-1', { en: 'Mill', de })
      const { host, guest, first, second } = oneLine(translate('Mühle'), translate('Windmühle'), true)
      first.receive()
      const [notice] = first.notices
      expect(notice).toStrictEqual({
        kind: 'overruled',
        words: 'Mühle',
        theirs: 'Windmühle',
        takeMine: (notice as { takeMine?: () => void } | undefined)?.takeMine,
      })
      if (notice?.kind === 'overruled') notice.takeMine?.()
      second.receive()
      const names = [host, guest].map(({ data }) => data.maps[0].names)
      expect(names).toStrictEqual([{ de: 'Mühle' }, { de: 'Mühle' }])
    })

    await it('says nothing of it where the first one has written on, or wrote nothing there', async () => {
      const [write] = LINES['the name of the game']
      for (const firstIsHost of [true, false]) {
        const { host, guest, first } = oneLine(write('Forest'), write('Meadow'), firstIsHost)
        // Still on the line when it comes: a slow one.
        write('Deep forest')(first.store)
        host.receive()
        guest.receive()
        expect(guest.data.name).toBe(host.data.name)
        expect(guest.notices).toStrictEqual([])
        // The two crossed, so whichever comes second counts, and the host says so as ever.
        const [lost, counts] = firstIsHost ? ['Deep forest', 'Meadow'] : ['Meadow', 'Deep forest']
        expect(host.data.name).toBe(counts)
        expect(host.notices).toStrictEqual([{ kind: 'overruled', words: lost, theirs: counts }])

        const other = oneLine(nobody, write('Meadow'), firstIsHost)
        other.first.receive()
        expect(other.first.notices).toStrictEqual([])
      }
    })

    await it('remembers the texts that were written, and nothing else', async () => {
      const recent = new RecentWords()
      recent.add(textsOf([{ path: ['lines', '0', 'en'], was: 'Hi', next: 'Hello' }], {}))
      recent.add(textsOf(undefined, { task: { id: 'lamp', title: { de: 'Lampe' }, kind: 'item' } }))
      expect(['Hello', 'Lampe', 'Hi', 'lamp', 'item'].map((words) => recent.has(words))).toStrictEqual([
        true,
        true,
        false,
        false,
        false,
      ])
      for (let i = 0; i < 500; i++) recent.add([`${i}`])
      expect([recent.has('Hello'), recent.has('499')]).toStrictEqual([false, true])
    })

    await it('takes a word back on a map, through the friend’s eyes too', async () => {
      const { host } = pair()
      const placement = { id: 'p', layerId: 'l', tileX: 0, tileY: 0, defId: 'sign' }
      const named = (name: string) => ({ ...placement, name }) as never
      theMap(host.store).objectPlacements = [named('Meadow')]
      host.session.wroteOnMap = (words) => words === 'Forest'
      const over = new PlaceObjectCommand({ placement: named('Meadow'), replaced: named('Forest') })
      host.session.onMapWrittenOver?.('map-1', over)
      host.session.onMapWrittenOver?.('map-1', new RenameLayerCommand({ layerId: 'l', name: 'A', previousName: 'B' }))
      expect(host.notices.map((one) => one.kind === 'overruled' && [one.words, one.theirs])).toStrictEqual([
        ['Forest', 'Meadow'],
      ])
    })

    await it('takes back only its own setting', async () => {
      const undone: [(store: ProjectStore) => () => void, Edit, Look, unknown][] = [
        [
          (store) => {
            let back = nobody
            editSkin(
              store,
              (skin) => ({ ...skin, base: 'night' }),
              ({ undo }) => (back = undo),
            )
            return back
          },
          tint('#ff0000'),
          ({ ui }) => ui?.skin?.tint,
          '#ff0000',
        ],
        [
          (store) => turnSystemOn(store, 'combat-action'),
          (store) => store.setGameSystemEnabled('tasks', true),
          ({ gameSystems }) => gameSystems,
          { tasks: { enabled: true } },
        ],
      ]
      for (const [edit, friend, look, stays] of undone) {
        const { host, guest } = pair()
        const undo = edit(host.store)
        guest.receive()
        friend(guest.store)
        host.receive()
        undo()
        guest.receive()
        expect(look(host.data)).toStrictEqual(stays)
        expect(record(guest.data)).toStrictEqual(record(host.data))
      }
    })

    await it('keeps what the friend changed in a credit while its form was open', async () => {
      const { host, guest } = pair()
      const [opened] = host.store.credits()
      guest.store.setCredits([{ ...maya, license: 'CC0' }])
      host.receive()
      const saved = creditFromDraft({ ...draftOfCredit(opened), name: 'Maya M.' }, opened)
      host.store.setCredits(replaceCredit(host.store.credits(), saved, opened))
      expect(host.data.credits).toStrictEqual([{ ...maya, name: 'Maya M.', license: 'CC0' }])
    })

    await it('takes back only its own change', async () => {
      const undone: Edit = (store) => {
        const edit = store.upsertItem({ ...item(store), price: 5 })
        if (edit?.previous) store.upsertItem(edit.previous, edit.item)
      }
      expect(
        crossed(
          undone,
          (store) => store.upsertItem({ ...item(store), kind: 'key' }),
          ({ items }) => items,
        ),
      ).toStrictEqual(always([{ ...key, kind: 'key' }]))

      const { host, guest } = pair()
      const edit = host.store.upsertItem({ ...item(host.store), price: 5 })
      guest.receive()
      guest.store.upsertItem({ ...item(guest.store), kind: 'key' })
      host.receive()
      if (edit?.previous) host.store.upsertItem(edit.previous, edit.item)
      guest.receive()
      expect(host.data.items).toStrictEqual([{ ...key, kind: 'key' }])
      expect(guest.data.items).toStrictEqual(host.data.items)
    })

    await it('agrees however the edits of both are mixed', async () => {
      const edits: Edit[] = [
        (store) => void store.upsertTask({ ...lamp, note: `${store.tasks().length}` }),
        (store) => void store.removeTask('lamp'),
        (store) => void store.upsertTask({ ...lamp, id: `t${store.tasks().length}` }),
        (store) =>
          void store.orderTasks(
            store
              .tasks()
              .map(({ id }) => id)
              .reverse(),
          ),
        (store) => void store.upsertItem({ ...key, price: store.tasks().length + 1 }),
        (store) => void store.removeItem('key'),
        (store) => void store.removeEntity('sign', 'objects'),
        (store) => void store.upsertEntity({ ...sign, name: `${store.tasks().length}` }, 'objects'),
        (store) => void store.setPlayerActor('sign', 'cast'),
        ...Object.values(SETTINGS).map(([one]) => one),
        ...Object.values(SETTINGS).map(([, two]) => two),
        (store) => store.setCredits(store.credits().slice(1)),
        (store) => store.setSounds(store.sounds().slice(1)),
        (store) => void store.renameProject(`Game ${store.credits().length}`),
        tint('#00ff00'),
        start('map-2'),
        start('map-3'),
      ]
      // A fixed sequence of "random" numbers, so a failure comes back.
      let state = 7
      const next = (below: number) => {
        state = (state * 48271) % 2147483647
        return state % below
      }
      for (let round = 0; round < 400; round++) {
        const { host, guest } = pair()
        for (let step = 0; step < 24; step++) {
          const person = next(2) ? host : guest
          if (next(2)) edits[next(edits.length)](person.store)
          else person.receive(1)
        }
        while (host.arriving.length + guest.arriving.length > 0) {
          host.receive()
          guest.receive()
        }
        expect(record(guest.data)).toStrictEqual(record(host.data))
        expect(projectDigest(guest.data)).toBe(projectDigest(host.data))
      }
    })
  })

  await describe('an item form that was opened before the friend saved', async () => {
    const formOf = (store: ProjectStore) => {
      const opened = draftOfItem(item(store), store.languages())
      return (changes: Partial<ItemDraft>) =>
        saveItemForm(store, { id: 'key', draft: { ...opened, ...changes }, opened }, store.languages())
    }

    await it('saves only what was changed in it', async () => {
      const { host, guest } = pair()
      const [save, saveToo] = [formOf(host.store), formOf(guest.store)]
      save({ kind: 'key', price: 5 })
      guest.receive()
      saveToo({ name: 'Old key' })
      host.receive()
      const both = [{ id: 'key', name: { en: 'Old key', de: 'Schlüssel' }, kind: 'key', price: 5 }]
      expect(guest.data.items).toStrictEqual(both)
      expect(host.data.items).toStrictEqual(both)
    })

    await it('does not make an item again that the friend removed', async () => {
      const { host, guest } = pair()
      const save = formOf(guest.store)
      host.store.removeItem('key')
      guest.receive()
      expect(save({ price: 5 })).toBe(null)
      expect(guest.data.items).toStrictEqual([])
      expect(host.arriving).toStrictEqual([])
    })
  })

  await describe('an older app on the other side', async () => {
    for (const [hostVersion, guestVersion] of [
      ['old', 'new'],
      ['new', 'old'],
    ] as const) {
      await it(`goes on as before with an ${hostVersion} host and a ${guestVersion} guest`, async () => {
        const { host, guest } = pair(hostVersion, guestVersion)
        const edits: [Person, Person, Edit][] = [
          [host, guest, (store) => void store.upsertItem({ ...item(store), price: 5 })],
          [guest, host, (store) => void store.upsertItem({ ...item(store), kind: 'key' })],
          [host, guest, (store) => void store.upsertTask({ ...lamp, id: 'second' })],
          [guest, host, (store) => void store.removeTask('lamp')],
          [host, guest, (store) => void store.upsertItem({ ...item(store), price: 6 })],
        ]
        for (const [from, to, edit] of edits) {
          edit(from.store)
          to.receive()
          expect(record(guest.data)).toStrictEqual(record(host.data))
        }
        expect(host.data.items).toStrictEqual([{ ...key, kind: 'key', price: 6 }])
      })
    }
  })
}
