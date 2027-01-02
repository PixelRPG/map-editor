import GLib from '@girs/glib-2.0'
import { describe, expect, it } from '@gjsify/unit'
import {
  type ActionData,
  type Command,
  createLanguagesSetOp,
  CREDITS_SET_KIND,
  createFlagRemoveOp,
  createFlagUpsertOp,
  FLAG_REMOVE_KIND,
  ITEM_REMOVE_KIND,
  ITEM_UPSERT_KIND,
  createRoutineRemoveOp,
  createRoutineUpsertOp,
  type LocalizedText,
  missingTextCount,
  projectTexts,
  textPlaces,
  textAt,
  ROUTINE_REMOVE_KIND,
  createTaskRemoveOp,
  createTaskUpsertOp,
  TASK_REMOVE_KIND,
  TASK_UPSERT_KIND,
  type TaskData,
  ROUTINE_UPSERT_KIND,
  createItemRemoveOp,
  createItemUpsertOp,
  FLAG_UPSERT_KIND,
  LANGUAGES_SET_KIND,
  createUiSetOp,
  UI_SET_KIND,
  type UiSetOp,
  type UiSetPayload,
  createCreditsSetOp,
  createEntityRemoveOp,
  createEntityUpsertOp,
  createGameSystemsSetOp,
  createMapRemoveOp,
  createMapRenameOp,
  createMoreHeroesSetOp,
  createPlayerSetOp,
  createProjectMetaUpdateOp,
  createStartupSetOp,
  ENTITY_REMOVE_KIND,
  ENTITY_UPSERT_KIND,
  type EntityDefinition,
  GAME_SYSTEMS_SET_KIND,
  type GameProjectData,
  GameProjectFormat,
  MAP_REMOVE_KIND,
  MAP_RENAME_KIND,
  type MapCreatePayload,
  type MapData,
  heroOfPlayer,
  MapFormat,
  MORE_HEROES_SET_KIND,
  PLAYER_SET_KIND,
  resolvePlayerCharacter,
  PROJECT_META_UPDATE_KIND,
  type ProjectOp,
  type SkinPicturePayload,
  type SpriteSetAddPayload,
  type SpriteSetData,
  SOUNDS_SET_KIND,
  createSoundsSetOp,
  createFileWantedOp,
  STARTUP_SET_KIND,
  withLocaleText,
  createSpriteSetUpdateOp,
  SPRITESET_UPDATE_KIND,
  shownCredits,
  type SoundEntry,
  SpriteSetFormat,
  unreadPiecesOf,
} from '@pixelrpg/engine'

import { noFiles } from './no-files.test-data.ts'
import { editSkin } from './look-edit.ts'
import { LOOK_TINTS, lookChoices, withPicture, withSkin, withTint } from './look-page.model.ts'
import { applyAnimationEdit, removeAnimation } from './cast-controller-animations.ts'
import { removeSoundWithUndo } from './sound-bank-edit.ts'
import type { SpriteSetImportResult } from '@pixelrpg/gjs'
import { buildAtlasScenes, type LoadedProject } from './project-loader.ts'
import { chooseMapMood, turnMoodsOn } from './mood-edit.ts'
import type { ProjectStoreNotice } from './project-store-events.ts'
import { MAP_SIZE_PRESETS } from './project-store-maps.ts'
import {
  type EntityLibraryChangeSource,
  ProjectStore,
  type ProjectStoreIo,
  type ProjectSyncSession,
  uniqueIdFrom,
} from './project-store.ts'
import {
  createTask,
  dropLeftoverFlag,
  moveTask,
  removeTaskWithUndo,
  saveTask,
  tasksOn,
  taskTitle,
} from './tasks-edit.ts'
import type { TileChange } from './tile-change.ts'
import { type DeletedPart, DeletedParts, type DeletedPartsDisk, partId } from './deleted-parts.ts'
import type { UndoOffer } from './undo-toasts.ts'
import { sheetOf } from './sheet.fixture'

/**
 * Minimal in-memory `GameProjectData` for store tests — shaped to pass
 * `GameProjectFormat.validate` (the store's persist path serialises
 * through it, so the fixture must be a legal project).
 */
function makeProjectData(overrides: Partial<GameProjectData> = {}): GameProjectData {
  return {
    version: '1',
    id: 'test-project',
    name: 'Test Project',
    startup: { initialMapId: 'map-1' },
    maps: [{ id: 'map-1', path: './maps/map-1.json', type: 'map' }],
    spriteSets: [],
    entityLibrary: [],
    ...overrides,
  }
}

/**
 * Fake `LoadedProject` over an in-memory resource — the store only
 * touches `resource.{path,data,spriteSets,maps}`, so a structural fake
 * is enough (no filesystem, no engine load).
 */
function makeProject(data: GameProjectData, maps: MapData[] = []): LoadedProject {
  const resource = {
    path: '/tmp/project-store-spec/game-project.json',
    data,
    spriteSets: new Map(),
    maps: new Map(maps.map((mapData) => [mapData.id, { mapData }])),
    addMap(mapData: MapData) {
      this.maps.set(mapData.id, { mapData: structuredClone(mapData) })
    },
  }
  return {
    projectPath: resource.path,
    scenes: [],
    teleports: [],
    resource,
  } as unknown as LoadedProject
}

/**
 * Recording file-IO fake — nothing touches the disk.
 *
 * `behaviour` models the three ways a persist ends: it lands (`ok`), the
 * write reports failure (`fail`), or the write/serialise raises
 * (`throw`). The last one is the shape that used to escape `ProjectStore`
 * entirely on the inbound-peer path.
 */
function makeIo(behaviour: 'ok' | 'fail' | 'throw' = 'ok'): ProjectStoreIo & {
  writes: Array<{ path: string; contents: string }>
  removes: string[]
  files: Map<string, Uint8Array>
} {
  const files = new Map<string, Uint8Array>()
  const writes: Array<{ path: string; contents: string }> = []
  const removes: string[] = []
  const io = noFiles({
    exists: (path) => files.has(path),
    writeText: (path, contents) => {
      if (behaviour === 'throw') throw new Error('disk on fire')
      writes.push({ path, contents })
      return behaviour === 'ok'
    },
    writeBinary: (path, bytes) => {
      if (behaviour === 'ok') files.set(path, bytes)
      return behaviour === 'ok'
    },
    copy: () => behaviour === 'ok',
    readBinary: (path) => files.get(path) ?? null,
    readInFolder: (folder, path) => files.get(`${folder}/${path}`) ?? null,
    addInFolder: (folder, path, bytes) => {
      if (behaviour === 'ok') files.set(`${folder}/${path}`, bytes)
      return behaviour === 'ok'
    },
    remove: (path) => {
      removes.push(path)
      return behaviour === 'ok'
    },
  })
  return { ...io, writes, removes, files }
}

/** Recording collab-session fake satisfying {@link ProjectSyncSession}. */
function makeSession(): ProjectSyncSession & {
  sent: ProjectOp[]
  sentSpriteSets: SpriteSetData[]
  sentMaps: MapCreatePayload[]
  sentPictures: SkinPicturePayload[]
  sentEdits: { mapId: string; command: Command }[]
} {
  const sentPictures: SkinPicturePayload[] = []
  const sentEdits: { mapId: string; command: Command }[] = []
  const sent: ProjectOp[] = []
  const sentSpriteSets: SpriteSetData[] = []
  const sentMaps: MapCreatePayload[] = []
  return {
    sent,
    sentSpriteSets,
    sentMaps,
    sentPictures,
    sentEdits,
    sendMapEdit(mapId, command) {
      sentEdits.push({ mapId, command })
    },
    pictureTurn: 'host',
    sendProjectOp(build) {
      const op = build({ peerId: 'local-peer', seq: sent.length })
      sent.push(op)
      if (op.kind === SPRITESET_UPDATE_KIND) sentSpriteSets.push(op.payload.data)
    },
    sendSpriteSetAdd(_payload: SpriteSetAddPayload) {},
    sendMapCreate(payload: MapCreatePayload) {
      sentMaps.push(payload)
    },
    sendSkinPicture(payload: SkinPicturePayload) {
      sentPictures.push(payload)
    },
    onSkinPictureReceived: null,
    onProjectOpReceived: null,
    onSpriteSetAddReceived: null,
    onMapCreateReceived: null,
  }
}

function makeStore(data = makeProjectData(), behaviour: 'ok' | 'fail' | 'throw' = 'ok', maps: MapData[] = []) {
  const io = makeIo(behaviour)
  const toasts: string[] = []
  const store = new ProjectStore(io)
  store.on('notice', (n) => toasts.push(n.kind))
  store.setProject(makeProject(data, maps))
  return { store, io, toasts, data }
}

const npc: EntityDefinition = { id: 'npc-1', name: 'NPC', components: [] }

/** In-memory map data shaped to pass `MapFormat.validate`. */
function makeMapData(id: string, name: string, overrides: Partial<MapData> = {}): MapData {
  return {
    id,
    name,
    version: '1.0.0',
    tileWidth: 16,
    tileHeight: 16,
    columns: 20,
    rows: 14,
    spriteSets: [],
    layers: [{ id: 'layer_0', name: 'Background', visible: true, sprites: [] }],
    ...overrides,
  } as MapData
}

/** A door placement with an inline teleport definition into `targetMapId`. */
function doorInto(targetMapId: string, tileX = 1): MapData['objectPlacements'] {
  return [
    {
      id: `door-${targetMapId}-${tileX}`,
      layerId: 'layer_0',
      tileX,
      tileY: 1,
      inline: {
        id: `door-${targetMapId}`,
        name: 'Door',
        components: [{ type: 'teleport', targetMapId, targetTileX: 0, targetTileY: 0 }],
      },
    },
  ]
}

/** GLib path helpers are only real under the GJS target; node stubs `gi://`. */
const hasGLibPaths = typeof (GLib as { path_get_dirname?: unknown }).path_get_dirname === 'function'

export default async () => {
  await describe('uniqueIdFrom', async () => {
    await it('slugs the name and skips taken ids', async () => {
      expect(uniqueIdFrom('Hero', new Set())).toBe('hero')
      expect(uniqueIdFrom('Hero Two!', new Set())).toBe('hero-two')
      expect(uniqueIdFrom('Hero', new Set(['hero']))).toBe('hero-2')
      expect(uniqueIdFrom('Hero', new Set(['hero', 'hero-2', 'hero-3']))).toBe('hero-4')
    })

    await it('falls back when the name slugs to nothing', async () => {
      expect(uniqueIdFrom('!!!', new Set())).toBe('item')
      expect(uniqueIdFrom(' ', new Set(['object']), 'object')).toBe('object-2')
      expect(uniqueIdFrom('', new Set(['item', 'item-2']))).toBe('item-3')
    })
  })

  await describe('ProjectStore — an entry the file cannot take', async () => {
    const FILE = '/tmp/project-store-spec/game-project.json'
    const broken = {
      id: 'shop',
      name: 'Shop',
      components: [{ type: 'shop', stock: 'x' }],
    } as unknown as EntityDefinition
    const good: EntityDefinition = { id: 'shop', name: 'Shop', components: [{ type: 'shop', stock: [] }] }
    const saved = (io: { writes: { contents: string }[] }) => GameProjectFormat.open(io.writes.at(-1)?.contents ?? '')
    const names = (io: { writes: { contents: string }[] }) => saved(io).entityLibrary?.map((e) => e.name)

    await it('does not keep the rest from being saved', async () => {
      const { store, io, data } = makeStore()
      store.upsertEntity(broken, 'objects')
      store.upsertEntity(npc, 'objects')
      expect(names(io)).toStrictEqual(['NPC'])
      expect(data.entityLibrary).toStrictEqual([broken, npc])
    })

    await it('stays in the file as it was saved last', async () => {
      const { store, io } = makeStore()
      store.upsertEntity(good, 'objects')
      io.files.set(FILE, new TextEncoder().encode(io.writes.at(-1)?.contents))
      store.upsertEntity({ ...broken, name: 'New name' }, 'objects')
      store.upsertEntity(npc, 'objects')
      expect(saved(io).entityLibrary).toStrictEqual([good, npc])
    })

    await it('leaves a file alone that it cannot read', async () => {
      const { store, io, toasts } = makeStore()
      io.files.set(FILE, new TextEncoder().encode('{'))
      store.upsertEntity(broken, 'objects')
      expect(io.writes).toStrictEqual([])
      expect(toasts).toStrictEqual(['project-save-failed'])
    })

    await it('leaves a file alone that is there but gives no bytes', async () => {
      const { store, io, toasts } = makeStore()
      io.files.set(FILE, new Uint8Array())
      io.readBinary = () => null
      store.upsertEntity(broken, 'objects')
      store.upsertEntity(npc, 'objects')
      expect(io.writes).toStrictEqual([])
      expect(toasts).toStrictEqual(['project-save-failed'])
    })

    await it('is named once, until it changes what is wrong', async () => {
      const { store } = makeStore()
      const notices: ProjectStoreNotice[] = []
      store.on('notice', (notice) => notices.push(notice))
      store.upsertEntity(broken, 'objects')
      store.upsertEntity(npc, 'objects')
      expect(notices).toStrictEqual([{ kind: 'entity-save-failed', entityId: 'shop', name: 'Shop' }])
      expect(store.unsaved).toStrictEqual(notices[0])
      store.upsertEntity(good, 'objects')
      expect(store.unsaved).toBe(null)
      store.upsertEntity(broken, 'objects')
      expect(notices).toHaveLength(2)
    })

    await it('is taken from a peer with a newer version, unless it is no thing at all', async () => {
      const { store, io, data, toasts } = makeStore()
      const receive = (entity: unknown) =>
        store.applyRemoteProjectOp(createEntityUpsertOp({ peerId: 'peer', seq: 1, entity: entity as EntityDefinition }))
      const newer: EntityDefinition = { id: 'new', name: 'New', components: [{ type: 'of-tomorrow' }] }
      for (const entity of [npc, newer, null, { id: 'half' }]) receive(entity)
      expect(data.entityLibrary).toStrictEqual([npc, newer])
      expect(saved(io).entityLibrary).toStrictEqual([npc, newer])
      expect([store.unsaved, toasts]).toStrictEqual([null, ['of-newer-maker']])
    })

    await it('says once of a game who can do what only a newer version knows, and of all in it', async () => {
      const newer = (id: string, name: string) => ({ id, name, components: [{ type: 'of-tomorrow' }] })
      const data = { ...makeProjectData(), entityLibrary: [npc, newer('a', 'Ann'), newer('b', 'Bo')] }
      const store = new ProjectStore(makeIo())
      const notices: ProjectStoreNotice[] = []
      store.on('notice', (notice) => notices.push(notice))
      const project = makeProject(data)
      store.setProject(project)
      store.upsertEntity(newer('c', 'Cleo'), 'objects')
      store.setProject(null)
      store.setProject(project)
      expect(notices).toStrictEqual([{ kind: 'of-newer-maker', names: ['Ann', 'Bo'] }])
    })

    await it('is written and opens again when a peer sends an action of a newer version', async () => {
      const { store, io, toasts } = makeStore()
      const actions = [
        { id: 'r', type: 'repeat', times: 2, actions: [{ id: 'f', type: 'fly', height: 3 }] },
      ] as unknown as ActionData[]
      const bird: EntityDefinition = { id: 'bird', name: 'Bird', components: [{ type: 'actions', actions }] }
      const from = { peerId: 'peer', seq: 1 }
      store.applyRemoteProjectOp(createEntityUpsertOp({ ...from, entity: bird }))
      store.applyRemoteProjectOp(createRoutineUpsertOp({ ...from, routine: { id: 'song', name: 'Song', actions } }))
      store.applyRemoteProjectOp(
        createItemUpsertOp({ ...from, item: { id: 'wing', name: 'Wing', kind: 'thing', use: { actions } } }),
      )
      const file = saved(io)
      expect(file.entityLibrary).toStrictEqual([bird])
      expect(file.routines?.[0]?.actions).toStrictEqual(actions)
      expect(file.items?.[0]?.use?.actions).toStrictEqual(actions)
      expect(toasts).toStrictEqual([])
      expect(store.unsaved).toBe(null)
    })

    await it('keeps the rest when a peer sends an action that is wrong', async () => {
      const { store, io } = makeStore()
      const wrong = { ...npc, id: 'wrong', components: [{ type: 'actions', actions: [{ id: 'w', type: 'wait' }] }] }
      for (const entity of [npc, wrong]) {
        store.applyRemoteProjectOp(createEntityUpsertOp({ peerId: 'peer', seq: 1, entity }))
      }
      expect(names(io)).toStrictEqual(['NPC'])
      expect(store.unsaved?.kind).toBe('entity-save-failed')
    })
  })

  await describe('ProjectStore — saving again', async () => {
    await it('writes what the disk refused, once it takes it', async () => {
      let works = false
      const io = { ...makeIo(), writeText: () => works }
      const store = new ProjectStore(io)
      const kinds: string[] = []
      store.on('notice', ({ kind }) => kinds.push(kind))
      store.setProject(makeProject(makeProjectData()))
      store.upsertEntity(npc, 'objects')
      store.saveAgain()
      expect(kinds).toStrictEqual(['project-save-failed'])
      works = true
      store.saveAgain()
      expect(store.unsaved).toBe(null)
    })

    await it('does not write a project that is saved', async () => {
      const { store, io } = makeStore()
      store.saveAgain()
      expect(io.writes).toStrictEqual([])
    })

    await it('keeps the name when a game is left without one', async () => {
      const { store, data } = makeStore()
      const { name } = data
      expect(store.renameProject('  ')).toBe(false)
      store.applyRemoteProjectOp(createProjectMetaUpdateOp({ peerId: 'peer', seq: 1, name: '', properties: {} }))
      expect(data.name).toBe(name)
      expect(store.renameProject('Forest')).toBe(true)
      expect(data.name).toBe('Forest')
    })
  })

  await describe('ProjectStore — entity library writes', async () => {
    await it('upsertEntity appends, persists and notifies with the source', async () => {
      const { store, io, data } = makeStore()
      const sources: EntityLibraryChangeSource[] = []
      store.on('entity-library-changed', ({ source }) => sources.push(source))

      store.upsertEntity(npc, 'objects')

      expect(data.entityLibrary).toHaveLength(1)
      expect(data.entityLibrary?.[0]?.id).toBe('npc-1')
      // Persisted the project JSON to the resource path with the entity inside.
      expect(io.writes).toHaveLength(1)
      expect(io.writes[0].path).toBe('/tmp/project-store-spec/game-project.json')
      expect(GameProjectFormat.deserialize(io.writes[0].contents).entityLibrary?.[0]?.id).toBe('npc-1')
      expect(sources).toStrictEqual(['objects'])
    })

    await it('upsertEntity replaces by id (no duplicates)', async () => {
      const { store, data } = makeStore()
      store.upsertEntity(npc, 'cast')
      store.upsertEntity({ ...npc, name: 'Renamed' }, 'cast')
      expect(data.entityLibrary).toHaveLength(1)
      expect(data.entityLibrary?.[0]?.name).toBe('Renamed')
    })

    await it('upsertEntity broadcasts an entity.upsert while a session is attached', async () => {
      const { store } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)

      store.upsertEntity(npc, 'cast')

      expect(session.sent).toHaveLength(1)
      expect(session.sent[0].kind).toBe(ENTITY_UPSERT_KIND)
      expect(session.sent[0].peerId).toBe('local-peer')
    })

    await it('upsertEntity persists without broadcasting in solo editing', async () => {
      const { store, io } = makeStore()
      store.upsertEntity(npc, 'cast')
      expect(io.writes).toHaveLength(1)
    })

    await it('removeEntity drops the entity, clears the player flag and broadcasts entity.remove', async () => {
      const { store, data } = makeStore(makeProjectData({ entityLibrary: [{ ...npc }], playerActorId: 'npc-1' }))
      const session = makeSession()
      store.setCollabSession(session)

      expect(store.removeEntity('npc-1', 'cast')).toBe(true)

      expect(data.entityLibrary).toHaveLength(0)
      expect(data.playerActorId).toBe(undefined)
      expect(session.sent).toHaveLength(1)
      expect(session.sent[0].kind).toBe(ENTITY_REMOVE_KIND)
    })

    await it('removeEntity is a guarded no-op for an unknown id (no persist, no broadcast, no event)', async () => {
      const { store, io } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      let events = 0
      store.on('entity-library-changed', () => events++)

      expect(store.removeEntity('ghost', 'objects')).toBe(false)

      expect(io.writes).toHaveLength(0)
      expect(session.sent).toHaveLength(0)
      expect(events).toBe(0)
    })

    await it('setPlayerActor writes playerActorId and broadcasts player.set (null clears)', async () => {
      const { store, data } = makeStore(makeProjectData({ entityLibrary: [{ ...npc }] }))
      const session = makeSession()
      store.setCollabSession(session)

      store.setPlayerActor('npc-1', 'cast')
      expect(data.playerActorId).toBe('npc-1')
      store.setPlayerActor(null, 'cast')
      expect(data.playerActorId).toBe(undefined)

      expect(session.sent.map((op) => op.kind)).toStrictEqual([PLAYER_SET_KIND, PLAYER_SET_KIND])
    })

    await it('says who a further player is with who it was before, and once', async () => {
      const { store, data } = makeStore(makeProjectData({ entityLibrary: [{ ...npc }] }))
      const session = makeSession()
      store.setCollabSession(session)
      store.setMoreHero(3, 'npc-1', 'cast')
      store.setMoreHero(3, 'npc-1', 'cast')
      expect(data.moreHeroes).toStrictEqual(['', 'npc-1'])
      store.setMoreHero(3, null, 'cast')
      expect(data.moreHeroes).toBe(undefined)
      expect(session.sent.map(({ kind, payload }) => [kind, payload])).toStrictEqual([
        [MORE_HEROES_SET_KIND, { player: 3, entityId: 'npc-1', before: null }],
        [MORE_HEROES_SET_KIND, { player: 3, entityId: null, before: 'npc-1' }],
      ])
    })

    await it('takes who a further player is from a friend, and tells the views', async () => {
      const { store, data } = makeStore(makeProjectData({ entityLibrary: [{ ...npc }] }))
      const heard: unknown[] = []
      store.on('entity-library-changed', ({ source }) => heard.push(source))
      store.applyRemoteProjectOp(createMoreHeroesSetOp({ peerId: 'peer-b', seq: 0, player: 2, entityId: 'npc-1' }))
      expect([data.moreHeroes, heard]).toStrictEqual([['npc-1'], ['remote']])
    })

    await it('gives a further player their figure back with the Undo of its deletion', async () => {
      const { store, data } = makeStore(makeProjectData({ entityLibrary: [{ ...npc }] }))
      store.setMoreHero(2, 'npc-1', 'cast')
      store.removeEntity('npc-1', 'cast')
      expect(heroOfPlayer(data, 2)).toBe('npc-1')
      expect(resolvePlayerCharacter(data, 2)).toBe(null)
      store.upsertEntity({ ...npc }, 'cast')
      expect(data.moreHeroes).toStrictEqual(['npc-1'])
    })

    await it('an edit of the properties persists and broadcasts them with what they were', async () => {
      const { store, io, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      data.properties = { version: '1' }

      store.editProjectProperties({ author: 'someone' })

      expect(io.writes).toHaveLength(1)
      expect(session.sent).toHaveLength(1)
      const op = session.sent[0]
      expect(op.kind).toBe(PROJECT_META_UPDATE_KIND)
      if (op.kind === PROJECT_META_UPDATE_KIND) {
        expect(op.payload.properties).toStrictEqual({ version: '1', author: 'someone' })
        expect(op.payload.before).toStrictEqual({ name: data.name, properties: { version: '1' } })
      }
    })

    await it('a new description takes the old translations of it along', async () => {
      const { store, data } = makeStore()
      data.properties = { description: 'old', 'description.de': 'alt', author: 'someone' }

      store.editProjectProperties({ author: 'somebody' })
      expect(data.properties['description.de']).toBe('alt')

      store.editProjectProperties({ description: 'mine' })
      expect(data.properties).toStrictEqual({ description: 'mine', author: 'somebody' })
    })

    await it('mutations without a project are no-ops', async () => {
      const io = makeIo()
      const store = new ProjectStore(io)
      store.upsertEntity(npc, 'cast')
      store.setPlayerActor('npc-1', 'cast')
      expect(store.removeEntity('npc-1', 'cast')).toBe(false)
      expect(io.writes).toHaveLength(0)
    })
  })

  await describe('ProjectStore — game systems', async () => {
    await it('switching a system on persists, broadcasts systems.set and notifies', async () => {
      const { store, io, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      let notified = 0
      store.on('game-systems-changed', () => notified++)

      store.setGameSystemEnabled('combat-action', true)

      // Enabling pulls in what the system declares it reads, so the record
      // that lands on disk and on the wire is already closed over
      // `requires` — a peer never has to re-derive it.
      expect(data.gameSystems).toStrictEqual({
        'combat-action': { enabled: true },
        stats: { enabled: true },
        inventory: { enabled: true },
      })
      expect(io.writes).toHaveLength(1)
      expect(GameProjectFormat.deserialize(io.writes[0].contents).gameSystems?.['combat-action']).toStrictEqual({
        enabled: true,
      })
      expect(session.sent).toHaveLength(1)
      expect(session.sent[0].kind).toBe(GAME_SYSTEMS_SET_KIND)
      expect(notified).toBe(1)
    })

    await it('a setting persists and is broadcast, stays while the system is off, and goes at the default', async () => {
      const { store, io, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      store.setGameSystemEnabled('combat-action', true)
      store.setGameSystemConfig('combat-action', 'heroGetsUp', true)
      const set = { enabled: true, config: { heroGetsUp: true } }
      expect(data.gameSystems?.['combat-action']).toStrictEqual(set)
      expect(GameProjectFormat.deserialize(io.writes[1].contents).gameSystems?.['combat-action']).toStrictEqual(set)
      expect(session.sent).toHaveLength(2)
      expect(session.sent[1].kind).toBe(GAME_SYSTEMS_SET_KIND)
      store.setGameSystemEnabled('combat-action', false)
      expect(data.gameSystems?.['combat-action']).toStrictEqual({ ...set, enabled: false })
      store.setGameSystemConfig('combat-action', 'heroGetsUp', undefined)
      expect(data.gameSystems?.['combat-action']).toStrictEqual({ enabled: false })
    })

    await it('round-trips an id this build does not know', async () => {
      // A project saved by a newer editor must open here, keep the system
      // it names, and save it back — otherwise opening a file downgrades it.
      const { store, io, data } = makeStore()
      store.setGameSystemEnabled('combat-turn', true)
      expect(data.gameSystems).toStrictEqual({ 'combat-turn': { enabled: true } })
      expect(GameProjectFormat.deserialize(io.writes[0].contents).gameSystems).toStrictEqual({
        'combat-turn': { enabled: true },
      })
    })

    await it('switching off is dormant, never destructive', async () => {
      // The line this whole design turns on: disabled data is preserved
      // and inert. Nothing about the library or the entry is removed.
      const { store, data } = makeStore(makeProjectData({ entityLibrary: [{ ...npc }] }))
      store.setGameSystemEnabled('combat-action', true)
      store.setGameSystemEnabled('combat-action', false)

      expect(data.gameSystems?.['combat-action']).toStrictEqual({ enabled: false })
      // What it pulled in stays on: turning fighting off must not take the
      // hit points with it, because other things may already read them.
      expect(data.gameSystems?.stats).toStrictEqual({ enabled: true })
      expect(data.entityLibrary).toHaveLength(1)
    })

    await it('componentRegistry follows the enabled set', async () => {
      const { store } = makeStore()
      const base = Object.keys(store.componentRegistry())
      // Base systems ship on: `item` is inventory's, `stats` is stats'.
      expect(base).toContain('item')
      expect(base).toContain('stats')
      // …and a switchable system's components are absent until it is on.
      expect(base).not.toContain('weapon')

      store.setGameSystemEnabled('combat-action', true)
      const on = Object.keys(store.componentRegistry())
      expect(on).toContain('weapon')
      expect(on).toContain('hostile')

      store.setGameSystemEnabled('combat-action', false)
      expect(Object.keys(store.componentRegistry())).not.toContain('weapon')
    })

    await it('an unknown id never adds to the registry', async () => {
      const { store } = makeStore()
      const base = Object.keys(store.componentRegistry()).sort()
      store.setGameSystemEnabled('combat-turn', true)
      expect(Object.keys(store.componentRegistry()).sort()).toStrictEqual(base)
    })

    await it('applies a remote systems.set without re-broadcasting', async () => {
      const { store, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      let notified = 0
      store.on('game-systems-changed', () => notified++)

      const op = createGameSystemsSetOp({ peerId: 'peer-b', seq: 0, gameSystems: { economy: { enabled: true } } })
      store.applyRemoteProjectOp(op)
      store.applyRemoteProjectOp(op)

      expect(data.gameSystems).toStrictEqual({ economy: { enabled: true } })
      expect(session.sent).toHaveLength(0)
      expect(notified).toBe(2)
    })
  })

  await describe('ProjectStore — credits', async () => {
    const credit = { id: 'c1', role: 'art' as const, name: 'Tiles', url: 'https://example.org' }

    await it('setCredits persists, broadcasts credits.set and notifies', async () => {
      const { store, io, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      let notified = 0
      store.on('credits-changed', () => notified++)

      store.setCredits([credit])

      expect(data.credits).toStrictEqual([credit])
      expect(GameProjectFormat.deserialize(io.writes[0].contents).credits).toStrictEqual([credit])
      expect(session.sent).toHaveLength(1)
      expect(session.sent[0].kind).toBe(CREDITS_SET_KIND)
      expect(notified).toBe(1)
    })

    await it('applies a remote credits.set without re-broadcasting', async () => {
      const { store, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      const op = createCreditsSetOp({ peerId: 'peer-b', seq: 0, credits: [credit] })
      store.applyRemoteProjectOp(op)
      store.applyRemoteProjectOp(op)
      expect(data.credits).toStrictEqual([credit])
      expect(session.sent).toHaveLength(0)
    })
  })

  await describe('ProjectStore — sounds', async () => {
    const sound = { id: 's1', name: 'Step', path: 'sounds/step.ogg', kind: 'sfx' as const }

    await it('setSounds persists, broadcasts sounds.set and notifies', async () => {
      const { store, io, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      let notified = 0
      store.on('sounds-changed', () => notified++)

      store.setSounds([sound])

      expect(data.sounds).toStrictEqual([sound])
      expect(GameProjectFormat.deserialize(io.writes[0].contents).sounds).toStrictEqual([sound])
      expect(session.sent).toHaveLength(1)
      expect(session.sent[0].kind).toBe(SOUNDS_SET_KIND)
      expect(notified).toBe(1)
    })

    await it('applies a remote sounds.set without re-broadcasting', async () => {
      const { store, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      const op = createSoundsSetOp({ peerId: 'peer-b', seq: 0, sounds: [sound] })
      store.applyRemoteProjectOp(op)
      store.applyRemoteProjectOp(op)
      expect(data.sounds).toStrictEqual([sound])
      expect(session.sent.filter(({ kind }) => kind === SOUNDS_SET_KIND)).toHaveLength(0)
    })
  })

  await describe('ProjectStore — languages', async () => {
    await it('defaults to English only, then setLanguages persists, broadcasts and notifies', async () => {
      const { store, io, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      let notified = 0
      store.on('languages-changed', () => notified++)
      expect(store.languages()).toStrictEqual({ default: 'en', others: [], plain: 'en' })

      expect(store.setLanguages({ default: 'en', others: ['de'] })).toBe(true)

      expect(data.languages).toStrictEqual({ default: 'en', others: ['de'] })
      expect(GameProjectFormat.deserialize(io.writes[0].contents).languages).toStrictEqual({
        default: 'en',
        others: ['de'],
      })
      expect(session.sent[0].kind).toBe(LANGUAGES_SET_KIND)
      expect(notified).toBe(1)
    })

    await it('rejects a malformed local value without persisting or broadcasting', async () => {
      const { store, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      expect(store.setLanguages({ default: 'en', others: ['en'] })).toBe(false)
      expect(data.languages).toBe(undefined)
      expect(session.sent).toHaveLength(0)
    })

    await it('applies a remote languages.set without re-broadcasting, ignores a malformed one', async () => {
      const { store, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      store.applyRemoteProjectOp(
        createLanguagesSetOp({ peerId: 'peer-b', seq: 0, languages: { default: 'de', others: ['en'] } }),
      )
      expect(data.languages).toStrictEqual({ default: 'de', others: ['en'] })
      const bad = createLanguagesSetOp({ peerId: 'peer-b', seq: 1, languages: { default: 'de', others: ['de'] } })
      store.applyRemoteProjectOp(bad)
      expect(data.languages).toStrictEqual({ default: 'de', others: ['en'] })
      expect(session.sent).toHaveLength(0)
    })
  })

  await describe('ProjectStore — another first language', async () => {
    const english = { default: 'en', others: ['de'] }
    const german = { default: 'de', others: ['en'] }
    const sign = (text: LocalizedText): EntityDefinition => ({
      id: 'sign',
      name: 'Sign',
      components: [{ type: 'dialogue', lines: [text] }],
    })

    /** Two people in one game with a sign in English; `cross` hands each what the other sent meanwhile. */
    function two() {
      const people = [0, 1].map(() => {
        const made = makeStore({
          ...makeProjectData(),
          languages: english,
          properties: { 'gameTitle.de': 'Testprojekt' },
          entityLibrary: [sign('Hi')],
        })
        const session = makeSession()
        made.store.setCollabSession(session)
        const languages = () => made.store.languages()
        const text = () => textAt(made.data.entityLibrary?.[0], ['components', 0, 'lines', 0]) ?? ''
        const write = (locale: string, value: string) =>
          void made.store.upsertEntity(sign(withLocaleText(text(), locale, value, languages())), 'objects')
        return { ...made, session, text, write }
      })
      const seen = [0, 0]
      const cross = () => {
        const sent = people.map(({ session }, i) => session.sent.slice(seen[i]))
        people.forEach(({ store }, i) => {
          for (const op of sent[1 - i]) store.applyRemoteProjectOp(JSON.parse(JSON.stringify(op)) as ProjectOp)
        })
        people.forEach(({ session }, i) => {
          seen[i] = session.sent.length
        })
      }
      return { mine: people[0], theirs: people[1], cross }
    }

    await it('is one small operation and one for each name that changes, undone by setting the old list', async () => {
      const { mine } = two()
      expect(mine.store.setLanguages(german)).toBe(true)
      const [first, ...names] = mine.session.sent.map((op) => op.payload)
      expect(first).toStrictEqual({ languages: german, before: english, plainTextLanguage: 'en' })
      expect(names.map((payload) => (payload as { name?: string }).name)).toStrictEqual(['Testprojekt'])
      expect(mine.text()).toBe('Hi')
      expect(missingTextCount(mine.data, [], 'de')).toBe(1)
      expect(missingTextCount(mine.data, [], 'en')).toBe(0)
      mine.store.setLanguages(english)
      expect(mine.data.languages).toStrictEqual(english)
      expect(mine.store.languages().plain).toBe('en')
      expect(missingTextCount(mine.data, [], 'de')).toBe(1)
      expect(missingTextCount(mine.data, [], 'en')).toBe(0)
    })

    await it('leaves both games the same when the other person edits a text meanwhile', async () => {
      for (const [locale, value, text] of [
        ['en', 'Hey', 'Hey'],
        ['de', 'Hallo', { en: 'Hi', de: 'Hallo' }],
      ] as const) {
        const { mine, theirs, cross } = two()
        mine.store.setLanguages(german)
        theirs.write(locale, value)
        cross()
        expect(mine.text()).toStrictEqual(text)
        expect(theirs.data).toStrictEqual(mine.data)
        theirs.write('de', 'Servus')
        cross()
        expect(theirs.data).toStrictEqual(mine.data)
        expect(missingTextCount(mine.data, [], 'en') + missingTextCount(mine.data, [], 'de')).toBe(0)
      }
    })

    await it('keeps the name of the game and of a map in the language each of two people wrote', async () => {
      const { mine, theirs, cross } = two()
      expect(mine.store.maps.setMapName('map-1', { en: 'Mill', de: 'Mühle' })).toBe(true)
      cross()
      expect(mine.store.setGameName({ en: 'Test Project', de: 'Der Schatz' })).toBe(true)
      expect(theirs.store.setGameName({ en: 'The treasure', de: 'Testprojekt' })).toBe(true)
      mine.store.maps.setMapName('map-1', { en: 'Mill', de: 'Alte Mühle' })
      theirs.store.maps.setMapName('map-1', { en: 'Tower', de: 'Mühle' })
      cross()
      expect(theirs.data).toStrictEqual(mine.data)
      expect(projectTexts(mine.data).slice(0, 2)).toStrictEqual([
        { en: 'The treasure', de: 'Der Schatz' },
        { en: 'Tower', de: 'Alte Mühle' },
      ])
    })

    await it('takes a typed name for the first language and keeps the other one', async () => {
      const { mine, theirs, cross } = two()
      mine.store.upsertEntity({ id: 'ann', name: 'Baker', components: [{ type: 'movement' }] }, 'objects')
      mine.store.maps.setMapName('map-1', { en: 'Mill', de: 'Mühle' })
      mine.store.setLanguages(german)
      const ann = mine.store.findEntity('ann')
      if (ann) mine.store.upsertEntity({ ...ann, name: 'Bäcker' }, 'objects')
      mine.store.maps.renameMap('map-1', 'Alte Mühle')
      mine.store.renameProject('Der Schatz')
      cross()
      expect(theirs.data).toStrictEqual(mine.data)
      const names = textPlaces(theirs.data, []).filter(({ isName }) => isName)
      expect(names.map(({ text }) => text)).toStrictEqual([
        { en: 'Test Project', de: 'Der Schatz' },
        { en: 'Mill', de: 'Alte Mühle' },
        { en: 'Baker', de: 'Bäcker' },
      ])
      expect(theirs.store.findEntity('ann')?.name).toBe('Bäcker')
    })

    await it('names a new item in the first language', async () => {
      const { mine } = two()
      mine.store.setLanguages(german)
      const id = mine.store.createItem('Seil')
      expect(mine.store.items().find((item) => item.id === id)?.name).toStrictEqual({ de: 'Seil' })
    })

    await it('makes a new item as somebody saw it, and a weapon where one is asked for', async () => {
      const { mine, theirs, cross } = two()
      const picture = { spriteSetId: 'town', spriteId: 4 }
      const id = mine.store.createItem('Axe', { picture, isWeapon: true })
      cross()
      const made = theirs.store.items().find((item) => item.id === id)
      expect([made?.kind, made?.slot, made?.modifiers, made?.icon]).toStrictEqual([
        'gear',
        'hand',
        { attack: 1 },
        picture,
      ])
      const rope = mine.store.createItem('Rope', {})
      const plain = mine.store.items().find((item) => item.id === rope)
      expect([plain?.kind, plain?.icon]).toStrictEqual(['thing', undefined])
    })

    await it('makes a new item for a place on somebody, and one for the hand makes nobody stronger', async () => {
      const { mine } = two()
      const made = (['hand', 'head'] as const).map((slot) => mine.store.createItem(slot, { slot, isWeapon: true }))
      const seen = mine.store.items().filter(({ id }) => made.includes(id))
      expect(seen.map(({ kind, slot, modifiers }) => [kind, slot, modifiers])).toStrictEqual([
        ['gear', 'hand', undefined],
        ['gear', 'head', undefined],
      ])
    })
  })

  await describe('ProjectStore — a picture for the windows', async () => {
    if (!hasGLibPaths) {
      await it.skip('needs GLib paths (GJS): store, send and refuse a picture')
      return
    }
    const PNG = GLib.base64_decode(
      'iVBORw0KGgoAAAANSUhEUgAAAJAAAAAoCAYAAAAR33OgAAAAZElEQVR42u3SMREAAAjEMEQgAk349wEefs4QA71Wzx6kSgQMhIEwEAYCA2EgDISBwEAYCANhIDAQBsJAGAgMhIEwEAbCQGAgDISBMBAYCANhIAwEBsJAGAgDgYEwEAbCQBgIUg+exZqOLcQB+gAAAABJRU5ErkJggg==',
    )
    const OTHER = GLib.base64_decode(
      'iVBORw0KGgoAAAANSUhEUgAAAJAAAAAoCAYAAAAR33OgAAAAZElEQVR42u3SMREAAAjEMEQgAk349wEefs4QA73WTh+kSgQMhIEwEAYCA2EgDISBwEAYCANhIDAQBsJAGAgMhIEwEAbCQGAgDISBMBAYCANhIAwEBsJAGAgDgYEwEAbCQBgIUg/teZqOjpO8WQAAAABJRU5ErkJggg==',
    )
    const DIR = '/tmp/project-store-spec/'

    await it('copies it in, draws from it, and Undo brings the look before it back', async () => {
      const { store, io, data } = makeStore(makeProjectData({ ui: { skin: { base: 'wood', tint: '#3584e4' } } }))
      const image = store.addSkinPicture(PNG)
      if (!image) throw new Error('not stored')
      expect(/^ui\/skin-[0-9a-f]{16}\.png$/.test(image.path)).toBe(true)
      expect(io.files.get(DIR + image.path)).toStrictEqual(PNG)
      expect(io.writes).toHaveLength(0)

      const undos: UndoOffer[] = []
      editSkin(
        store,
        (skin) => withPicture(skin, image),
        (offer) => undos.push(offer),
      )
      expect(data.ui?.skin).toStrictEqual({ base: 'wood', image } as never)
      undos[0].undo()
      expect(data.ui?.skin).toStrictEqual({ base: 'wood', tint: '#3584e4' } as never)
      expect(io.files.size).toBe(1)
      // The same picture again is the same file, another one is another.
      expect(store.addSkinPicture(PNG)).toStrictEqual(image)
      expect(store.addSkinPicture(OTHER)?.path === image.path).toBe(false)
    })

    await it('says so when it cannot be stored, and changes nothing', async () => {
      const { store, data, toasts } = makeStore(makeProjectData(), 'fail')
      expect(store.addSkinPicture(PNG)).toBeNull()
      expect(data.ui).toBe(undefined)
      expect(toasts).toStrictEqual(['image-copy-failed'])
    })

    await it('reaches a peer ahead of the look, again when Undo brings it back', async () => {
      const mine = makeStore()
      const peer = makeStore()
      const session = makeSession()
      mine.store.setCollabSession(session)
      const image = mine.store.addSkinPicture(PNG)
      if (!image) throw new Error('not stored')
      mine.store.setUi({ section: 'skin', value: { base: 'plain', image } })
      mine.store.setUi({ section: 'skin', value: { base: 'plain', image, insets: 4 } })
      expect(session.sentPictures.map(({ path }) => path)).toStrictEqual([image.path])

      peer.store.applyRemoteSkinPicture(session.sentPictures[0])
      for (const op of session.sent) peer.store.applyRemoteProjectOp(op)
      expect(peer.data.ui).toStrictEqual(mine.data.ui as never)
      expect(peer.io.files.get(DIR + image.path)).toStrictEqual(PNG)

      mine.store.setUi({ section: 'skin', value: { base: 'night' } })
      mine.store.setUi({ section: 'skin', value: { base: 'plain', image } })
      expect(session.sentPictures).toHaveLength(2)
    })

    await it('sends no other file a project names as its picture', async () => {
      const { store, io } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      io.files.set(`${DIR}notes.txt`, PNG)
      io.files.set(`${DIR}ui/notes.png`, new Uint8Array([1, 2, 3]))
      for (const path of ['notes.txt', 'ui/notes.png']) {
        store.setUi({ section: 'skin', value: { base: 'plain', image: { id: 'notes', type: 'image', path } } })
      }
      expect(session.sentPictures).toHaveLength(0)
      expect(session.sent).toHaveLength(2)
    })

    await it('takes nothing malformed from a peer, and nothing over another file', async () => {
      const { store, io, data } = makeStore()
      const good = GLib.base64_encode(PNG)
      const send = (payload: unknown) => store.applyRemoteSkinPicture(payload as SkinPicturePayload)
      send(null)
      send({ path: 'ui/a.png', imageBase64: 'AAAA' })
      send({ path: 'ui/a.png', imageBase64: 7 })
      send({ path: '../a.png', imageBase64: good })
      send({ path: 'game-project.json', imageBase64: good })
      send({ imageBase64: good })
      expect(io.files.size).toBe(0)
      send({ path: 'ui/a.png', imageBase64: good })
      send({ path: 'ui/a.png', imageBase64: GLib.base64_encode(OTHER) })
      expect([...io.files]).toStrictEqual([[`${DIR}ui/a.png`, PNG]])
      expect(data.ui).toBe(undefined)
    })
  })

  await describe('ProjectStore — a sheet that somebody adds', async () => {
    if (!hasGLibPaths) {
      await it.skip('needs GLib paths (GJS): a sheet from a peer')
      return
    }

    const sheet = (id: string) =>
      ({
        id,
        name: 'Plum',
        version: '1.0.0',
        image: { id: 'main', type: 'image', path: 'https://a.example/plum.png' },
        rows: 1,
        columns: 1,
        spriteWidth: 16,
        spriteHeight: 16,
        sprites: [{ id: 0, col: 0, row: 0 }],
      }) as unknown as SpriteSetAddPayload['data']
    const noPicture = GLib.base64_encode(new TextEncoder().encode('#!/bin/sh'))

    await it('is there without its picture when that is none, and the person is told', async () => {
      const { store, io, data, toasts } = makeStore()
      store.comingSheets.receive({ data: sheet('plum'), imageBase64: noPicture })
      expect(io.files.size).toBe(0)
      expect(toasts).toStrictEqual(['files-left-out'])
      expect(data.spriteSets.map(({ id }) => id)).toStrictEqual(['plum'])
      const descriptor = io.writes.find(({ path }) => path.endsWith('plum.json'))
      expect(JSON.parse(descriptor?.contents ?? '{}').image.path).toBe('plum.png')
    })

    await it('is refused when its id reads as an address on the web', async () => {
      const { store, io, data } = makeStore()
      store.comingSheets.receive({ data: sheet('http:a.example?plum'), imageBase64: noPicture })
      expect(data.spriteSets).toHaveLength(0)
      expect(io.writes).toHaveLength(0)
    })
  })

  // What the exchange itself does is in file-exchange.spec.ts.
  await describe('ProjectStore — the sounds of two people', async () => {
    if (!hasGLibPaths) {
      await it.skip('needs GLib paths (GJS): give and get the files of a game')
      return
    }
    const DIR = '/tmp/project-store-spec/'
    const wav = (letter: string) => new TextEncoder().encode(`RIFF....WAVE${letter}`)
    const bank = (...names: string[]) =>
      names.map((id) => ({ id, name: id.toUpperCase(), kind: 'sfx' as const, path: `sounds/${id}.wav` }))

    /** Two editors with a line between them. `older` ones do not know the two operations. */
    function pair(host: Partial<GameProjectData>, { older = [] as string[] } = {}) {
      const make = (name: string, data: GameProjectData, isGuest: boolean) => {
        const editor = makeStore(data)
        const notices: ProjectStoreNotice[] = []
        editor.store.on('notice', (notice) => notices.push(notice))
        const session = { ...makeSession(), isGuest, pictureTurn: isGuest ? ('guest' as const) : ('host' as const) }
        return { ...editor, name, notices, session, seen: [] as string[] }
      }
      const mia = make('mia', makeProjectData(host), false)
      const tom = make('tom', makeProjectData(JSON.parse(JSON.stringify(host))), true)
      const carry = () => {
        while (mia.session.sent.length + tom.session.sent.length > 0) {
          for (const [from, to] of [
            [mia, tom],
            [tom, mia],
          ]) {
            const op = from.session.sent.shift()
            if (!op) continue
            to.seen.push(op.kind)
            if (older.includes(to.name) && op.kind.startsWith('__project/file.')) continue
            to.store.applyRemoteProjectOp(JSON.parse(JSON.stringify(op)))
          }
        }
      }
      const join = () => {
        mia.store.setCollabSession(mia.session)
        tom.store.setCollabSession(tom.session)
        carry()
      }
      return { mia, tom, carry, join }
    }

    await it('the guest gets the files the game names, once it is open', async () => {
      const { mia, tom, join } = pair({
        sounds: [{ ...bank('dog')[0], licenseFile: 'sounds/dog.txt' }],
        startup: { initialMapId: 'map-1', title: { image: { id: 't', type: 'image', path: 'ui/title.png' } } },
      } as Partial<GameProjectData>)
      const title = GLib.base64_decode(
        'iVBORw0KGgoAAAANSUhEUgAAAJAAAAAoCAYAAAAR33OgAAAAZElEQVR42u3SMREAAAjEMEQgAk349wEefs4QA71Wzx6kSgQMhIEwEAYCA2EgDISBwEAYCANhIDAQBsJAGAgMhIEwEAbCQGAgDISBMBAYCANhIAwEBsJAGAgDgYEwEAbCQBgIUg+exZqOLcQB+gAAAABJRU5ErkJggg==',
      )
      mia.io.files.set(`${DIR}sounds/dog.wav`, wav('dog')).set(`${DIR}ui/title.png`, title)
      mia.io.files.set(`${DIR}sounds/dog.txt`, new TextEncoder().encode('CC0')).set(`${DIR}diary.txt`, wav('secret'))
      join()
      expect(Object.fromEntries(tom.io.files)).toStrictEqual({
        [`${DIR}sounds/dog.wav`]: wav('dog'),
        [`${DIR}sounds/dog.txt`]: new TextEncoder().encode('CC0'),
        [`${DIR}ui/title.png`]: title,
      })
      expect(tom.notices).toHaveLength(0)
    })

    await it('a picture for the title page goes along, from either side, and can be taken away', async () => {
      const { mia, tom, join, carry } = pair({})
      join()
      const png = GLib.base64_decode(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      )
      for (const [from, to] of [
        [mia, tom],
        [tom, mia],
      ]) {
        const image = from.store.addTitlePicture('Castle', png)!
        expect(from.store.setTitle({ image })).toBe(true)
        expect(from.store.setTitle({ image })).toBe(false)
        carry()
        expect(to.data.startup?.title).toStrictEqual({ image })
        expect(to.io.files.get(`${DIR}${image.path}`)).toStrictEqual(png)
        from.store.setTitle(null)
        carry()
        expect('title' in (to.data.startup ?? {})).toBe(false)
      }
      // One switches the page off while the other gives it a picture: both hold.
      const image = mia.store.addTitlePicture('Castle', png)!
      mia.store.setTitle({ image })
      tom.store.setTitle({ skip: true })
      carry()
      for (const { data } of [mia, tom]) expect(data.startup?.title).toStrictEqual({ skip: true, image })
    })

    await it('a title picture of the friend that is a file of ours is not taken over', async () => {
      const { mia, tom, join, carry } = pair({})
      join()
      mia.io.files.set(`${DIR}diary.png`, wav('diary'))
      tom.store.setTitle({ skip: true, image: { id: 'd', type: 'image', path: 'diary.png' } })
      carry()
      expect(mia.data.startup?.title).toStrictEqual({ skip: true })
    })

    await it('nobody asks for anything when the game has no files of its own', async () => {
      const { mia, tom, join } = pair({ sounds: [{ id: 's', name: 'S', kind: 'sfx', path: 'builtin:step' }] })
      join()
      expect([...mia.seen, ...tom.seen]).toHaveLength(0)
    })

    await it('one that does not come is named to the guest once, and the host is not bothered', async () => {
      const { mia, tom, join, carry } = pair({ sounds: bank('dog', 'cat') })
      mia.io.files.set(`${DIR}sounds/cat.wav`, wav('cat'))
      join()
      expect(tom.notices).toStrictEqual([{ kind: 'files-left-out', names: ['DOG'] }])
      mia.store.setSounds(bank('dog'))
      carry()
      expect(tom.notices).toHaveLength(1)
      expect(mia.notices).toHaveLength(0)
    })

    await it('one added, taken out, put back and replaced goes along, from either side', async () => {
      const { mia, tom, join, carry } = pair({})
      join()
      for (const [from, to, letter] of [
        [mia, tom, 'a'],
        [tom, mia, 'b'],
      ] as const) {
        const [sound] = bank(letter)
        from.io.files.set(`${DIR}${sound.path}`, wav(letter))
        from.store.setSounds([sound])
        carry()
        expect(to.io.files.get(`${DIR}${sound.path}`)).toStrictEqual(wav(letter))

        from.store.setSounds([])
        carry()
        expect(to.data.sounds ?? []).toStrictEqual([])
        const asked = from.seen.length
        from.store.setSounds([sound])
        carry()
        expect(to.data.sounds).toStrictEqual([sound])
        // Its file never went away.
        expect(from.seen.length).toBe(asked)

        const other = { ...sound, path: `sounds/${letter}-new.wav` }
        from.io.files.set(`${DIR}${other.path}`, wav('new'))
        from.store.setSounds([other])
        carry()
        expect(to.data.sounds).toStrictEqual([other])
        expect(to.io.files.get(`${DIR}${other.path}`)).toStrictEqual(wav('new'))
      }
    })

    await it('an Undo brings a sound to somebody who joined after it was taken out', async () => {
      const { mia, tom, join, carry } = pair({})
      mia.io.files.set(`${DIR}sounds/dog.wav`, wav('dog'))
      join()
      expect(tom.io.files.size).toBe(0)
      mia.store.setSounds(bank('dog'))
      carry()
      expect(tom.io.files.get(`${DIR}sounds/dog.wav`)).toStrictEqual(wav('dog'))
    })

    await it('somebody who left while a sound was on its way gets it when they come back', async () => {
      const { mia, tom, join, carry } = pair({ sounds: bank('dog') })
      mia.io.files.set(`${DIR}sounds/dog.wav`, wav('dog'))
      mia.store.setCollabSession(mia.session)
      tom.store.setCollabSession(tom.session)
      tom.store.setCollabSession(null)
      carry()
      expect(tom.io.files.size).toBe(0)
      join()
      expect(tom.io.files.get(`${DIR}sounds/dog.wav`)).toStrictEqual(wav('dog'))
    })

    await it('a file here that only the other side names is not given to them, also not later', async () => {
      const { mia, tom, join, carry } = pair({ sounds: bank('dog') })
      mia.io.files.set(`${DIR}sounds/dog.wav`, wav('dog')).set(`${DIR}sounds/diary.wav`, wav('diary'))
      mia.io.files.set(`${DIR}sounds/diary.txt`, new TextEncoder().encode('Dear diary'))
      join()
      const [dog, diary] = bank('dog', 'diary')
      tom.store.setSounds([{ ...dog, licenseFile: 'sounds/diary.txt' }, diary])
      tom.session.sent.push(createFileWantedOp({ peerId: 'tom', seq: 9, path: 'sounds/diary.wav', from: 0 }))
      carry()
      expect(mia.data.sounds).toStrictEqual([dog])

      // Mia closes the game and opens it again.
      mia.store.setProject(makeProject(mia.data))
      tom.store.setCollabSession(null)
      tom.io.files.clear()
      join()
      expect([...tom.io.files.keys()]).toStrictEqual([`${DIR}sounds/dog.wav`])
    })

    await it('a sound that both have is taken over, though the host no longer named it', async () => {
      const { mia, tom, join, carry } = pair({})
      join()
      tom.io.files.set('/home/tom/dog.wav', wav('dog'))
      tom.store.addSound('sfx', 'dog.wav', wav('dog'))
      const path = tom.store.sounds()[0].path
      // Left in Mia's folder from before.
      mia.io.files.set(DIR + path, wav('dog'))
      carry()
      expect(mia.data.sounds).toStrictEqual(tom.data.sounds)

      tom.store.setCollabSession(null)
      tom.io.files.clear()
      join()
      expect(tom.io.files.get(DIR + path)).toStrictEqual(wav('dog'))
    })

    await it('a mark that does not fit the file that lies here gives no right to it', async () => {
      const { mia, tom, join, carry } = pair({})
      join()
      const path = 'sounds/dog-0123456789abcdef.wav'
      mia.io.files.set(DIR + path, wav('diary'))
      tom.store.setSounds([{ ...bank('dog')[0], path }])
      carry()
      expect(mia.data.sounds ?? []).toHaveLength(0)
    })

    await it('nor when a sheet of the other side names it as its licence', async () => {
      const { mia, tom } = pair({})
      mia.io.files.set(`${DIR}spritesets/diary.txt`, new TextEncoder().encode('Dear diary'))
      mia.store.setCollabSession(mia.session)
      mia.store.comingSheets.receive({
        data: {
          id: 'plum',
          name: 'Plum',
          version: '1.0.0',
          image: { id: 'plum', type: 'image', path: 'plum.png' },
          rows: 1,
          columns: 1,
          spriteWidth: 16,
          spriteHeight: 16,
          sprites: [{ id: 0, col: 0, row: 0 }],
          properties: { licenseFile: 'diary.txt', author: 'Tom' },
        } as unknown as SpriteSetAddPayload['data'],
        imageBase64: '',
      })
      const descriptor = mia.io.writes.find(({ path }) => path.endsWith('plum.json'))
      expect(JSON.parse(descriptor?.contents ?? '{}').properties).toStrictEqual({ author: 'Tom' })
      expect(tom.io.files.size).toBe(0)
    })

    await it('a file that came from the other side is given to them again', async () => {
      const { mia, tom, join, carry } = pair({})
      join()
      tom.io.files.set(`${DIR}sounds/dog.wav`, wav('dog'))
      tom.store.setSounds(bank('dog'))
      carry()
      tom.store.setCollabSession(null)
      tom.io.files.clear()
      join()
      expect(tom.io.files.get(`${DIR}sounds/dog.wav`)).toStrictEqual(wav('dog'))
      expect(mia.notices).toHaveLength(0)
    })

    await it('an older app on either side stays silent, and the rest goes on', async () => {
      for (const older of ['mia', 'tom']) {
        const { mia, tom, join, carry } = pair({ sounds: bank('dog') }, { older: [older] })
        mia.io.files.set(`${DIR}sounds/dog.wav`, wav('dog'))
        join()
        expect(tom.io.files.size).toBe(0)
        mia.store.upsertEntity(npc, 'cast')
        carry()
        expect(tom.data.entityLibrary).toStrictEqual([npc])
        expect(tom.notices).toHaveLength(0)
      }
    })

    await it('two sounds of the same name never share a file', async () => {
      const { mia, tom, join, carry } = pair({})
      join()
      const first = mia.store.addSound('sfx', 'dog.wav', wav('small'))
      carry()
      mia.store.setSounds([])
      carry()
      tom.store.addSound('sfx', 'dog.wav', wav('large'))
      carry()
      const path = mia.store.sounds()[0].path
      expect(first?.startsWith('dog-')).toBe(true)
      expect(mia.io.files.get(DIR + path)).toStrictEqual(wav('large'))
      expect([...mia.io.files.values()].filter((file) => file.length === wav('small').length)).toHaveLength(2)
    })

    await it('a sound one records reaches the other, and asks for no line in the credits', async () => {
      for (const isFirst of [true, false]) {
        const { mia, tom, join, carry } = pair({})
        if (isFirst) join()
        const id = mia.store.addSound('sfx', 'recording.wav', wav('woof'), 'Bello')
        if (isFirst) carry()
        // Who joins later gets the game as it is, and asks for its files.
        else tom.data.sounds = JSON.parse(JSON.stringify(mia.data.sounds))
        if (!isFirst) join()
        const [sound] = tom.store.sounds()
        expect([sound.id, sound.name]).toStrictEqual([id, 'Bello'])
        expect(tom.io.files.get(DIR + sound.path)).toStrictEqual(wav('woof'))
        expect([mia.store.credits(), tom.store.credits()]).toStrictEqual([[], []])
      }
    })

    await it('two sounds added at the same moment are both there, on both sides', async () => {
      const { mia, tom, join, carry } = pair({})
      join()
      mia.store.addSound('sfx', 'recording.wav', wav('woof'), 'My sound 1')
      tom.store.addSound('sfx', 'recording.wav', wav('miaow'), 'My sound 1')
      carry()
      expect(mia.store.sounds()).toHaveLength(2)
      const byId = (sounds: readonly SoundEntry[]) => [...sounds].sort((a, b) => (a.id < b.id ? -1 : 1))
      expect(byId(tom.store.sounds())).toStrictEqual(byId(mia.store.sounds()))
      for (const { path } of mia.store.sounds()) {
        expect(tom.io.files.get(DIR + path)).toStrictEqual(mia.io.files.get(DIR + path))
        expect(mia.io.files.has(DIR + path)).toBe(true)
      }
    })

    await it('a sound one deletes while the other chooses it stays on both sides', async () => {
      for (const isHost of [true, false]) {
        const { mia, tom, join, carry } = pair({})
        join()
        const id = mia.store.addSound('sfx', 'recording.wav', wav('woof'), 'Bello')
        carry()
        const [deletes, chooses] = isHost ? [mia, tom] : [tom, mia]
        const host = { reportSoundRemoved: () => {} }
        expect(removeSoundWithUndo(deletes.store, host, id!, 'en')).toBe(true)
        chooses.store.setGameSystemConfig('audio', 'hit', id)
        carry()
        expect([mia, tom].map(({ store }) => store.sounds().map((sound) => sound.id))).toStrictEqual([[id], [id]])
        expect(chooses.notices).toStrictEqual([{ kind: 'sheet-kept', name: 'Bello' }])
        // One that nobody plays is gone for both, and its file is kept for an Undo.
        chooses.store.setGameSystemConfig('audio', 'hit', undefined)
        carry()
        expect(removeSoundWithUndo(deletes.store, host, id!, 'en')).toBe(true)
        carry()
        expect([mia.store.sounds(), tom.store.sounds()]).toStrictEqual([[], []])
      }
    })
  })

  await describe('ProjectStore — ui', async () => {
    const edit: UiSetPayload = { section: 'skin', value: { base: 'plain', tint: '#336699' } }

    await it('setUi persists, broadcasts ui.set and hands the edit on', async () => {
      const { store, io, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      const seen: UiSetPayload[] = []
      store.on('ui-changed', (payload) => seen.push(payload))

      expect(store.setUi(edit)).toBe(true)

      expect(data.ui).toStrictEqual({ skin: edit.value } as never)
      expect(GameProjectFormat.deserialize(io.writes[0].contents).ui).toStrictEqual({ skin: edit.value } as never)
      expect(session.sent).toHaveLength(1)
      expect(session.sent[0].kind).toBe(UI_SET_KIND)
      expect((session.sent[0] as UiSetOp).payload).toStrictEqual({ ...edit, before: null } as never)
      expect(seen).toStrictEqual([edit])
    })

    await it('takes a tap on the Look page to a peer and back again with Undo', async () => {
      const mine = makeStore(makeProjectData({ ui: { skin: { base: 'paper', tint: '#123456' } } }))
      const peer = makeStore(makeProjectData({ ui: { skin: { base: 'paper', tint: '#123456' } } }))
      const session = makeSession()
      mine.store.setCollabSession(session)
      const undos: UndoOffer[] = []
      const tap = (change: Parameters<typeof editSkin>[1]) => editSkin(mine.store, change, (offer) => undos.push(offer))
      const shown = () => {
        for (const op of session.sent.splice(0)) peer.store.applyRemoteProjectOp(op)
        expect(peer.data.ui).toStrictEqual(mine.data.ui as never)
        const { base, tint } = lookChoices(mine.data.ui?.skin)
        return [base.kind === 'built-in' ? base.id : base.kind, tint.kind]
      }

      tap((skin) => withSkin(skin, 'night'))
      expect(shown()).toStrictEqual(['night', 'own'])
      tap((skin) => withTint(skin, LOOK_TINTS[0].colour))
      expect(shown()).toStrictEqual(['night', 'offered'])
      tap((skin) => withSkin(skin, 'night'))
      expect(undos).toHaveLength(2)
      undos[1].undo()
      expect(shown()).toStrictEqual(['night', 'own'])
    })

    await it('leaves no look behind when the first one is undone', async () => {
      const { store, data } = makeStore()
      editSkin(
        store,
        (skin) => withSkin(skin, 'wood'),
        ({ undo }) => {
          expect(data.ui).toStrictEqual({ skin: { base: 'wood' } } as never)
          undo()
        },
      )
      expect(data.ui).toBe(undefined)
    })

    await it('rejects a malformed local value without persisting or broadcasting', async () => {
      const { store, io, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      expect(store.setUi({ section: 'skin', value: { base: 'plain', tint: 'red' } })).toBe(false)
      expect(data.ui).toBe(undefined)
      expect(io.writes).toHaveLength(0)
      expect(session.sent).toHaveLength(0)
    })

    await it('applies a remote ui.set without re-broadcasting, ignores an unknown section', async () => {
      const { store, io, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      const seen: UiSetPayload[] = []
      store.on('ui-changed', (payload) => seen.push(payload))
      const op = createUiSetOp({ peerId: 'peer-b', seq: 0, ...edit })
      store.applyRemoteProjectOp(op)
      store.applyRemoteProjectOp({
        ...op,
        seq: 1,
        payload: { section: 'of-tomorrow', value: {} },
      } as unknown as UiSetOp)
      expect(data.ui).toStrictEqual({ skin: edit.value } as never)
      expect(io.writes).toHaveLength(1)
      expect(seen).toStrictEqual([edit])
      expect(session.sent).toHaveLength(0)
    })
  })

  await describe('ProjectStore — remote-op application', async () => {
    const remoteUpsert = (entity: EntityDefinition) => createEntityUpsertOp({ peerId: 'peer-b', seq: 0, entity })

    await it('registers itself as the session sinks (single applier)', async () => {
      const { store, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)

      // The transport feeds inbound ops through the sink the store registered.
      session.onProjectOpReceived?.(remoteUpsert(npc))

      expect(data.entityLibrary).toHaveLength(1)
    })

    await it('defers sink registration until a project is present (joiner attach order)', async () => {
      // Joiner: setCollabSession runs (state-changed) BEFORE the sandbox
      // project finishes loading (setProject). Until a project is present
      // the store must NOT register the sinks, so the session keeps
      // buffering inbound ops instead of feeding a project-less applier.
      const io = makeIo()
      const store = new ProjectStore(io)
      const session = makeSession()

      store.setCollabSession(session)
      expect(session.onProjectOpReceived).toBe(null)

      // Project arrives → sinks register (which drains the session buffer).
      store.setProject(makeProject(makeProjectData()))
      expect(session.onProjectOpReceived).not.toBe(null)

      session.onProjectOpReceived?.(remoteUpsert(npc))
      expect(store.data?.entityLibrary).toHaveLength(1)
    })

    await it('applies entity.upsert idempotently and never re-broadcasts', async () => {
      const { store, io, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      const sources: EntityLibraryChangeSource[] = []
      store.on('entity-library-changed', ({ source }) => sources.push(source))

      const op = remoteUpsert(npc)
      store.applyRemoteProjectOp(op)
      store.applyRemoteProjectOp(op)

      expect(data.entityLibrary).toHaveLength(1)
      // Applying an inbound op must NOT loop back to peers…
      expect(session.sent).toHaveLength(0)
      // …but it persists locally and notifies the lenses as 'remote'.
      expect(io.writes).toHaveLength(2)
      expect(sources).toStrictEqual(['remote', 'remote'])
    })

    await it('applies entity.remove + player.set idempotently', async () => {
      const { store, data } = makeStore(makeProjectData({ entityLibrary: [{ ...npc }] }))

      store.applyRemoteProjectOp(createPlayerSetOp({ peerId: 'peer-b', seq: 0, playerActorId: 'npc-1' }))
      expect(data.playerActorId).toBe('npc-1')

      const remove = createEntityRemoveOp({ peerId: 'peer-b', seq: 1, entityId: 'npc-1' })
      store.applyRemoteProjectOp(remove)
      store.applyRemoteProjectOp(remove)

      expect(data.entityLibrary).toHaveLength(0)
      expect(data.playerActorId).toBe(undefined)
    })

    await it('emits project-meta-changed for an inbound meta.update', async () => {
      const { store, data } = makeStore()
      let metaEvents = 0
      store.on('project-meta-changed', () => metaEvents++)

      store.applyRemoteProjectOp({
        kind: PROJECT_META_UPDATE_KIND,
        payload: { name: 'Peer Name', properties: { author: 'peer' } },
        peerId: 'peer-b',
        seq: 0,
      })

      expect(data.name).toBe('Peer Name')
      expect(data.properties?.author).toBe('peer')
      expect(metaEvents).toBe(1)
    })

    await it('ignores ops while no project is open', async () => {
      const io = makeIo()
      const store = new ProjectStore(io)
      store.applyRemoteProjectOp(remoteUpsert(npc))
      expect(io.writes).toHaveLength(0)
    })

    await it('ignores an unrecognised __project/* kind (forward compat)', async () => {
      const { store, io } = makeStore()
      let events = 0
      store.on('entity-library-changed', () => events++)

      store.applyRemoteProjectOp({
        kind: '__project/future.thing',
        payload: {},
        peerId: 'peer-b',
        seq: 0,
      } as unknown as ProjectOp)

      expect(io.writes).toHaveLength(0)
      expect(events).toBe(0)
    })
  })

  await describe('ProjectStore — sprite-set list', async () => {
    const refs = () => [
      { id: 'a', path: './spritesets/a.json', type: 'spriteset' as const, firstGid: 1 },
      { id: 'b', path: './spritesets/b.json', type: 'spriteset' as const, firstGid: 5 },
    ]

    await it('reorderSpriteSets rewrites the order, persists and notifies list-wide', async () => {
      const { store, io, data } = makeStore(makeProjectData({ spriteSets: refs() }))
      const session = makeSession()
      store.setCollabSession(session)
      const events: Array<{ spriteSetId?: string }> = []
      store.on('sprite-sets-changed', (e) => events.push(e))

      store.reorderSpriteSets(['b', 'a'])

      expect(data.spriteSets.map((r) => r.id)).toStrictEqual(['b', 'a'])
      expect(io.writes).toHaveLength(1)
      // No `spriteSetId`: the LIST changed, not a set.
      expect(events).toStrictEqual([{}])
      // Order is local + cosmetic — deliberately never broadcast.
      expect(session.sent).toHaveLength(0)
    })

    await it('reorderSpriteSets is a no-op when the order is already current', async () => {
      const { store, io } = makeStore(makeProjectData({ spriteSets: refs() }))
      let events = 0
      store.on('sprite-sets-changed', () => events++)

      store.reorderSpriteSets(['a', 'b'])

      expect(io.writes).toHaveLength(0)
      expect(events).toBe(0)
    })

    await it('mutateSpriteSetData reports false for an unknown set without writing', async () => {
      const { store, io } = makeStore()
      expect(store.sheets.mutateSpriteSetData('ghost', () => {})).toBe(false)
      expect(io.writes).toHaveLength(0)
    })
  })

  // ────────────────────────────────────────────────────────────
  // Sprite-set DESCRIPTOR writes (`spritesets/<id>.json`)
  //
  // These paths all go through the store's one write-then-commit step.
  // The invariant they share: a write that did not land changes NOTHING
  // observable — not the in-memory descriptor, not the collab wire, not
  // a change event. Add every new descriptor write path to
  // `descriptorWritePaths` below; that table is what makes a hand-rolled
  // persist in a new method visible instead of silently drifting.
  // ────────────────────────────────────────────────────────────

  const spriteSetData = (overrides: Partial<Record<string, unknown>> = {}) =>
    ({
      version: '1.0.0',
      id: 'tiles',
      name: 'Tiles',
      image: { id: 'main', type: 'image', path: 'tiles.png' },
      spriteWidth: 16,
      spriteHeight: 16,
      columns: 2,
      rows: 1,
      sprites: [
        { id: 0, col: 0, row: 0 },
        { id: 1, col: 1, row: 0 },
      ],
      characterAnimations: [{ id: 'idle-down', frames: [{ spriteId: 0, duration: 200 }] }],
      ...overrides,
    }) as unknown as SpriteSetData

  const theirEdit = (overrides: Partial<Record<string, unknown>>) =>
    createSpriteSetUpdateOp({ peerId: 'peer', seq: 0, data: spriteSetData(overrides), before: spriteSetData() })

  /**
   * A store with one live sprite set registered. Descriptor paths build
   * filesystem paths through GLib, which is only real under the GJS
   * target — callers skip on node (`hasGLibPaths`).
   */
  function makeStoreWithSpriteSet(behaviour: 'ok' | 'fail' | 'throw' = 'ok') {
    const { store, io, toasts } = makeStore(makeProjectData(), behaviour)
    const engineSet = { ...sheetOf(spriteSetData()), path: '/tmp/project-store-spec/spritesets/tiles.json' }
    store.resource?.spriteSets.set('tiles', engineSet as never)
    const session = makeSession()
    store.setCollabSession(session)
    const events: string[] = []
    for (const name of ['sprite-sets-changed', 'tile-properties-changed', 'terrains-changed'] as const) {
      store.on(name, () => events.push(name))
    }
    return { store, io, toasts, session, events, engineSet }
  }

  /** Every write path that persists `spritesets/<id>.json`. Keep in sync with `ProjectStore`. */
  const descriptorWritePaths: Array<[string, (store: ProjectStore) => void]> = [
    ['renameSpriteSet', (store) => store.sheets.renameSpriteSet('tiles', 'Renamed')],
    ['setTileCollision', (store) => store.sheets.setTileCollision('tiles', 1, 'half-top')],
    ['setTileCollisions', (store) => store.sheets.setTileCollisions('tiles', [0, 1], 'wall')],
    ['setTileBridges', (store) => void store.sheets.setTileBridges('tiles', [0, 1], true)],
    [
      'changePieces',
      (store) => void store.sheets.changePieces('tiles', () => [{ col: 0, row: 0, columns: 2, rows: 1 }]),
    ],
    ['setTileSurface', (store) => store.sheets.setTileSurface('tiles', 1, 'water')],
    ['setTerrain', (store) => void store.sheets.setTerrain('tiles', { id: 'path', name: 'Path', tiles: { '255': 1 } })],
    [
      'mutateSpriteSetData',
      (store) =>
        void store.sheets.mutateSpriteSetData('tiles', (draft) => {
          draft.name = 'Mutated'
        }),
    ],
    ['setWorldHeight', (store) => void store.sheets.setWorldHeight('tiles', 24)],
    ['a sheet edit of a peer', (store) => store.applyRemoteProjectOp(theirEdit({ name: 'Peer' }))],
  ]

  await describe('ProjectStore — sprite-set descriptor writes', async () => {
    for (const [label, run] of descriptorWritePaths) {
      await it(`${label} commits nothing when the write reports failure`, async () => {
        if (!hasGLibPaths) return
        const { store, session, events, engineSet, toasts } = makeStoreWithSpriteSet('fail')
        const before = JSON.stringify(engineSet.data)

        run(store)

        expect(JSON.stringify(engineSet.data)).toBe(before)
        expect(session.sentSpriteSets).toHaveLength(0)
        expect(events).toHaveLength(0)
        expect(toasts).toStrictEqual(['sprite-set-save-failed'])
      })

      await it(`${label} commits nothing (and does not throw) when the write raises`, async () => {
        if (!hasGLibPaths) return
        const { store, session, events, engineSet } = makeStoreWithSpriteSet('throw')
        const before = JSON.stringify(engineSet.data)

        run(store)

        expect(JSON.stringify(engineSet.data)).toBe(before)
        expect(session.sentSpriteSets).toHaveLength(0)
        expect(events).toHaveLength(0)
      })
    }

    await it('a sheet edit of a peer that fails to serialise leaves the local descriptor', async () => {
      if (!hasGLibPaths) return
      // The exact reachable-from-the-network case: a peer sends a
      // descriptor `SpriteSetFormat.serialize` rejects. Before the guard
      // the throw escaped the store — after `engineSet.data` had already
      // been replaced and before any change event was emitted.
      const { store, engineSet, events } = makeStoreWithSpriteSet()

      store.applyRemoteProjectOp(theirEdit({ version: '' }))

      expect(engineSet.data.version).toBe('1.0.0')
      expect(engineSet.data.name).toBe('Tiles')
      expect(events).toHaveLength(0)
    })

    await it('a sheet edit of a peer goes into the descriptor and is told', async () => {
      if (!hasGLibPaths) return
      const { store, engineSet, events, io } = makeStoreWithSpriteSet()

      store.applyRemoteProjectOp(theirEdit({ name: 'Peer' }))

      expect(engineSet.data.name).toBe('Peer')
      expect(io.writes).toHaveLength(1)
      expect(events).toStrictEqual(['tile-properties-changed', 'terrains-changed', 'sprite-sets-changed'])
    })

    await it('setTileCollisions writes every tile in ONE persist and ONE broadcast', async () => {
      if (!hasGLibPaths) return
      // The Wall brush's whole reason to exist: a stroke across a
      // 1024-tile set must not cost one file write and one peer op per
      // tile it crossed.
      const { store, io, session, engineSet, events } = makeStoreWithSpriteSet()

      store.sheets.setTileCollisions('tiles', [0, 1], 'wall')

      expect(engineSet.data.sprites[0].solid).toBe(true)
      expect(engineSet.data.sprites[1].solid).toBe(true)
      expect(io.writes).toHaveLength(1)
      expect(session.sentSpriteSets).toHaveLength(1)
      expect(events).toStrictEqual(['tile-properties-changed'])
    })

    await it('setTileTags names several tiles at once, and its Undo takes back only that', async () => {
      if (!hasGLibPaths) return
      const { store, io, session, engineSet, events } = makeStoreWithSpriteSet()

      const offer = store.sheets.setTileTags(
        'tiles',
        new Map([
          [0, ['tree', 'Castle']],
          [1, ['Castle']],
        ]),
      )

      expect(engineSet.data.sprites[0].tags).toStrictEqual(['tree', 'Castle'])
      expect(engineSet.data.sprites[1].tags).toStrictEqual(['Castle'])
      expect(io.writes).toHaveLength(1)
      expect(session.sentSpriteSets).toHaveLength(1)
      expect(events).toStrictEqual(['tile-properties-changed'])

      store.sheets.setTileSurface('tiles', 0, 'grass')
      offer?.undo()
      expect('tags' in engineSet.data.sprites[0]).toBe(false)
      expect(engineSet.data.sprites[0].tileProperties?.surface).toBe('grass')
      expect(session.sentSpriteSets).toHaveLength(3)
    })

    await it('setTileTags offers no Undo over newer words, and none where nothing changed', async () => {
      if (!hasGLibPaths) return
      const { store, io } = makeStoreWithSpriteSet()
      const offer = store.sheets.setTileTags('tiles', new Map([[0, ['Castle']]]))
      const was = offer?.left()
      store.sheets.setTileTags('tiles', new Map([[1, ['Boat']]]))
      expect(offer?.left()).toBe(was)
      store.sheets.setTileTags('tiles', new Map([[0, ['Tower']]]))
      expect(offer?.left() === was).toBe(false)
      expect(store.sheets.setTileTags('tiles', new Map([[0, ['Tower']]]))).toBe(null)
      expect(io.writes).toHaveLength(3)
    })

    await it('setTileBridges opens several tiles at once, and its Undo makes them the walls they were', async () => {
      if (!hasGLibPaths) return
      const { store, io, session, engineSet, events } = makeStoreWithSpriteSet()
      store.sheets.setTileCollisions('tiles', [0, 1], 'wall')
      store.sheets.setTileSurface('tiles', 0, 'wood')
      const before = JSON.stringify(engineSet.data.sprites)
      const [writes, sent, heard] = [io.writes.length, session.sentSpriteSets.length, events.length]

      const offer = store.sheets.setTileBridges('tiles', [0, 1], true)

      expect(engineSet.data.sprites[0].tileProperties).toStrictEqual({ surface: 'wood', carries: true })
      expect(engineSet.data.sprites[1].tileProperties).toStrictEqual({ carries: true })
      expect(engineSet.data.sprites.some(({ solid }) => solid)).toBe(false)
      expect([io.writes.length, session.sentSpriteSets.length]).toStrictEqual([writes + 1, sent + 1])
      expect(events.slice(heard)).toStrictEqual(['tile-properties-changed'])
      expect(store.sheets.setTileBridges('tiles', [0, 1], true)).toBe(null)

      const was = offer?.left()
      store.sheets.setTileTags('tiles', new Map([[0, ['Pier']]]))
      expect(offer?.left()).toBe(was)
      offer?.undo()
      expect(engineSet.data.sprites[0].tags).toStrictEqual(['Pier'])
      store.sheets.setTileTags('tiles', new Map([[0, []]]))
      const { tags: _tags, ...first } = engineSet.data.sprites[0]
      expect(JSON.stringify([first, ...engineSet.data.sprites.slice(1)])).toBe(before)
    })

    await it('one stroke over tiles is one step, and its Undo makes each of them what it was', async () => {
      if (!hasGLibPaths) return
      const { store, io, session, engineSet } = makeStoreWithSpriteSet()
      store.sheets.setTileCollision('tiles', 0, 'half-top')
      store.sheets.setTileSurface('tiles', 0, 'wood')
      const before = structuredClone(engineSet.data.sprites)
      const [writes, sent] = [io.writes.length, session.sentSpriteSets.length]

      const stroke = store.sheets.setTileCollisions('tiles', [0, 1, 1, 99], 'wall')
      expect([stroke?.count, io.writes.length, session.sentSpriteSets.length]).toStrictEqual([2, writes + 1, sent + 1])
      expect(engineSet.data.sprites.map(({ solid, colliders }) => [solid, colliders])).toStrictEqual([
        [true, undefined],
        [true, undefined],
      ])
      // Nothing to take back where all of them are walls already.
      expect(store.sheets.setTileCollisions('tiles', [0, 1], 'wall')).toBe(null)

      stroke?.undo()
      expect(engineSet.data.sprites).toStrictEqual(before)
      expect([io.writes.length, session.sentSpriteSets.length]).toStrictEqual([writes + 3, sent + 3])
      expect(stroke?.left()).toBe(false)
    })

    await it('a tile that was free without saying so counts as free', async () => {
      if (!hasGLibPaths) return
      const { store } = makeStoreWithSpriteSet()
      expect(store.sheets.setTileCollisions('tiles', [0, 1], 'free')?.count).toBe(0)
    })

    await it('a drawn shape and a pictogram each go back to what was there', async () => {
      if (!hasGLibPaths) return
      const { store, engineSet } = makeStoreWithSpriteSet()
      const tile = () => JSON.stringify(engineSet.data.sprites[0])
      store.sheets.setTileCollision('tiles', 0, 'corner-top-left')
      const corner = tile()

      const drawn = store.sheets.setTileShapes('tiles', 0, [{ type: 'circle', radius: 5, offset: { x: 8, y: 8 } }])
      expect(engineSet.data.sprites[0].colliders?.[0].type).toBe('circle')
      const circle = tile()
      const free = store.sheets.setTileCollision('tiles', 0, 'free')
      // The newer change of the same tile has the Undo now, and hands it back.
      expect([drawn?.left(), free?.left()]).toStrictEqual([false, true])
      free?.undo()
      expect(tile()).toBe(circle)
      expect(drawn?.left()).toBe(true)
      drawn?.undo()
      expect(tile()).toBe(corner)
    })

    await it('an Undo leaves the tile a friend changed since, and says how many stay', async () => {
      if (!hasGLibPaths) return
      const { store, engineSet } = makeStoreWithSpriteSet()
      const notices: unknown[] = []
      store.on('notice', (notice) => notices.push(notice))
      const theirs = (sprites: unknown[]) =>
        store.applyRemoteProjectOp(
          createSpriteSetUpdateOp({
            peerId: 'peer',
            seq: 0,
            data: { ...engineSet.data, sprites } as SpriteSetData,
            before: engineSet.data,
          }),
        )
      const stroke = store.sheets.setTileCollisions('tiles', [0, 1], 'wall')
      const [first, second] = engineSet.data.sprites
      theirs([
        { ...first, tileProperties: { surface: 'stone' } },
        { ...second, solid: false },
      ])

      expect(stroke?.left()).toBe(true)
      stroke?.undo()
      expect(engineSet.data.sprites.map(({ solid }) => solid)).toStrictEqual([undefined, false])
      // What the friend said of it beside the wall is no reason to leave it, and stays.
      expect(engineSet.data.sprites[0].tileProperties).toStrictEqual({ surface: 'stone' })
      expect(notices).toStrictEqual([{ kind: 'tiles-kept', count: 1, isAll: false }])

      const pick = store.sheets.setTileCollision('tiles', 1, 'wall')
      theirs([engineSet.data.sprites[0], { ...engineSet.data.sprites[1], solid: false }])
      expect(pick?.left()).toBe(true)
      const sent = JSON.stringify(engineSet.data)
      pick?.undo()
      expect(JSON.stringify(engineSet.data)).toBe(sent)
      expect(notices.at(-1)).toStrictEqual({ kind: 'tiles-kept', count: 1, isAll: true })
    })

    await it('changePieces makes a tree of tiles in one write, and its Undo takes back the tree and its walls', async () => {
      if (!hasGLibPaths) return
      const { store, io, session, engineSet, events } = makeStoreWithSpriteSet()
      const before = JSON.stringify(engineSet.data)
      const [writes, sent, heard] = [io.writes.length, session.sentSpriteSets.length, events.length]
      const tree = { col: 0, row: 0, columns: 1, rows: 2, above: 1 }

      const offer = store.sheets.changePieces('tiles', (own) => [...(own ?? []), tree], [1])

      expect(engineSet.data.pieces).toStrictEqual([tree])
      expect(engineSet.data.sprites.map(({ solid }) => solid === true).indexOf(true)).toBe(1)
      expect([io.writes.length, session.sentSpriteSets.length]).toStrictEqual([writes + 1, sent + 1])
      expect(events.slice(heard)).toStrictEqual(['tile-properties-changed'])
      expect(store.sheets.changePieces('tiles', () => [tree])).toBe(null)

      const was = offer?.left()
      store.sheets.setTileTags('tiles', new Map([[1, ['Trunk']]]))
      expect(offer?.left()).toBe(was)
      store.sheets.setTileTags('tiles', new Map([[1, []]]))
      offer?.undo()
      for (const sprite of engineSet.data.sprites) delete sprite.tags
      // A sheet nobody was asked about is that again, and not one without pictures.
      expect(JSON.stringify(engineSet.data)).toBe(before)
    })

    await it('a wrong picture of a sheet stays in its file through an edit, until its tiles are one picture again', async () => {
      if (!hasGLibPaths) return
      const { store, io, engineSet } = makeStoreWithSpriteSet()
      const flat = { col: 0, row: 0, columns: 1, rows: 0 }
      const data = SpriteSetFormat.open(JSON.stringify({ ...engineSet.data, pieces: [flat] }))
      Object.assign(engineSet, { data })
      const written = () => JSON.parse(io.writes.at(-1)?.contents ?? '{}').pieces

      store.sheets.setTileTags('tiles', new Map([[1, ['Trunk']]]))
      expect(written()).toStrictEqual([flat])
      expect(unreadPiecesOf(engineSet.data).map(({ index }) => index)).toStrictEqual([0])

      const whole = { ...flat, rows: 1 }
      const offer = store.sheets.changePieces('tiles', () => [whole])
      expect(written()).toStrictEqual([whole])
      expect(unreadPiecesOf(engineSet.data)).toStrictEqual([])
      offer?.undo()
      expect(written()).toStrictEqual([flat])
    })

    await it('setTerrain writes the brush and every one of its tiles in ONE persist and ONE broadcast', async () => {
      if (!hasGLibPaths) return
      const { store, io, session, engineSet, events } = makeStoreWithSpriteSet()

      store.sheets.setTerrain(
        'tiles',
        { id: 'water', name: 'Water', tiles: { '255': 1 }, members: [0] },
        { spriteIds: [0, 1], collision: 'free', surface: 'water' },
      )

      expect(engineSet.data.sprites[0].tileProperties?.surface).toBe('water')
      expect(engineSet.data.sprites[1].tileProperties?.surface).toBe('water')
      expect(engineSet.data.terrains).toHaveLength(1)
      expect(engineSet.data.sprites[0].solid).toBe(false)
      expect(engineSet.data.sprites[1].solid).toBe(false)
      expect(io.writes).toHaveLength(1)
      expect(session.sentSpriteSets).toHaveLength(1)
      expect(events).toStrictEqual(['terrains-changed', 'tile-properties-changed'])
    })

    await it('setTerrain hands out the way back for its walls, and only for these', async () => {
      if (!hasGLibPaths) return
      const { store, io, engineSet } = makeStoreWithSpriteSet()
      store.sheets.setTileCollision('tiles', 0, 'half-bottom')
      const { solid, colliders } = structuredClone(engineSet.data.sprites[0])
      const changes: TileChange[] = []
      const brush = { id: 'water', name: 'Water', tiles: { '255': 1 } }
      const save = (collision?: string) =>
        store.sheets.setTerrain('tiles', brush, { spriteIds: [0, 1], collision, surface: 'water' }, (change) =>
          changes.push(change),
        )

      save('wall')
      expect(changes.map(({ count }) => count)).toStrictEqual([2])
      // Saved once more: its tiles are walls already.
      save('wall')
      save()
      expect(changes).toHaveLength(1)

      const writes = io.writes.length
      changes[0].undo()
      const [half, free] = engineSet.data.sprites
      expect([half.solid, half.colliders]).toStrictEqual([solid, colliders])
      expect(free.solid).toBeUndefined()
      expect([half, free].map(({ tileProperties }) => tileProperties?.surface)).toStrictEqual(['water', 'water'])
      expect(engineSet.data.terrains).toHaveLength(1)
      expect(io.writes).toHaveLength(writes + 1)
    })

    await it('setTerrain without a surface answer keeps what each tile says', async () => {
      if (!hasGLibPaths) return
      const { store, engineSet } = makeStoreWithSpriteSet()
      store.sheets.setTileSurface('tiles', 0, 'grass')

      store.sheets.setTerrain(
        'tiles',
        { id: 'p', name: 'P', tiles: { '255': 1 } },
        { spriteIds: [0, 1], collision: 'wall' },
      )

      expect(engineSet.data.sprites[0].tileProperties?.surface).toBe('grass')
      expect(engineSet.data.sprites[1].tileProperties).toBeUndefined()
    })

    await it('setTerrain without a walk answer keeps walls set tile by tile', async () => {
      if (!hasGLibPaths) return
      const { store, engineSet } = makeStoreWithSpriteSet()
      store.sheets.setTileCollision('tiles', 0, 'half-bottom')
      const before = JSON.stringify(engineSet.data.sprites[0].colliders)

      store.sheets.setTerrain(
        'tiles',
        { id: 'p', name: 'P', tiles: { '255': 0 } },
        { spriteIds: [0, 1], surface: 'sand' },
      )

      expect(JSON.stringify(engineSet.data.sprites[0].colliders)).toBe(before)
      expect(engineSet.data.sprites[0].solid).toBe(true)
      expect(engineSet.data.sprites[1].solid).toBeUndefined()
    })

    await it('setTerrain answering "None" clears the surface', async () => {
      if (!hasGLibPaths) return
      const { store, engineSet } = makeStoreWithSpriteSet()
      store.sheets.setTileSurface('tiles', 0, 'grass')

      store.sheets.setTerrain('tiles', { id: 'p', name: 'P', tiles: { '255': 0 } }, { spriteIds: [0], surface: null })

      expect(engineSet.data.sprites[0].tileProperties).toBeUndefined()
    })

    await it('setTileCollisions skips unknown ids but still writes the known ones', async () => {
      if (!hasGLibPaths) return
      // A stroke reports what the pointer crossed; a palette showing
      // fewer tiles than the stroke's ids is not an error.
      const { store, io, engineSet } = makeStoreWithSpriteSet()

      store.sheets.setTileCollisions('tiles', [1, 99], 'wall')

      expect(engineSet.data.sprites[1].solid).toBe(true)
      expect(engineSet.data.sprites[0].solid).toBeUndefined()
      expect(io.writes).toHaveLength(1)
    })

    await it('setTileCollisions does nothing for an empty stroke or an unwritable preset', async () => {
      if (!hasGLibPaths) return
      const { store, io, session, events } = makeStoreWithSpriteSet()

      store.sheets.setTileCollisions('tiles', [], 'wall')
      store.sheets.setTileCollisions('tiles', [0, 1], 'custom')
      store.sheets.setTileCollisions('tiles', [99], 'wall')

      expect(io.writes).toHaveLength(0)
      expect(session.sentSpriteSets).toHaveLength(0)
      expect(events).toHaveLength(0)
    })

    await it('a REJECTED mutateSpriteSetData persists nothing and broadcasts nothing', async () => {
      if (!hasGLibPaths) return
      // A rejected sheet edit (duplicate animation id, protected role,
      // unknown target) must not ship a full-sheet upsert: that would
      // clobber a peer's concurrent edit with our unchanged copy.
      const { store, io, session, engineSet } = makeStoreWithSpriteSet()
      const before = JSON.stringify(engineSet.data)

      const changed = store.sheets.mutateSpriteSetData('tiles', (draft) => {
        draft.name = 'Should be discarded'
        return false
      })

      expect(changed).toBe(false)
      expect(io.writes).toHaveLength(0)
      expect(session.sentSpriteSets).toHaveLength(0)
      expect(JSON.stringify(engineSet.data)).toBe(before)
    })

    await it('an ACCEPTED mutateSpriteSetData persists once and broadcasts once', async () => {
      if (!hasGLibPaths) return
      const { store, io, session, engineSet } = makeStoreWithSpriteSet()

      const changed = store.sheets.mutateSpriteSetData('tiles', (draft) => {
        draft.name = 'Mutated'
      })

      expect(changed).toBe(true)
      expect(engineSet.data.name).toBe('Mutated')
      expect(io.writes).toHaveLength(1)
      expect(session.sentSpriteSets).toHaveLength(1)
      expect(session.sentSpriteSets[0].name).toBe('Mutated')
    })

    await it('setWorldHeight writes, broadcasts and announces a size once', async () => {
      if (!hasGLibPaths) return
      const { store, io, session, engineSet } = makeStoreWithSpriteSet()
      const announced: Array<string | undefined> = []
      store.on('sprite-sets-changed', ({ spriteSetId }) => announced.push(spriteSetId))
      expect([store.sheets.setWorldHeight('tiles', 24), store.sheets.setWorldHeight('tiles', 24)]).toStrictEqual([
        true,
        false,
      ])
      expect(engineSet.data.worldHeight).toBe(24)
      expect(session.sentSpriteSets[0].worldHeight).toBe(24)
      expect([io.writes.length, session.sentSpriteSets.length]).toStrictEqual([1, 1])
      expect(announced).toStrictEqual(['tiles'])
    })

    await it('setTerrain appends a brush, then REPLACES the one with the same id', async () => {
      if (!hasGLibPaths) return
      // The definition dialog reopens on an existing brush to fix a
      // frame, so the second save has to land on the same entry — a
      // second "Path" chip would be indistinguishable from the first.
      const { store, engineSet, events } = makeStoreWithSpriteSet()

      expect(store.sheets.setTerrain('tiles', { id: 'path', name: 'Path', tiles: { '255': 0 } })).toBe(true)
      expect(store.sheets.setTerrain('tiles', { id: 'water', name: 'Water', tiles: { '255': 1 } })).toBe(true)
      expect(store.sheets.setTerrain('tiles', { id: 'path', name: 'Dirt path', tiles: { '255': 1 } })).toBe(true)

      const terrains = engineSet.data.terrains ?? []
      expect(terrains.map((t) => `${t.id}:${t.name}`).join(' ')).toBe('path:Dirt path water:Water')
      expect(events.join(' ')).toBe('terrains-changed terrains-changed terrains-changed')
    })

    await it('setTerrain refuses a blank id or an empty table, writing nothing', async () => {
      if (!hasGLibPaths) return
      // An empty table puts a chip on the Ground row that paints
      // nothing, and trying it is the only way to find out.
      const { store, io, engineSet, events } = makeStoreWithSpriteSet()

      expect(store.sheets.setTerrain('tiles', { id: '  ', name: 'Blank', tiles: { '255': 0 } })).toBe(false)
      expect(store.sheets.setTerrain('tiles', { id: 'empty', name: 'Empty', tiles: {} })).toBe(false)

      expect(engineSet.data.terrains).toBeUndefined()
      expect(io.writes).toHaveLength(0)
      expect(events).toHaveLength(0)
    })

    await it('removeTerrain drops one brush and takes `terrains` with the last', async () => {
      if (!hasGLibPaths) return
      // A sheet whose last brush was removed must read back exactly
      // like one that never had any.
      const { store, io, engineSet } = makeStoreWithSpriteSet()
      store.sheets.setTerrain('tiles', { id: 'path', name: 'Path', tiles: { '255': 0 } })
      store.sheets.setTerrain('tiles', { id: 'water', name: 'Water', tiles: { '255': 1 } })

      expect(store.sheets.removeTerrain('tiles', 'path')).toBe(true)
      expect((engineSet.data.terrains ?? []).map((t) => t.id).join(' ')).toBe('water')

      expect(store.sheets.removeTerrain('tiles', 'water')).toBe(true)
      expect(engineSet.data.terrains).toBeUndefined()

      const writes = io.writes.length
      expect(store.sheets.removeTerrain('tiles', 'water')).toBe(false)
      expect(io.writes).toHaveLength(writes)
    })

    await it('a rejected sheet-animation edit produces zero broadcasts', async () => {
      if (!hasGLibPaths) return
      // The cast controller's exact composition: `removeAnimation`
      // rejects an unknown id, `applyAnimationEdit` turns that into a
      // store rejection, and the store then skips persist + broadcast.
      const { store, io, session } = makeStoreWithSpriteSet()

      const changed = store.sheets.mutateSpriteSetData('tiles', (draft) =>
        applyAnimationEdit(draft, (anims) => removeAnimation(anims, 'no-such-animation')),
      )

      expect(changed).toBe(false)
      expect(io.writes).toHaveLength(0)
      expect(session.sentSpriteSets).toHaveLength(0)
    })

    await it('renameSpriteSet to the same name writes and broadcasts nothing', async () => {
      if (!hasGLibPaths) return
      const { store, io, session } = makeStoreWithSpriteSet()
      store.sheets.renameSpriteSet('tiles', '  Tiles  ')
      expect(io.writes).toHaveLength(0)
      expect(session.sentSpriteSets).toHaveLength(0)
    })
  })

  await describe('ProjectStore — a sheet of a friend that comes twice', async () => {
    const makeSpriteSetData = (id: string, spriteCount: number) =>
      ({
        version: '1.0.0',
        id,
        name: id,
        image: { id: 'main', path: `${id}.png`, type: 'image' },
        spriteWidth: 16,
        spriteHeight: 16,
        columns: spriteCount,
        rows: 1,
        margin: 0,
        spacing: 0,
        sprites: Array.from({ length: spriteCount }, (_, i) => ({ id: i, col: i, row: 0 })),
      }) as unknown as SpriteSetAddPayload['data']

    await it('reuses an existing firstGid on re-apply (idempotent gid space)', async () => {
      // `comingSheets.receive` uses GLib path helpers — only real under the
      // GJS target. Skip gracefully on node where gi:// is stubbed.
      if (typeof (GLib as { path_get_dirname?: unknown }).path_get_dirname !== 'function') return
      const { store, data } = makeStore()
      const payload: SpriteSetAddPayload = { data: makeSpriteSetData('imported', 3), imageBase64: '' }

      store.comingSheets.receive(payload)
      const firstGid1 = data.spriteSets.find((r) => r.id === 'imported')?.firstGid
      expect(firstGid1).toBe(1)

      // Simulate the async live-load completing: the set now reports 3 sprites,
      // so a naive _nextFirstGid would count this set and shift its gid on the
      // next apply.
      store.resource?.spriteSets.set('imported', { data: { sprites: [{}, {}, {}] } } as never)

      store.comingSheets.receive(payload)
      const firstGid2 = data.spriteSets.find((r) => r.id === 'imported')?.firstGid
      expect(firstGid2).toBe(firstGid1) // unchanged — re-apply is idempotent
    })
  })

  await describe('ProjectStore — map CRUD', async () => {
    const twoMapProject = () =>
      makeProjectData({
        maps: [
          { id: 'map-1', path: './maps/map-1.json', type: 'map', name: 'First' },
          { id: 'map-2', path: './maps/map-2.json', type: 'map', name: 'Second' },
        ],
      })

    const mapFile = (id: string) => `/tmp/project-store-spec/maps/${id}.json`
    const projectFile = '/tmp/project-store-spec/game-project.json'

    await it('createMap writes the map file before registering it', async () => {
      // The map paths go through GLib — only real under the GJS target.
      if (!hasGLibPaths) return
      const { store, io, data } = makeStore(makeProjectData(), 'ok', [makeMapData('map-1', 'First')])
      const added: Array<string | undefined> = []
      store.on('maps-changed', (e) => added.push(e.added))

      const id = store.maps.createMap('Forest', MAP_SIZE_PRESETS.medium)

      expect(id).toBe('forest')
      // Write-then-commit: the map file lands first, the project second.
      expect(io.writes.map((w) => w.path)).toStrictEqual([mapFile('forest'), projectFile])
      const written = MapFormat.deserialize(io.writes[0].contents)
      expect(written.columns).toBe(40)
      expect(written.rows).toBe(30)
      expect(written.layers).toHaveLength(1)
      expect(data.maps?.map((m) => m.id)).toStrictEqual(['map-1', 'forest'])
      expect(data.maps?.[1].path).toBe('./maps/forest.json')
      expect(added).toStrictEqual(['forest'])
    })

    await it('a new map and a copy lie where the World page says, also with room on the left', async () => {
      if (!hasGLibPaths) return
      const wide = makeMapData('map-1', 'First', { origin: { x: -8, y: 0 } })
      const { store } = makeStore(makeProjectData(), 'ok', [wide])
      const asked: string[] = []
      store.maps.placeForNewMap = ({ name }) => {
        asked.push(name)
        return { x: 300, y: 200 }
      }
      store.maps.createMap('Forest', MAP_SIZE_PRESETS.small)
      store.maps.duplicateMap('map-1', 'Copy')
      expect(asked).toStrictEqual(['Forest', 'Copy'])
      const cards = buildAtlasScenes(store.mapDatas().slice(1)).map(({ x, y }) => ({ x, y }))
      expect(cards).toStrictEqual([
        { x: 300, y: 200 },
        { x: 300, y: 200 },
      ])
      store.maps.placeForNewMap = () => null
      store.maps.createMap('Cave', MAP_SIZE_PRESETS.small)
      expect(buildAtlasScenes(store.mapDatas()).at(-1)?.x).toBe(380)
    })

    await it('addMap gives a second map of one name a number', async () => {
      if (!hasGLibPaths) return
      const { store, data } = makeStore(makeProjectData(), 'ok', [makeMapData('map-1', 'Inside the house')])
      const id = store.maps.addMap('Inside the house', (id, name, slot) => ({
        ...makeMapData(id, name),
        editorData: { atlasX: slot.x, atlasY: slot.y },
      }))
      expect(id).toBe('inside-the-house-2')
      expect(data.maps?.at(-1)?.name).toBe('Inside the house 2')
    })

    await it('createMap registers nothing when the file cannot be written', async () => {
      if (!hasGLibPaths) return
      const { store, data, toasts } = makeStore(makeProjectData(), 'fail', [makeMapData('map-1', 'First')])

      expect(store.maps.createMap('Forest', MAP_SIZE_PRESETS.small)).toBe(null)

      expect(data.maps).toHaveLength(1) // not registered, not persisted
      expect(toasts).toStrictEqual(['map-save-failed'])
    })

    await it('createMap rejects a blank name', async () => {
      if (!hasGLibPaths) return
      const { store, io } = makeStore(makeProjectData(), 'ok', [makeMapData('map-1', 'First')])
      expect(store.maps.createMap('   ', MAP_SIZE_PRESETS.small)).toBe(null)
      expect(io.writes).toHaveLength(0)
    })

    await it('createMap rides the chunked map-create channel', async () => {
      if (!hasGLibPaths) return
      const { store } = makeStore(makeProjectData(), 'ok', [makeMapData('map-1', 'First')])
      const session = makeSession()
      store.setCollabSession(session)

      const id = store.maps.createMap('Forest', MAP_SIZE_PRESETS.small)

      expect(session.sentMaps).toHaveLength(1)
      expect(session.sentMaps[0].reference.id).toBe(id)
      expect(session.sentMaps[0].mapData.name).toBe('Forest')
      // A map is too big for the plain op channel — nothing goes there.
      expect(session.sent).toHaveLength(0)
    })

    await it('duplicateMap copies the map onto a free atlas slot', async () => {
      if (!hasGLibPaths) return
      const source = makeMapData('map-1', 'First', {
        columns: 24,
        layers: [{ id: 'layer_0', name: 'Ground', visible: true, sprites: [] }],
        editorData: { atlasX: 20, atlasY: 20 },
      } as Partial<MapData>)
      const { store, io, data } = makeStore(makeProjectData(), 'ok', [source])

      const id = store.maps.duplicateMap('map-1', 'Copy of First')

      expect(id).toBe('copy-of-first')
      expect(data.maps?.[1].name).toBe('Copy of First')
      // There at once: whoever asks what is on the maps would miss it otherwise.
      expect(store.mapDatas().map((m) => m.id)).toStrictEqual(['map-1', 'copy-of-first'])
      expect(store.maps.duplicateMap('no-such-map', 'Copy')).toBe(null)

      const written = MapFormat.deserialize(io.writes[0].contents)
      expect(written.id).toBe('copy-of-first')
      expect(written.name).toBe('Copy of First')
      expect(written.columns).toBe(24)
      expect(written.layers[0].name).toBe('Ground')
      // Placed beside the source, never on top of it.
      expect(written.editorData?.atlasX !== 20 || written.editorData?.atlasY !== 20).toBe(true)
      // The source is untouched.
      expect(source.editorData?.atlasX).toBe(20)
    })

    await it('takes along what the map opened without: into a copy, back from the bin and from a friend', async () => {
      if (!hasGLibPaths) return
      const pond = { id: 'pond', name: 'Pond', shape: 'circle' }
      const source = makeMapData('map-1', 'First', { unread: [{ list: 'zones', index: 0, entry: pond }] })
      const { store, io } = makeStore(makeProjectData(), 'ok', [source])
      const session = makeSession()
      store.setCollabSession(session)
      const lastZones = () =>
        JSON.parse(io.writes.findLast(({ path }) => path.includes('/maps/'))?.contents ?? '{}').zones

      store.maps.duplicateMap('map-1', 'Copy')
      expect(lastZones()).toStrictEqual([pond])
      const [{ reference, mapData }] = session.sentMaps
      store.maps.removeMap(reference.id)
      io.writes.length = 0
      store.maps.bringMapBack(reference.id)
      expect(lastZones()).toStrictEqual([pond])

      const friend = makeStore()
      expect(
        friend.store.maps.applyRemoteMapCreate({ reference, mapData: structuredClone(mapData), followedBy: [] }),
      ).toBe(true)
      const inItsPlace = {
        ...structuredClone(mapData),
        id: 'newer',
        unread: undefined,
        zones: [pond],
      } as unknown as MapData
      expect(
        friend.store.maps.applyRemoteMapCreate({ reference: { ...reference, id: 'newer' }, mapData: inItsPlace }),
      ).toBe(true)
      const maps = friend.io.writes
        .filter(({ path }) => path.includes('/maps/'))
        .map(({ contents }) => JSON.parse(contents))
      expect(maps.map(({ zones }) => zones)).toStrictEqual([[pond], [pond]])
    })

    await it('renameMap updates the reference and the live map data', async () => {
      if (!hasGLibPaths) return
      const live = makeMapData('map-1', 'First')
      const { store, io, data } = makeStore(makeProjectData(), 'ok', [live])
      const session = makeSession()
      store.setCollabSession(session)
      const renamed: Array<string | undefined> = []
      store.on('maps-changed', (e) => renamed.push(e.renamed))

      expect(store.maps.renameMap('map-1', '  Forest  ')).toBe(true)

      expect(data.maps?.[0].name).toBe('Forest')
      expect(live.name).toBe('Forest') // both denormalised copies
      expect(io.writes.map((w) => w.path)).toStrictEqual([mapFile('map-1'), projectFile])
      expect(session.sent).toHaveLength(1)
      expect(session.sent[0].kind).toBe(MAP_RENAME_KIND)
      expect(renamed).toStrictEqual(['map-1'])
    })

    await it('renameMap no-ops on a blank, unchanged or unknown name', async () => {
      if (!hasGLibPaths) return
      const { store, io } = makeStore(makeProjectData(), 'ok', [makeMapData('map-1', 'First')])

      expect(store.maps.renameMap('map-1', '   ')).toBe(false)
      expect(store.maps.renameMap('map-1', 'First')).toBe(false)
      expect(store.maps.renameMap('no-such-map', 'Forest')).toBe(false)
      expect(io.writes).toHaveLength(0)
    })

    await it('removeMap drops the reference, the file and the live map', async () => {
      if (!hasGLibPaths) return
      const data = twoMapProject()
      const { store, io } = makeStore(data, 'ok', [makeMapData('map-1', 'First'), makeMapData('map-2', 'Second')])
      const session = makeSession()
      store.setCollabSession(session)
      const removed: Array<string | undefined> = []
      store.on('maps-changed', (e) => removed.push(e.removed))

      expect(store.maps.removeMap('map-1')).not.toBe(null)

      expect(data.maps?.map((m) => m.id)).toStrictEqual(['map-2'])
      expect(io.removes).toStrictEqual([mapFile('map-1')])
      expect(store.resource?.maps.has('map-1')).toBe(false)
      // The start map followed the deletion, or the project stops validating.
      expect(data.startup?.initialMapId).toBe('map-2')
      // The host says where the game starts now: the first map need not be the same one on both sides.
      expect(session.sent.map(({ kind }) => kind)).toStrictEqual([STARTUP_SET_KIND, MAP_REMOVE_KIND])
      expect(removed).toStrictEqual(['map-1'])
    })

    await it('removeMap makes the engine forget the map, so it opens the one that comes back', async () => {
      if (!hasGLibPaths) return
      const { store } = makeStore(twoMapProject(), 'ok', [
        makeMapData('map-1', 'First'),
        makeMapData('map-2', 'Second'),
      ])
      const maps = new Map([
        ['map-1', {}],
        ['map-2', {}],
      ])
      store.liveEngine = () => ({ gameProjectResource: { maps } }) as never
      store.maps.removeMap('map-2')
      expect([...maps.keys()]).toStrictEqual(['map-1'])
    })

    await it('brings a deleted map back where it was, with the start of the game, for everybody', async () => {
      if (!hasGLibPaths) return
      const first = makeMapData('map-1', 'First')
      const { store, io, data } = makeStore(twoMapProject(), 'ok', [first, makeMapData('map-2', 'Second')])
      const maps = JSON.stringify(data.maps)
      const session = makeSession()
      const offer = store.maps.removeMap('map-1')
      expect(offer?.left()).toBe(true)
      offer?.undo()
      expect(offer?.left()).toBe(false)
      expect(JSON.stringify(data.maps)).toBe(maps)
      expect(store.maps.startMapId()).toBe('map-1')
      expect(io.writes.some(({ path }) => path === mapFile('map-1'))).toBe(true)

      // A friend puts it before the same map.
      store.setCollabSession(session)
      store.resource?.maps.set('map-1', { mapData: first } as never)
      store.maps.removeMap('map-1')?.undo()
      expect(data.maps?.map(({ id }) => id)).toStrictEqual(['map-1', 'map-2'])
      expect(session.sentMaps.map(({ reference, followedBy }) => [reference.id, followedBy])).toStrictEqual([
        ['map-1', ['map-2']],
      ])
      expect(session.sent.map(({ kind }) => kind)).toStrictEqual([STARTUP_SET_KIND, MAP_REMOVE_KIND, STARTUP_SET_KIND])
    })

    await describe('a map that was deleted', async () => {
      if (!hasGLibPaths) return
      /** The files the app keeps, as they lie there between two starts. */
      const makeDisk = () => {
        const files = new Map<string, DeletedPart>()
        const disk: DeletedPartsDisk = {
          read: () => [...files.values()].map((part) => structuredClone(part)),
          write: (_path, part) => void files.set(partId(part), part),
          readPicture: () => null,
          remove: (_path, _kind, id) => void files.delete(id),
        }
        return { files, disk }
      }
      /** Two maps with doors to each other, a thing of the Library and tiles of a sheet on the second. */
      const makeWorld = (disk: DeletedPartsDisk) => {
        const sheet = { id: 'tiles', path: './spritesets/tiles.json', type: 'spriteset', firstGid: 1 }
        const data = {
          ...twoMapProject(),
          spriteSets: [sheet] as GameProjectData['spriteSets'],
          entityLibrary: [{ ...npc }],
        }
        const sprite = { x: 0, y: 0, spriteSetId: 'tiles', spriteId: 0 }
        const maps = [
          makeMapData('map-1', 'First', { objectPlacements: doorInto('map-2') }),
          makeMapData('map-2', 'Second', {
            spriteSets: [{ ...sheet }] as MapData['spriteSets'],
            layers: [{ id: 'layer_0', name: 'Ground', visible: true, sprites: [sprite, { ...sprite, x: 1 }] }],
            objectPlacements: [
              ...(doorInto('map-1') ?? []),
              { id: 'rose', layerId: 'layer_0', tileX: 3, tileY: 3, defId: 'npc-1' },
            ],
          } as Partial<MapData>),
        ]
        const open = () => {
          const store = new ProjectStore(makeIo(), new DeletedParts(disk))
          const there = maps.filter(({ id }) => data.maps?.some((map) => map.id === id))
          store.setProject(makeProject(data, there))
          return store
        }
        return { data, open }
      }
      const listed = (store: ProjectStore) => store.maps.mapsToBringBack().map(({ reference }) => reference.id)

      await it('comes back whole after the app was closed, doors and all', async () => {
        const { data, open } = makeWorld(makeDisk().disk)
        const list = JSON.stringify(data.maps)
        open().maps.removeMap('map-1')
        const store = open()
        expect(listed(store)).toStrictEqual(['map-1'])
        const session = makeSession()
        store.setCollabSession(session)
        expect(store.maps.bringMapBack('map-1')).toStrictEqual({
          tiles: 0,
          things: 0,
          doorsNowhere: 0,
          isCutOff: false,
        })
        expect(JSON.stringify(data.maps)).toBe(list)
        expect(store.maps.mapsLeadingTo('map-1')).toStrictEqual(['Second'])
        expect(session.sentMaps.map(({ reference }) => reference.id)).toStrictEqual(['map-1'])
        expect(listed(store)).toStrictEqual([])
        expect(listed(open())).toStrictEqual([])
      })

      await it('says what of it is gone', async () => {
        const { data, open } = makeWorld(makeDisk().disk)
        open().maps.removeMap('map-2')
        data.spriteSets = []
        data.entityLibrary = []
        const store = open()
        store.maps.createMap('Third', MAP_SIZE_PRESETS.small)
        store.maps.removeMap('map-1')
        expect(store.maps.bringMapBack('map-2')).toStrictEqual({ tiles: 2, things: 1, doorsNowhere: 1, isCutOff: true })
        const back = store.resource?.maps.get('map-2')?.mapData
        expect(back?.objectPlacements?.map(({ id }) => id)).toStrictEqual(['door-map-1-1'])
        expect([back?.spriteSets, back?.layers[0].sprites]).toStrictEqual([[], []])
      })

      await it('is not listed any more once the message took it back, or an undo made it go', async () => {
        const { files, disk } = makeDisk()
        const store = makeWorld(disk).open()
        store.maps.removeMap('map-2')?.undo()
        expect([listed(store), files.size]).toStrictEqual([[], 0])
        store.maps.removeMap('map-2', { isUndo: true })
        expect([listed(store), files.size]).toStrictEqual([[], 0])
      })

      await it('keeps its id, so its doors lead to no other map meanwhile', async () => {
        const { data, open } = makeWorld(makeDisk().disk)
        const store = open()
        const forest = store.maps.createMap('Forest', MAP_SIZE_PRESETS.small) ?? ''
        store.maps.removeMap(forest)
        expect(store.maps.createMap('Forest', MAP_SIZE_PRESETS.small)).toBe('forest-2')
        store.maps.bringMapBack('forest')
        expect(data.maps?.map(({ id }) => id)).toStrictEqual(['map-1', 'map-2', 'forest-2', 'forest'])
        const slots = store.mapDatas().map(({ editorData }) => JSON.stringify(editorData))
        expect(new Set(slots.slice(2)).size).toBe(2)
      })

      await it('can be brought back by whoever saw it go, and is gone from the list when the friend did', async () => {
        const { data, open } = makeWorld(makeDisk().disk)
        const store = open()
        const [, second] = store.mapDatas()
        const [, reference] = data.maps ?? []
        store.applyRemoteProjectOp(createMapRemoveOp({ peerId: 'mia', seq: 0, mapId: 'map-2' }), 'mia')
        expect(listed(store)).toStrictEqual(['map-2'])
        store.maps.applyRemoteMapCreate({ reference, mapData: second, followedBy: [] })
        expect(listed(store)).toStrictEqual([])
      })
    })

    await it('removeMap refuses the last map and an unknown id', async () => {
      if (!hasGLibPaths) return
      const lone = makeStore(makeProjectData(), 'ok', [makeMapData('map-1', 'First')])
      expect(lone.store.maps.removeMap('map-1')).toBe(null)
      expect(lone.data.maps).toHaveLength(1)
      expect(lone.io.removes).toHaveLength(0)

      const pair = makeStore(twoMapProject(), 'ok', [])
      expect(pair.store.maps.removeMap('no-such-map')).toBe(null)
      expect(pair.data.maps).toHaveLength(2)
      expect(pair.io.removes).toHaveLength(0)
    })

    await it('setStartMap points the startup at a known map only', async () => {
      if (!hasGLibPaths) return
      const data = twoMapProject()
      const { store } = makeStore(data, 'ok', [])
      const session = makeSession()
      store.setCollabSession(session)
      let startupChanges = 0
      store.on('maps-changed', (e) => {
        if (e.startupChanged) startupChanges += 1
      })

      expect(store.maps.setStartMap('map-2')).toBe(true)
      expect(store.maps.startMapId()).toBe('map-2')
      expect(store.maps.setStartMap('map-2')).toBe(false) // already the start map
      expect(store.maps.setStartMap('no-such-map')).toBe(false) // unknown map
      expect(data.startup?.initialMapId).toBe('map-2')
      expect(startupChanges).toBe(1)
      expect(session.sent).toHaveLength(1)
      expect(session.sent[0].kind).toBe(STARTUP_SET_KIND)
    })

    await it('suggests names and names the maps with a way to a map', async () => {
      if (!hasGLibPaths) return
      const maps = [
        makeMapData('map-1', 'First', { objectPlacements: doorInto('map-2') } as Partial<MapData>),
        makeMapData('map-2', 'Second', {
          objectPlacements: [...(doorInto('map-2', 2) ?? []), ...(doorInto('map-1', 3) ?? [])],
        } as Partial<MapData>),
      ]
      const { store } = makeStore(twoMapProject(), 'ok', maps)

      expect(store.maps.suggestMapName('Map %d')).toBe('Map 3')
      expect(store.maps.suggestDuplicateName('map-1', 'Copy of %s')).toBe('Copy of First')
      expect(store.maps.mapsLeadingTo('map-2')).toStrictEqual(['First'])
      expect(store.maps.mapsLeadingTo('map-1')).toStrictEqual(['Second'])
      expect(store.mapDatas().map((m) => m.id)).toStrictEqual(['map-1', 'map-2'])
    })
  })

  await describe('ProjectStore — inbound map ops', async () => {
    const mapFile = (id: string) => `/tmp/project-store-spec/maps/${id}.json`

    await it('applyRemoteMapCreate keeps the peer id but derives the path', async () => {
      if (!hasGLibPaths) return
      const { store, io, data } = makeStore(makeProjectData(), 'ok', [makeMapData('map-1', 'First')])
      const session = makeSession()
      store.setCollabSession(session)
      const added: Array<string | undefined> = []
      store.on('maps-changed', (e) => added.push(e.added))

      const payload: MapCreatePayload = {
        // A hostile `path` the store must ignore — every door that
        // targets the map still needs the sender's `id`, so that is kept.
        reference: { id: 'peer-map', path: '../../escape.json', type: 'map', name: 'Peer Map' },
        mapData: makeMapData('peer-map', 'Peer Map'),
      }
      store.maps.applyRemoteMapCreate(payload)

      expect(io.writes[0].path).toBe(mapFile('peer-map'))
      expect(data.maps?.map((m) => m.id)).toStrictEqual(['map-1', 'peer-map'])
      expect(data.maps?.[1].path).toBe('./maps/peer-map.json')
      expect(added).toStrictEqual(['peer-map'])
      expect(session.sentMaps).toHaveLength(0) // no loopback
    })

    await it('applyRemoteMapCreate is idempotent on re-apply', async () => {
      if (!hasGLibPaths) return
      const { store, data } = makeStore(makeProjectData(), 'ok', [makeMapData('map-1', 'First')])
      const payload: MapCreatePayload = {
        reference: { id: 'peer-map', path: './maps/peer-map.json', type: 'map', name: 'Peer Map' },
        mapData: makeMapData('peer-map', 'Peer Map'),
      }

      store.maps.applyRemoteMapCreate(payload)
      store.maps.applyRemoteMapCreate(payload)

      expect(data.maps?.map((m) => m.id)).toStrictEqual(['map-1', 'peer-map'])
    })

    await it('applyRemoteMapCreate puts a map that comes back to its place', async () => {
      if (!hasGLibPaths) return
      const { store, data } = makeStore(makeProjectData(), 'ok', [makeMapData('map-1', 'First')])
      const back = (id: string, followedBy: unknown) =>
        store.maps.applyRemoteMapCreate({
          reference: { id, path: `./maps/${id}.json`, type: 'map' },
          mapData: makeMapData(id, id),
          followedBy,
        } as MapCreatePayload)
      back('cave', ['map-1'])
      // What a friend sends need not be a list.
      back('hill', 'map-1')
      expect(data.maps?.map((m) => m.id)).toStrictEqual(['cave', 'map-1', 'hill'])
    })

    await it('applyRemoteMapCreate rejects an id that could escape maps/', async () => {
      if (!hasGLibPaths) return
      const { store, io, data } = makeStore(makeProjectData(), 'ok', [makeMapData('map-1', 'First')])

      store.maps.applyRemoteMapCreate({
        reference: { id: '../../../etc/passwd', path: './maps/x.json', type: 'map' },
        mapData: makeMapData('../../../etc/passwd', 'Evil'),
      })

      expect(io.writes).toHaveLength(0)
      expect(data.maps).toHaveLength(1)
    })

    await it('applyRemoteMapCreate rejects a map that names a picture set outside the project', async () => {
      if (!hasGLibPaths) return
      const { store, io, data } = makeStore(makeProjectData(), 'ok', [makeMapData('map-1', 'First')])
      const create = (path: string) =>
        store.maps.applyRemoteMapCreate({
          reference: { id: 'peer-map', path: './maps/peer-map.json', type: 'map' },
          mapData: makeMapData('peer-map', 'Peer', { spriteSets: [{ id: 's', path, type: 'spriteset', firstGid: 1 }] }),
        })

      create('../../s.json')
      expect(io.writes).toHaveLength(0)
      expect(data.maps).toHaveLength(1)
      create('../spritesets/s.json')
      expect(data.maps).toHaveLength(2)
    })

    await it('applyRemoteProjectOp routes rename, startup and remove', async () => {
      if (!hasGLibPaths) return
      const data = makeProjectData({
        maps: [
          { id: 'map-1', path: './maps/map-1.json', type: 'map', name: 'First' },
          { id: 'map-2', path: './maps/map-2.json', type: 'map', name: 'Second' },
        ],
      })
      const live = makeMapData('map-2', 'Second')
      const { store, io } = makeStore(data, 'ok', [makeMapData('map-1', 'First'), live])
      const session = makeSession()
      store.setCollabSession(session)

      store.applyRemoteProjectOp(createMapRenameOp({ peerId: 'peer', seq: 1, mapId: 'map-2', to: { name: 'Cave' } }))
      expect(data.maps?.[1].name).toBe('Cave')
      expect(live.name).toBe('Cave')

      store.applyRemoteProjectOp(createStartupSetOp({ peerId: 'peer', seq: 2, initialMapId: 'map-2' }))
      expect(data.startup?.initialMapId).toBe('map-2')

      const removals: object[] = []
      store.on('maps-changed', (change) => removals.push(change))
      store.applyRemoteProjectOp(createMapRemoveOp({ peerId: 'peer', seq: 3, mapId: 'map-2' }))
      // Whoever is on that map has to be told who took it away.
      expect(removals).toStrictEqual([{ removed: 'map-2', byPeer: true }])
      expect(data.maps?.map((m) => m.id)).toStrictEqual(['map-1'])
      expect(data.startup?.initialMapId).toBe('map-1') // repointed at the survivor
      expect(io.removes).toStrictEqual([mapFile('map-2')])

      // Inbound ops never loop back onto the wire; where the game starts now is the host's to say.
      expect(session.sent.map(({ kind }) => kind)).toStrictEqual([STARTUP_SET_KIND])
      expect(session.sentMaps).toHaveLength(0)
    })

    await describe('a map whose file is not called after it', async () => {
      const file = '/tmp/project-store-spec/levels/one.json'
      const project = () =>
        makeProjectData({
          maps: [
            { id: 'map-1', path: './levels/one.json', type: 'map', name: 'First' },
            { id: 'map-2', path: './maps/cave.json', type: 'map', name: 'Second' },
          ],
        })
      const rig = (data = project()) =>
        makeStore(data, 'ok', [makeMapData('map-1', 'First'), makeMapData('map-2', 'Second')])

      await it('gets no second one from a name or its music', async () => {
        if (!hasGLibPaths) return
        const { store, io } = rig()
        store.maps.renameMap('map-1', 'Forest')
        store.maps.setMapMusic('map-1', { soundId: 'theme' })
        expect(io.writes.map(({ path }) => path)).toStrictEqual([
          file,
          '/tmp/project-store-spec/game-project.json',
          file,
        ])
      })

      await it('loses that file when it is deleted, and has it again after Undo', async () => {
        if (!hasGLibPaths) return
        const { store, io, data } = rig()
        const offer = store.maps.removeMap('map-1')
        expect(io.removes).toStrictEqual([file])
        offer?.undo()
        expect(io.writes.some(({ path }) => path === file)).toBe(true)
        expect(data.maps?.[0].path).toBe('./levels/one.json')
      })

      await it('is never deleted outside the project', async () => {
        if (!hasGLibPaths) return
        const data = project()
        data.maps[0].path = '../../home/diary.json'
        const { store, io } = rig(data)
        store.maps.removeMap('map-1')
        expect(io.removes).toStrictEqual([])
      })

      await it('is not written over by a new map of that name', async () => {
        if (!hasGLibPaths) return
        const { store, io } = rig()
        const id = store.maps.createMap('Cave', MAP_SIZE_PRESETS.small)
        expect(id).not.toBe('cave')
        expect(io.writes.some(({ path }) => path === '/tmp/project-store-spec/maps/cave.json')).toBe(false)
      })
    })

    await it('an inbound startup.set for an unknown map changes nothing', async () => {
      if (!hasGLibPaths) return
      const { store, io, data } = makeStore(makeProjectData(), 'ok', [makeMapData('map-1', 'First')])

      store.applyRemoteProjectOp(createStartupSetOp({ peerId: 'peer', seq: 1, initialMapId: 'ghost' }))

      expect(data.startup?.initialMapId).toBe('map-1')
      expect(io.writes).toHaveLength(0)
    })
  })
  await describe('ProjectStore — flags', async () => {
    const key = { id: 'has-key', name: 'Has key', kind: 'yes-no' as const, initial: false, scope: 'game' as const }

    await it('upsertFlag persists, broadcasts flag.upsert, notifies and returns the undo step', async () => {
      const { store, io, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      let notified = 0
      store.on('flags-changed', () => notified++)

      const created = store.upsertFlag(key)
      expect(created?.previous).toBe(null)
      const renamed = store.upsertFlag({ ...key, name: 'Key' })
      expect(renamed?.previous?.name).toBe('Has key')

      expect(data.flags).toStrictEqual([{ ...key, name: 'Key' }])
      expect(GameProjectFormat.deserialize(io.writes[1].contents).flags).toStrictEqual([{ ...key, name: 'Key' }])
      expect(session.sent.map((o) => o.kind)).toStrictEqual([FLAG_UPSERT_KIND, FLAG_UPSERT_KIND])
      expect(notified).toBe(2)
      expect(store.upsertFlag({ ...key, initial: 4 })).toBe(null)
    })

    await it('removeFlag removes an unused flag and refuses one a door still names', async () => {
      const door: EntityDefinition = {
        id: 'door',
        name: 'Door',
        components: [{ type: 'actions', actions: [{ id: 'a', type: 'set-flag', flag: 'has-key', value: true }] }],
      }
      const { store, data } = makeStore(makeProjectData({ flags: [key], entityLibrary: [door] }))
      const session = makeSession()
      store.setCollabSession(session)

      const refused = store.removeFlag('has-key')
      expect(refused.removed).toBe(false)
      expect(refused.removed === false && refused.reason === 'in-use' ? refused.usage[0] : null).toMatchObject({
        flagId: 'has-key',
        access: 'write',
        owner: { kind: 'thing', id: 'door' },
        mapId: null,
      })
      expect(data.flags).toHaveLength(1)
      expect(session.sent).toHaveLength(0)

      store.removeEntity('door', 'objects')
      session.sent.length = 0
      const done = store.removeFlag('has-key')
      expect(done).toStrictEqual({ removed: true, previous: key })
      expect(data.flags).toStrictEqual([])
      expect(session.sent[0].kind).toBe(FLAG_REMOVE_KIND)
      expect(store.removeFlag('has-key')).toStrictEqual({ removed: false, reason: 'unknown' })
    })

    await it('pruneUnusedPickerFlags removes a "New…" flag nothing names, keeps a used or hand-made one', async () => {
      const { store, data } = makeStore(makeProjectData({ flags: [key] }))
      const id = store.createFlag('Coins', 'number')
      expect(data.flags?.map((f) => f.id)).toStrictEqual(['has-key', id])
      expect(store.pruneUnusedPickerFlags()).toStrictEqual([id])
      expect(data.flags).toStrictEqual([key])
      expect(store.pruneUnusedPickerFlags()).toStrictEqual([])
    })

    await it('createFlag stores the scope the picker asked for', async () => {
      const { store, data } = makeStore(makeProjectData({ flags: [] }))
      const perThing = store.createFlag('Chest open', 'yes-no', 'thing')
      const perGame = store.createFlag('Has the map')
      expect(data.flags?.find((f) => f.id === perThing)?.scope).toBe('thing')
      expect(data.flags?.find((f) => f.id === perGame)?.scope).toBe('game')
    })

    await it('applies remote flag ops without re-broadcasting', async () => {
      const { store, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      store.applyRemoteProjectOp(createFlagUpsertOp({ peerId: 'peer-b', seq: 0, flag: key }))
      expect(data.flags).toStrictEqual([key])
      store.applyRemoteProjectOp(createFlagRemoveOp({ peerId: 'peer-b', seq: 1, flagId: key.id }))
      expect(data.flags).toStrictEqual([])
      expect(session.sent).toHaveLength(0)
    })
  })
  await describe('ProjectStore — tasks', async () => {
    const lantern: TaskData = { id: 'lantern', title: 'Find the lantern', doneWhen: { flag: 'lit' } }

    await it('upsert and remove persist, broadcast, notify and return the undo step', async () => {
      const { store, io, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      let notified = 0
      store.on('tasks-changed', () => notified++)
      expect(store.upsertTask(lantern)?.previous).toBe(null)
      expect(store.upsertTask({ ...lantern, note: 'By the pond.' })?.previous).toStrictEqual(lantern)
      expect(GameProjectFormat.deserialize(io.writes[1].contents).tasks).toStrictEqual([
        { ...lantern, note: 'By the pond.' },
      ])
      expect(store.upsertTask({ ...lantern, title: ' ' })).toBe(null)
      expect(store.removeTask('lantern')?.note).toBe('By the pond.')
      expect(store.removeTask('lantern')).toBe(null)
      expect(data.tasks).toStrictEqual([])
      expect(session.sent.map((o) => o.kind)).toStrictEqual([TASK_UPSERT_KIND, TASK_UPSERT_KIND, TASK_REMOVE_KIND])
      expect(notified).toBe(3)
    })

    await it('applies what another person does without sending it on', async () => {
      const { store, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      const boat = { ...lantern, id: 'boat', title: 'Mend the boat' }
      store.applyRemoteProjectOp(createTaskUpsertOp({ peerId: 'peer-b', seq: 0, task: lantern }))
      store.applyRemoteProjectOp(createTaskUpsertOp({ peerId: 'peer-c', seq: 0, task: boat }))
      expect(data.tasks).toStrictEqual([lantern, boat])
      store.applyRemoteProjectOp(createTaskRemoveOp({ peerId: 'peer-b', seq: 1, taskId: 'lantern' }))
      expect(data.tasks).toStrictEqual([boat])
      expect(session.sent).toHaveLength(0)
    })

    await it('keeps a flag a task asks about, and says where it is used', async () => {
      const { store } = makeStore()
      store.upsertFlag({ id: 'lit', name: 'Lit', kind: 'yes-no', initial: false, scope: 'game' })
      store.upsertTask(lantern)
      const refused = store.removeFlag('lit')
      expect('usage' in refused && refused.usage.map(({ owner }) => [owner.kind, owner.id])).toStrictEqual([
        ['task', 'lantern'],
      ])
    })
  })
  await describe('the Tasks page — editing', async () => {
    const flagName = (title: string) => `${title}: done`

    const edits = () => {
      const made = makeStore()
      const session = makeSession()
      made.store.setCollabSession(session)
      const offers: UndoOffer[] = []
      const host = { reportTaskRemoved: (_title: string, offer: UndoOffer) => void offers.push(offer) }
      const add = (title: string) => createTask(made.store, title, flagName)?.taskId ?? ''
      const task = (id: string) => made.store.tasks().find((t) => t.id === id) as TaskData
      const titles = () => made.store.tasks().map((t) => taskTitle(t, made.data))
      const flags = () => made.store.flags().map((f) => f.name)
      return { ...made, session, offers, host, add, task, titles, flags }
    }

    await it('makes a task that waits for an item and has its own flag; the first one switches tasks on', async () => {
      const { store, io, data } = edits()
      expect(tasksOn(data)).toBe(false)
      const first = createTask(store, '  Find the lantern ', flagName)
      expect(first?.turnedOn).toBe(true)
      expect(tasksOn(data)).toBe(true)
      const [task] = store.tasks()
      const flag = `${task.id}-done`
      expect(task).toStrictEqual({
        id: task.id,
        title: 'Find the lantern',
        doneWhen: { type: 'has-item', itemId: '' },
      })
      expect(store.flags()).toStrictEqual([
        { id: flag, name: 'Find the lantern: done', kind: 'yes-no', initial: false, scope: 'game' },
      ])
      expect(GameProjectFormat.deserialize(io.writes.at(-1)?.contents ?? '').tasks).toStrictEqual([task])
      store.setGameSystemEnabled('tasks', false)
      expect(createTask(store, 'Go home', flagName)?.turnedOn).toBe(false)
      expect(tasksOn(data)).toBe(false)
    })

    await it('never lets an empty title into the file', async () => {
      const { store, io, add, task } = edits()
      expect(createTask(store, '   ', flagName)).toBe(null)
      expect(io.writes).toHaveLength(0)
      const id = add('Rest')
      const writes = io.writes.length
      expect(saveTask(store, { ...task(id), title: '  ' }, flagName)).toBe(false)
      expect(saveTask(store, { ...task(id), title: { en: '', de: 'Ruhen' } }, flagName)).toBe(false)
      expect(io.writes).toHaveLength(writes)
      expect(task(id).title).toBe('Rest')
    })

    await it('keeps the flag over a new title, and leaves a name somebody chose', async () => {
      const { store, add, task, flags } = edits()
      const id = add('Find the lantren')
      saveTask(store, { ...task(id), title: 'Find the lantern' }, flagName)
      expect(flags()).toStrictEqual(['Find the lantern: done'])
      store.upsertFlag({ ...store.flags()[0], name: 'Lantern found' })
      saveTask(store, { ...task(id), title: 'Fetch the lantern' }, flagName)
      expect(flags()).toStrictEqual(['Lantern found'])
    })

    await it('renames a flag that a friend with another language made', async () => {
      const { store, add, task, flags } = edits()
      const id = add('Blumen holen')
      store.upsertFlag({ ...store.flags()[0], name: 'Blumen holen: erledigt' })
      saveTask(store, { ...task(id), title: 'Pick ten flowers' }, flagName)
      expect(flags()).toStrictEqual(['Pick ten flowers: done'])
    })

    await it('drops the flag a task was made with once it waits for another one', async () => {
      const { store, add, task, flags } = edits()
      const id = add('Rest')
      const waitFor = (flag: string) =>
        saveTask(store, { ...task(id), doneWhen: { type: 'flag-is', flag, equals: true } }, flagName)
      const leave = () => dropLeftoverFlag(store, id, flagName)
      // Nothing chosen yet: the flag may still be what it waits for.
      leave()
      expect(flags()).toStrictEqual(['Rest: done'])
      store.upsertFlag({ id: 'slept', name: 'Slept', kind: 'yes-no', initial: false, scope: 'game' })
      waitFor('')
      leave()
      expect(flags()).toStrictEqual(['Rest: done', 'Slept'])
      waitFor('slept')
      leave()
      expect(flags()).toStrictEqual(['Slept'])
    })

    await it('keeps such a flag when it has its own name or something else uses it', async () => {
      const { store, add, task, flags } = edits()
      const [one, two] = [add('One'), add('Two')]
      const doneWhen = { type: 'flag-is', flag: `${two}-done`, equals: true } as const
      saveTask(store, { ...task(one), doneWhen }, flagName)
      saveTask(store, { ...task(two), showWhen: { ...doneWhen, flag: `${one}-done` } }, flagName)
      dropLeftoverFlag(store, one, flagName)
      expect(flags()).toStrictEqual(['One: done', 'Two: done'])
      saveTask(store, { ...task(two), showWhen: undefined }, flagName)
      store.upsertFlag({ ...store.flags()[0], name: 'My own' })
      dropLeftoverFlag(store, one, flagName)
      expect(flags()).toStrictEqual(['My own', 'Two: done'])
    })

    await it('deletes the flag with the task, and Undo brings both back to their place', async () => {
      const { store, add, titles, flags, offers, host } = edits()
      add('One')
      const two = add('Two')
      add('Three')
      expect(removeTaskWithUndo(store, host, two)).toBe(true)
      expect(titles()).toStrictEqual(['One', 'Three'])
      expect(flags()).toStrictEqual(['One: done', 'Three: done'])
      const [offer] = offers
      const stood = offer.left()
      // Somebody else moves the others: Undo leaves that alone.
      moveTask(store, store.tasks()[1].id, -1)
      expect(offer.left()).toBe(stood)
      offer.undo()
      expect(titles()).toStrictEqual(['Three', 'One', 'Two'])
      expect(flags().includes('Two: done')).toBe(true)
      expect(offer.left() === stood).toBe(false)
    })

    await it('keeps a flag that something else uses', async () => {
      const { store, add, task, flags, offers, host } = edits()
      const one = add('One')
      const two = add('Two')
      const showWhen = { type: 'flag-is', flag: `${one}-done`, equals: true } as const
      saveTask(store, { ...task(two), showWhen }, flagName)
      removeTaskWithUndo(store, host, one)
      expect(flags()).toStrictEqual(['One: done', 'Two: done'])
      offers[0].undo()
      expect(store.tasks().map((t) => t.id)).toStrictEqual([one, two])
    })

    await it('moves a task one place, and not past either end', async () => {
      const { store, add, titles } = edits()
      const one = add('One')
      add('Two')
      expect(moveTask(store, one, -1)).toBe(false)
      expect(moveTask(store, one, 1)).toBe(true)
      expect(titles()).toStrictEqual(['Two', 'One'])
      expect(moveTask(store, one, 1)).toBe(false)
    })

    await it('keeps the other languages and names the flag in the default one', async () => {
      const { store, add, task, flags } = edits()
      store.setLanguages({ default: 'en', others: ['de'] })
      const id = add('Rest')
      const title = { en: 'Rest', de: 'Ruh dich aus' }
      saveTask(store, { ...task(id), title }, flagName)
      expect(task(id).title).toStrictEqual(title)
      saveTask(store, { ...task(id), title: { ...title, en: 'Sleep' } }, flagName)
      expect(flags()).toStrictEqual(['Sleep: done'])
    })

    await it('writes a new title in the first language after another one took that place', async () => {
      const { store, add, task } = edits()
      const old = add('Rest')
      store.setLanguages({ default: 'de', others: ['en'] })
      expect(task(old).title).toBe('Rest')
      expect(task(add('Such das Seil')).title).toStrictEqual({ de: 'Such das Seil' })
    })

    await it('reaches another person: create, edit, move, delete and Undo', async () => {
      const mine = edits()
      const theirs = makeStore()
      let seen = 0
      const follow = () => {
        for (const op of mine.session.sent.slice(seen)) {
          theirs.store.applyRemoteProjectOp(JSON.parse(JSON.stringify(op)) as ProjectOp)
        }
        seen = mine.session.sent.length
        expect(theirs.store.tasks()).toStrictEqual(mine.store.tasks())
        expect(theirs.store.flags()).toStrictEqual(mine.store.flags())
        expect(tasksOn(theirs.data)).toBe(tasksOn(mine.data))
      }
      const one = mine.add('One')
      const two = mine.add('Two')
      follow()
      saveTask(mine.store, { ...mine.task(one), note: 'Look around.' }, flagName)
      follow()
      moveTask(mine.store, two, -1)
      follow()
      removeTaskWithUndo(mine.store, mine.host, two)
      follow()
      mine.offers[0].undo()
      follow()
      expect(theirs.store.tasks().map((t) => t.id)).toStrictEqual([two, one])
    })
  })

  await describe('ProjectStore — routines', async () => {
    const rest = { id: 'rest', name: 'Rest', actions: [] }

    await it('upsert and remove persist, broadcast, notify and return the undo step', async () => {
      const { store, io, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      let notified = 0
      store.on('routines-changed', () => notified++)
      expect(store.upsertRoutine(rest)?.previous).toBe(null)
      expect(store.upsertRoutine({ ...rest, name: 'Sleep' })?.previous?.name).toBe('Rest')
      expect(GameProjectFormat.deserialize(io.writes[1].contents).routines).toStrictEqual([{ ...rest, name: 'Sleep' }])
      expect(store.upsertRoutine({ ...rest, name: ' ' })).toBe(null)
      expect(store.removeRoutine('rest').removed).toBe(true)
      expect(store.removeRoutine('rest').removed).toBe(false)
      expect(data.routines).toStrictEqual([])
      expect(session.sent.map((o) => o.kind)).toStrictEqual([
        ROUTINE_UPSERT_KIND,
        ROUTINE_UPSERT_KIND,
        ROUTINE_REMOVE_KIND,
      ])
      expect(notified).toBe(3)
    })

    await it('refuses to remove a routine something calls, and says where', async () => {
      const { store, data, io } = makeStore()
      store.upsertRoutine(rest)
      store.upsertRoutine({
        id: 'night',
        name: 'Night',
        actions: [{ id: 'c', type: 'call-routine', routineId: 'rest' }],
      })
      const writes = io.writes.length
      const refused = store.removeRoutine('rest')
      expect(refused.removed).toBe(false)
      expect('usage' in refused && refused.usage.map((u) => [u.owner.kind, u.owner.id, u.actionId])).toStrictEqual([
        ['routine', 'night', 'c'],
      ])
      expect(io.writes.length).toBe(writes)
      expect(store.removeRoutine('night').removed).toBe(true)
      expect(store.removeRoutine('rest').removed).toBe(true)
      expect(data.routines).toStrictEqual([])
    })

    await it('applies remote routine ops without re-broadcasting and ignores a malformed one', async () => {
      const { store, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      store.applyRemoteProjectOp(createRoutineUpsertOp({ peerId: 'peer-b', seq: 0, routine: rest }))
      store.applyRemoteProjectOp(createRoutineUpsertOp({ peerId: 'peer-b', seq: 1, routine: { ...rest, name: '' } }))
      expect(data.routines).toStrictEqual([rest])
      store.applyRemoteProjectOp(createRoutineRemoveOp({ peerId: 'peer-b', seq: 2, routineId: rest.id }))
      expect(data.routines).toStrictEqual([])
      expect(session.sent).toHaveLength(0)
    })
  })
  await describe('ProjectStore — items', async () => {
    const potion = { id: 'potion', name: 'Potion', kind: 'thing' as const }

    await it('upsertItem persists, broadcasts item.upsert, notifies and returns the undo step', async () => {
      const { store, io, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      let notified = 0
      store.on('items-changed', () => notified++)
      expect(store.upsertItem(potion)?.previous).toBe(null)
      expect(store.upsertItem({ ...potion, name: 'Elixir' })?.previous?.name).toBe('Potion')
      expect(data.items).toStrictEqual([{ ...potion, name: 'Elixir' }])
      expect(GameProjectFormat.deserialize(io.writes[1].contents).items).toStrictEqual([{ ...potion, name: 'Elixir' }])
      expect(session.sent.map((o) => o.kind)).toStrictEqual([ITEM_UPSERT_KIND, ITEM_UPSERT_KIND])
      expect(notified).toBe(2)
      expect(store.upsertItem({ ...potion, price: -1 })).toBe(null)
    })

    await it('a swing change travels as an upsert and one undo step puts the old item back', async () => {
      const { store, io, data } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      const spear = { id: 'spear', name: 'Spear', kind: 'gear' as const, slot: 'hand' as const }
      store.upsertItem(spear)
      const changed = store.upsertItem({ ...spear, swing: 'long' })
      expect(data.items?.[0].swing).toBe('long')
      expect(changed?.previous).toStrictEqual(spear)
      store.upsertItem(changed!.previous!)
      expect(data.items).toStrictEqual([spear])
      expect(GameProjectFormat.deserialize(io.writes[2].contents).items).toStrictEqual([spear])
      expect(session.sent.map((o) => o.kind)).toStrictEqual([ITEM_UPSERT_KIND, ITEM_UPSERT_KIND, ITEM_UPSERT_KIND])
    })

    await it('removeItem removes an unused item and refuses one a chest still names', async () => {
      const chest: EntityDefinition = {
        id: 'chest',
        name: 'Chest',
        components: [{ type: 'actions', actions: [{ id: 'a', type: 'give-item', itemId: 'potion' }] }],
      }
      const { store, data } = makeStore(makeProjectData({ items: [potion], entityLibrary: [chest] }))
      const session = makeSession()
      store.setCollabSession(session)
      const refused = store.removeItem('potion')
      expect(refused.removed).toBe(false)
      expect(refused.removed === false && refused.reason === 'in-use' ? refused.usage[0] : null).toMatchObject({
        itemId: 'potion',
        via: 'give-item',
        owner: { kind: 'thing', id: 'chest' },
        mapId: null,
      })
      expect(data.items).toHaveLength(1)
      expect(session.sent).toHaveLength(0)
      store.removeEntity('chest', 'objects')
      session.sent.length = 0
      const done = store.removeItem('potion')
      expect(done).toStrictEqual({ removed: true, previous: potion })
      expect(data.items).toStrictEqual([])
      expect(session.sent[0].kind).toBe(ITEM_REMOVE_KIND)
      expect(store.removeItem('potion')).toStrictEqual({ removed: false, reason: 'unknown' })
    })

    await it('applies remote item ops without re-broadcasting, and ignores a malformed one', async () => {
      const { store, data, io } = makeStore()
      const session = makeSession()
      store.setCollabSession(session)
      store.applyRemoteProjectOp(createItemUpsertOp({ peerId: 'peer-b', seq: 0, item: potion }))
      expect(data.items).toStrictEqual([potion])
      const writes = io.writes.length
      store.applyRemoteProjectOp(
        createItemUpsertOp({ peerId: 'peer-b', seq: 1, item: { ...potion, kind: 'bogus' } as never }),
      )
      expect(io.writes.length).toBe(writes)
      store.applyRemoteProjectOp(createItemRemoveOp({ peerId: 'peer-b', seq: 2, itemId: potion.id }))
      expect(data.items).toStrictEqual([])
      expect(session.sent).toHaveLength(0)
    })
  })

  await describe('the mood of a map', async () => {
    if (!hasGLibPaths) {
      await it.skip('needs GLib paths (GJS): stores, switches on, undoes and sends a mood')
      return
    }
    const moods = (map: Partial<MapData> = {}, project: Partial<GameProjectData> = {}) => {
      const mapData = makeMapData('map-1', 'Forest', map)
      const made = makeStore(makeProjectData(project), 'ok', [mapData])
      const session = makeSession()
      made.store.setCollabSession(session)
      const on = () => made.data.gameSystems?.atmosphere?.enabled === true
      const changed: string[] = []
      made.store.on('map-mood-changed', ({ mapId }) => changed.push(mapId))
      return { ...made, session, mapData, on, changed }
    }
    const systemsOn = { gameSystems: { atmosphere: { enabled: true } } }

    await it('is stored, and the first one switches moods on; one Undo takes back both', async () => {
      const { store, io, data, mapData, on, changed } = moods()
      const made = chooseMapMood(store, 'map-1', 'night')
      expect(made?.turnedOn).toBe(true)
      expect(on()).toBe(true)
      const file = io.writes.find(({ path }) => path.endsWith('map-1.json'))
      expect(MapFormat.deserialize(file?.contents ?? '').mood).toBe('night')
      expect(changed).toStrictEqual(['map-1'])
      made?.offer.undo()
      expect('mood' in mapData).toBe(false)
      expect('atmosphere' in (data.gameSystems ?? {})).toBe(false)
    })

    await it('goes back to the mood before, and leaves the switch it did not touch', async () => {
      const { store, mapData, on } = moods({ mood: 'fog' }, systemsOn)
      const made = chooseMapMood(store, 'map-1', 'cave')
      expect(made?.turnedOn).toBe(false)
      made?.offer.undo()
      expect(mapData.mood).toBe('fog')
      expect(on()).toBe(true)
      expect(chooseMapMood(store, 'map-1', 'fog')).toBe(null)
    })

    await it('withdraws the Undo once somebody else chose another mood', async () => {
      const { store } = moods({}, systemsOn)
      const offer = chooseMapMood(store, 'map-1', 'cave')?.offer
      const was = offer?.left()
      store.maps.setMapMood('map-1', 'fog')
      expect(offer?.left() === was).toBe(false)
    })

    await it('stays in the map when moods are switched off, and can switch them on again', async () => {
      const { store, mapData, on } = moods({ mood: 'night' }, systemsOn)
      store.setGameSystemEnabled('atmosphere', false)
      expect(mapData.mood).toBe('night')
      expect(chooseMapMood(store, 'map-1', 'night')?.turnedOn).toBe(true)
      expect(on()).toBe(true)
    })

    await it('needs no switch for full light', async () => {
      const { store, mapData, on } = moods({ mood: 'night' })
      expect(chooseMapMood(store, 'map-1', null)?.turnedOn).toBe(false)
      expect('mood' in mapData).toBe(false)
      expect(turnMoodsOn(store, 'clear')).toBe(null)
      expect(on()).toBe(false)
    })

    await it('switches moods on for a zone, with a way back for the switch', async () => {
      const { store, on } = moods()
      const offer = turnMoodsOn(store, 'cave')
      expect(on()).toBe(true)
      expect(turnMoodsOn(store, 'fog')).toBe(null)
      offer?.undo()
      expect(on()).toBe(false)
    })

    await it('reaches a peer, who stores it and sends nothing back', async () => {
      const here = moods()
      const there = moods()
      chooseMapMood(here.store, 'map-1', 'night')
      for (const op of here.session.sent) there.store.applyRemoteProjectOp(op)
      expect(there.mapData.mood).toBe('night')
      expect(there.on()).toBe(true)
      expect(there.changed).toStrictEqual(['map-1'])
      expect(there.io.writes.some(({ path }) => path.endsWith('map-1.json'))).toBe(true)
      expect(there.session.sent).toHaveLength(0)
    })
  })

  await describe('the sheets of a copied piece', async () => {
    if (!hasGLibPaths) {
      await it.skip('needs GLib paths (GJS): come to the map, or stay away')
      return
    }
    const set = (sprites: number) => ({ data: { sprites: Array.from({ length: sprites }, (_, id) => ({ id })) } })
    const ref = (id: string) => ({ id, path: `../spritesets/${id}.json`, type: 'spriteset' as const, firstGid: 1 })

    /** A project with two loaded sheets and one that is only listed, and a map that has the first. */
    function town() {
      const map = { ...makeMapData('cave', 'Cave'), spriteSets: [ref('ground')] }
      const { store, data, io } = makeStore(
        makeProjectData({ spriteSets: [ref('ground'), ref('houses'), ref('broken')] }),
        'ok',
        [map],
      )
      const live = new Set<string>()
      const painted = new Set<string>()
      const resource = store.project?.resource as unknown as {
        spriteSets: Map<string, unknown>
        maps: Map<string, object>
      }
      resource.spriteSets.set('ground', set(4)).set('houses', set(9))
      Object.assign(resource.maps.get('cave') ?? {}, {
        takeSpriteSets: () => {
          for (const { id } of map.spriteSets) if (resource.spriteSets.has(id)) live.add(id)
        },
        dropSpriteSet: (id: string) => live.delete(id),
        tilesOf: () => [],
      })
      // As in the window: what is painted is on the engine's own map object until the map is saved.
      const canvas = { tilesOf: (id: string) => (painted.has(id) ? [{}] : []) }
      store.liveEngine = () =>
        ({ gameProjectResource: { getMapResource: (id: string) => (id === 'cave' ? canvas : undefined) } }) as never
      const session = makeSession()
      store.setCollabSession(session)
      return { store, data, map, live, painted, session, io }
    }

    await it('come to the map behind the ones it has, and to a friend', async () => {
      const { store, map, live, session } = town()
      store.mapSheets.attach('cave', ['houses', 'ground'])
      const [ground, houses] = map.spriteSets
      expect([ground.id, ground.firstGid, houses.id]).toStrictEqual(['ground', 1, 'houses'])
      expect(houses.firstGid > 4).toBe(true)
      expect([...live]).toStrictEqual(['ground', 'houses'])
      expect(session.sent.map(({ kind }) => kind)).toStrictEqual(['__project/map.spritesets.set'])
    })

    await it('stay in the project as long as something is drawn with one', async () => {
      const { store, data, map, io, session } = town()
      const cells = [{ x: 0, y: 0, spriteSetId: 'ground', spriteId: 1 }]
      map.layers[0].sprites = cells
      expect(store.deleteSpriteSet('ground')).toBe(null)
      expect(store.sheetUsers('ground').maps).toStrictEqual(['Cave'])
      expect([data.spriteSets.length, map.spriteSets.length, io.removes.length, session.sent.length]).toStrictEqual([
        3, 1, 0, 0,
      ])
      map.layers[0].sprites = []
      // Painted this moment, and only the engine knows.
      const releaseMap = () => {
        map.layers[0].sprites = cells
      }
      const engine = { currentMapId: 'cave', releaseMap } as unknown as ReturnType<ProjectStore['liveEngine']>
      store.liveEngine = () => engine
      expect(store.deleteSpriteSet('ground')).toBe(null)
    })

    await it('are taken off the maps that only list one', async () => {
      const { store, data, map, live, session } = town()
      live.add('ground')
      expect(store.deleteSpriteSet('ground')).not.toBe(null)
      expect(data.spriteSets.map(({ id }) => id)).toStrictEqual(['houses', 'broken'])
      expect([map.spriteSets.length, live.size]).toStrictEqual([0, 0])
      expect(session.sent.map(({ kind }) => kind)).toStrictEqual(['__project/spriteset.remove'])
    })

    await it('do not give the name of a missing one, or its numbers, to a new picture', async () => {
      const { store, data } = town()
      store.setCollabSession(null)
      const grid = { spriteWidth: 16, spriteHeight: 16, columns: 1, rows: 1, sprites: [{ id: 0, col: 0, row: 0 }] }
      const picture = (id: string) => ({ data: { version: '1', id, name: id, ...grid }, sourcePath: '/x.png' })
      const add = (id: string) => store.comingSheets.import(picture(id) as unknown as SpriteSetImportResult)
      expect((await add('broken'))?.id).toBe('broken-2')
      const last = data.spriteSets.at(-1)?.firstGid ?? 0
      expect(last > 1000).toBe(true)
    })

    await it('keep the small picture made of a drawing, not the file it came from', async () => {
      const { store, io } = town()
      store.setCollabSession(null)
      const seen: string[] = []
      io.copy = (from) => seen.push(from) > 0
      io.writeBinary = (_path, bytes) => seen.push(`${bytes.length} bytes`) > 0
      const grid = { spriteWidth: 144, spriteHeight: 192, columns: 1, rows: 1, sprites: [{ id: 0, col: 0, row: 0 }] }
      const data = {
        version: '1',
        id: 'dragon',
        name: 'Dragon',
        kind: 'character',
        ...grid,
      } as unknown as SpriteSetData
      await store.comingSheets.import({ data, sourcePath: '/dragon.png', image: new Uint8Array(7) })
      await store.comingSheets.import({ data, sourcePath: '/dragon.png' })
      expect(seen).toStrictEqual(['7 bytes', '/dragon.png'])
    })

    await it('credit a picture of your own to you, or to nobody while you have not said your name', async () => {
      const { store, data } = town()
      store.setCollabSession(null)
      const grid = { spriteWidth: 24, spriteHeight: 24, columns: 1, rows: 1, sprites: [{ id: 0, col: 0, row: 0 }] }
      const dragon = { version: '1', id: 'dragon', name: 'Dragon', kind: 'character', ...grid } as SpriteSetData
      const added = await store.comingSheets.import({ data: dragon, sourcePath: '/dragon.png' }, { isShown: true })
      const visual = { type: 'visual', spriteSetId: added?.id, spriteId: 0 }
      const creditsOf = (author: string) =>
        shownCredits(
          { ...data, entityLibrary: [{ id: 'enemy', name: 'Enemy', components: [visual] }], properties: { author } },
          { maps: [], sheet: () => dragon },
        ).map(({ id, name }) => `${id}: ${name}`)
      expect(creditsOf('Mia')).toContain('own-pictures: Mia')
      expect(creditsOf('').some((line) => /own-pictures|dragon/i.test(line))).toBe(false)
    })

    await it('go off the map again until somebody has painted with them', async () => {
      const { store, map, live, painted, session } = town()
      const offer = store.mapSheets.put('cave', 'houses')
      const was = offer?.left()
      expect(store.mapSheets.put('cave', 'houses')).toBe(null)
      expect(store.mapSheets.put('cave', 'broken')).toBe(null)
      painted.add('houses')
      expect(offer?.left() === was).toBe(false)
      painted.clear()
      expect(offer?.left() === was).toBe(true)
      offer?.undo()
      expect(map.spriteSets.map(({ id }) => id)).toStrictEqual(['ground'])
      expect([...live]).toStrictEqual(['ground'])
      expect(offer?.left() === was).toBe(false)
      expect(session.sent).toHaveLength(2)
    })

    await it('are taken off by hand when nothing of them lies there, and come back with Undo', async () => {
      const { store, data, map, live, painted, session } = town()
      painted.add('ground')
      expect(store.mapSheets.of('cave').map(({ id, tiles }) => [id, tiles])).toStrictEqual([['ground', 1]])
      expect(store.mapSheets.takeOff('cave', 'ground')).toBe(null)
      painted.clear()
      Object.assign(map, { floor: { layerId: 'ground', spriteSetId: 'ground', spriteId: 0 } })
      expect(store.mapSheets.takeOff('cave', 'ground')).toBe(null)
      Object.assign(map, { floor: undefined })
      const offer = store.mapSheets.takeOff('cave', 'ground')
      expect([map.spriteSets.length, live.size, data.spriteSets.length]).toStrictEqual([0, 0, 3])
      expect(session.sent.map(({ kind }) => kind)).toStrictEqual(['__project/map.spritesets.set'])
      expect(offer?.left()).toBe(true)
      offer?.undo()
      expect([map.spriteSets.map(({ id }) => id), offer?.left()]).toStrictEqual([['ground'], false])
    })

    await it('come and go several at once, with one way back, and stay together while one of them is used', async () => {
      const { store, map, painted } = town()
      const ids = () => map.spriteSets.map(({ id }) => id)
      const [putOn, was] = [store.mapSheets.put('cave', 'ground', 'houses'), ids()]
      // Only what is new there goes off again.
      putOn?.undo()
      expect([was, ids()]).toStrictEqual([['ground', 'houses'], ['ground']])
      store.mapSheets.put('cave', 'houses')
      painted.add('houses')
      expect([store.mapSheets.takeOff('cave', 'ground', 'houses'), ids().length]).toStrictEqual([null, 2])
      painted.clear()
      const off = store.mapSheets.takeOff('cave', 'ground', 'houses')
      expect([ids(), off?.left()]).toStrictEqual([[], true])
      off?.undo()
      expect([ids(), off?.left()]).toStrictEqual([['ground', 'houses'], false])
    })

    await it('count what is on the canvas now, not what was saved last', async () => {
      const { store, painted } = town()
      Object.assign(store.project?.resource.maps.get('cave') ?? {}, { tilesOf: () => [{}] })
      const [engine] = [store.liveEngine()]
      store.liveEngine = () => ({ ...engine, currentMapId: 'cave' }) as never
      expect([painted.size, store.mapSheets.of('cave')[0].tiles]).toStrictEqual([0, 0])
    })

    await it('stay away when the project has them no more or could not read them', async () => {
      const { store, map, session } = town()
      store.mapSheets.attach('cave', ['broken', 'gone'])
      expect(map.spriteSets.map(({ id }) => id)).toStrictEqual(['ground'])
      expect(session.sent).toHaveLength(0)
    })
  })
}
