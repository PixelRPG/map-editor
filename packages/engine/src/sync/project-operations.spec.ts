import { freePictureIds, grownSheet } from '../services/grown-sheet.ts'
import { describe, expect, it } from '@gjsify/unit'

import { GameProjectFormat } from '../format/GameProjectFormat.ts'
import type {
  EntityDefinition,
  GameProjectData,
  MapData,
  MapMood,
  MapReference,
  SpriteSetData,
  SpriteSetReference,
} from '../types/index.ts'
import {
  applyCreditsSet,
  applyLanguagesSet,
  createLanguagesSetOp,
  LANGUAGES_SET_KIND,
  applyUiSet,
  createUiSetOp,
  UI_SET_KIND,
  createCreditsSetOp,
  CREDITS_SET_KIND,
  applyEntityRemove,
  applyEntityUpsert,
  applyMapCreate,
  applyMapEditorData,
  applyMapMoodSet,
  applyMapMusicSet,
  createMapMoodSetOp,
  createMapMusicSetOp,
  MAP_MOOD_SET_KIND,
  MAP_MUSIC_SET_KIND,
  applyMapSpriteSetsSet,
  applyMapRemove,
  applyMapRename,
  applyMoreHeroesSet,
  applyPlayerSet,
  applyGameSystemsSet,
  applyProjectMetaUpdate,
  applySpriteSetReference,
  applySpriteSetRemove,
  applySpriteSetUpdate,
  applyStartupSet,
  chunkMapCreate,
  chunkSpriteSetAdd,
  createEntityRemoveOp,
  createEntityUpsertOp,
  createMapEditorDataOp,
  createMapSpriteSetsSetOp,
  createMapRemoveOp,
  createMapRenameOp,
  createPlayerSetOp,
  createProjectMetaUpdateOp,
  createSpriteSetPixelsOp,
  createSpriteSetRemoveOp,
  createSpriteSetUpdateOp,
  createStartupSetOp,
  ENTITY_REMOVE_KIND,
  ENTITY_UPSERT_KIND,
  isProjectOp,
  MAP_CREATE_CHUNK_KIND,
  type MapCreateChunkOp,
  type MapCreatePayload,
  MapCreateReassembler,
  MAP_EDITOR_DATA_KIND,
  MAP_SPRITESETS_SET_KIND,
  MAP_REMOVE_KIND,
  MAP_RENAME_KIND,
  PLAYER_SET_KIND,
  STARTUP_SET_KIND,
  createGameSystemsSetOp,
  GAME_SYSTEMS_SET_KIND,
  PROJECT_META_UPDATE_KIND,
  PROJECT_OP_PREFIX,
  SPRITESET_PIXELS_KIND,
  SPRITESET_REMOVE_KIND,
  type SpriteSetAddChunkOp,
  type SpriteSetAddPayload,
  SpriteSetAddReassembler,
} from './project-operations.ts'
import { ValueOrder } from './project-values.ts'

function spriteSetData(id: string, _imageBase64Len = 8): SpriteSetData {
  return {
    version: '1.0.0',
    id,
    name: id,
    image: { id: 'main', path: `${id}.png`, type: 'image' },
    spriteWidth: 16,
    spriteHeight: 16,
    columns: 1,
    rows: 1,
    sprites: [{ id: 0, col: 0, row: 0 }],
  } as SpriteSetData
}

function stamp(op: Omit<SpriteSetAddChunkOp, 'peerId' | 'seq'>, seq: number): SpriteSetAddChunkOp {
  return { ...op, peerId: 'host', seq } as SpriteSetAddChunkOp
}

function entity(id: string, extra: Partial<EntityDefinition> = {}): EntityDefinition {
  return {
    id,
    name: id,
    components: [{ type: 'visual', spriteSetId: 'people-child', spriteId: 0 }],
    editorData: { template: 'character' },
    ...extra,
  }
}

function projectData(entityLibrary: EntityDefinition[], playerActorId?: string): GameProjectData {
  return {
    id: 'p',
    name: 'P',
    version: '1',
    spriteSets: [],
    maps: [],
    startup: { initialMapId: 'm' },
    entityLibrary,
    playerActorId,
  } as unknown as GameProjectData
}

export default async () => {
  await describe('PROJECT_OP_PREFIX + kinds', async () => {
    await it('exposes the prefix and the entity kinds under it', async () => {
      expect(PROJECT_OP_PREFIX).toBe('__project/')
      expect(ENTITY_UPSERT_KIND.startsWith(PROJECT_OP_PREFIX)).toBe(true)
      expect(ENTITY_REMOVE_KIND.startsWith(PROJECT_OP_PREFIX)).toBe(true)
      expect(PLAYER_SET_KIND.startsWith(PROJECT_OP_PREFIX)).toBe(true)
    })
  })

  await describe('isProjectOp', async () => {
    await it('recognises project ops + rejects commands / session-protocol / junk', async () => {
      expect(isProjectOp({ kind: ENTITY_UPSERT_KIND, payload: {}, peerId: 'a', seq: 0 })).toBe(true)
      expect(isProjectOp({ kind: PLAYER_SET_KIND, payload: {}, peerId: 'a', seq: 0 })).toBe(true)
      expect(isProjectOp({ kind: '__project/future', payload: {}, peerId: 'a', seq: 0 })).toBe(true)
      expect(isProjectOp({ kind: 'tile.paint', payload: {}, peerId: 'a', seq: 0 })).toBe(false)
      expect(isProjectOp({ kind: '__session/snapshot-request', payload: {}, peerId: 'a', seq: 0 })).toBe(false)
      expect(isProjectOp(null)).toBe(false)
      expect(isProjectOp({ kind: 123 })).toBe(false)
    })
  })

  await describe('builders', async () => {
    await it('build typed envelopes', async () => {
      const up = createEntityUpsertOp({ peerId: 'p1', seq: 4, entity: entity('hero') })
      expect(up.kind).toBe(ENTITY_UPSERT_KIND)
      expect(up.payload.entity.id).toBe('hero')
      expect(isProjectOp(up)).toBe(true)

      const rm = createEntityRemoveOp({ peerId: 'p1', seq: 5, entityId: 'hero' })
      expect(rm.kind).toBe(ENTITY_REMOVE_KIND)
      expect(rm.payload.entityId).toBe('hero')
      expect(isProjectOp(rm)).toBe(true)

      const ps = createPlayerSetOp({ peerId: 'p1', seq: 6, playerActorId: 'hero' })
      expect(ps.kind).toBe(PLAYER_SET_KIND)
      expect(ps.payload.playerActorId).toBe('hero')
      expect(isProjectOp(ps)).toBe(true)
    })
  })

  await describe('applyEntityUpsert', async () => {
    await it('appends a new entity', async () => {
      const data = projectData([entity('a')])
      applyEntityUpsert(data, entity('b'))
      expect(data.entityLibrary?.map((e) => e.id)).toStrictEqual(['a', 'b'])
    })

    await it('replaces an existing entity by id', async () => {
      const data = projectData([entity('a', { name: 'Old' })])
      applyEntityUpsert(data, entity('a', { name: 'New' }))
      expect(data.entityLibrary?.length).toBe(1)
      expect(data.entityLibrary?.[0].name).toBe('New')
    })

    await it('is idempotent', async () => {
      const data = projectData([])
      applyEntityUpsert(data, entity('a'))
      applyEntityUpsert(data, entity('a'))
      expect(data.entityLibrary?.length).toBe(1)
    })
  })

  await describe('a step that one puts into an answer while the other changes it', async () => {
    const say = (text: string) => ({ id: 'say', type: 'show-text', text })
    const ask = (id: string, ...yes: unknown[]) => ({
      id,
      type: 'ask',
      prompt: `${id}?`,
      options: [
        { id: 'yes', label: 'Yes', actions: yes },
        { id: 'no', label: 'No', actions: [] },
      ],
    })
    const before = [say('Hello'), ask('help', ask('swim'))]
    const moved = [ask('help', ask('swim', say('Hello')))]
    const changed = [say('Good day'), ask('help', ask('swim'))]

    await it('stands in one list only, and the thing can still be saved', async () => {
      const ann = (actions: unknown) => entity('ann', { components: [{ type: 'actions', actions }] } as never)
      for (const [first, second] of [
        [moved, changed],
        [changed, moved],
      ]) {
        const data = projectData([ann(first)])
        const stored = applyEntityUpsert(data, ann(second), ann(before))
        expect(GameProjectFormat.entityError(stored)).toBe(null)
        expect(stored).toStrictEqual(ann(second))
      }
    })

    await it('leaves what two people change at different depths of a talk', async () => {
      const ann = (actions: unknown) => entity('ann', { components: [{ type: 'actions', actions }] } as never)
      const deep = [say('Hello'), ask('help', ask('swim', { id: 'boat', type: 'show-text', text: 'Take the boat' }))]
      const both = [say('Good day'), ...deep.slice(1)]
      expect(applyEntityUpsert(projectData([ann(deep)]), ann(changed), ann(before))).toStrictEqual(ann(both))
      expect(applyEntityUpsert(projectData([ann(changed)]), ann(deep), ann(before))).toStrictEqual(ann(both))
    })
  })

  await describe('applyEntityRemove + applyPlayerSet', async () => {
    await it('drops the matching entity + leaves the rest', async () => {
      const data = projectData([entity('a'), entity('b')])
      applyEntityRemove(data, 'a')
      expect(data.entityLibrary?.map((e) => e.id)).toStrictEqual(['b'])
    })

    await it('clears playerActorId when the removed entity was the player', async () => {
      const data = projectData([entity('a')], 'a')
      applyEntityRemove(data, 'a')
      expect(data.playerActorId).toBe(undefined)
    })

    await it('leaves everybody their place when a further hero is removed, and who comes back is them again', async () => {
      const data = projectData([entity('a'), entity('b'), entity('c')])
      applyEntityRemove(data, 'c')
      expect('moreHeroes' in data).toBe(false)
      data.moreHeroes = ['a', 'b']
      applyEntityRemove(data, 'a')
      expect(data.moreHeroes).toStrictEqual(['a', 'b'])
    })

    await it('more-heroes.set names one further player and leaves the others alone', async () => {
      const data = projectData([entity('a'), entity('b')])
      const set = (player: number, entityId: string | null) => {
        const changed = applyMoreHeroesSet(data, { player, entityId })
        return [changed, data.moreHeroes]
      }
      expect(set(4, 'b')).toStrictEqual([true, ['', '', 'b']])
      expect(set(4, 'b')).toStrictEqual([false, ['', '', 'b']])
      expect(set(2, 'a')).toStrictEqual([true, ['a', '', 'b']])
      expect(set(4, null)).toStrictEqual([true, ['a']])
      for (const player of [0, 1, 5, 2.5]) expect(set(player, 'b')).toStrictEqual([false, ['a']])
      expect(set(2, null)).toStrictEqual([true, undefined])
      expect('moreHeroes' in data).toBe(false)
    })

    await it('more-heroes.set says when it wrote over what somebody else chose', async () => {
      const data = projectData([entity('a'), entity('b')])
      data.moreHeroes = ['a']
      let told = 0
      const tell = () => void told++
      applyMoreHeroesSet(data, { player: 3, entityId: 'b', before: null }, tell)
      expect(told).toBe(0)
      applyMoreHeroesSet(data, { player: 2, entityId: 'b', before: null }, tell)
      expect(told).toBe(1)
      expect(data.moreHeroes).toStrictEqual(['b', 'b'])
    })

    await it('player.set sets and clears the player', async () => {
      const data = projectData([entity('a')])
      applyPlayerSet(data, 'a')
      expect(data.playerActorId).toBe('a')
      applyPlayerSet(data, null)
      expect(data.playerActorId).toBe(undefined)
    })
  })

  await describe('meta.update', async () => {
    await it('builds a project op recognised by isProjectOp', async () => {
      const op = createProjectMetaUpdateOp({ peerId: 'p1', seq: 1, name: 'Renamed', properties: { author: 'alice' } })
      expect(op.kind).toBe(PROJECT_META_UPDATE_KIND)
      // Lock the literal wire string — a peer on the other side matches on it.
      expect(op.kind).toBe('__project/meta.update')
      expect(PROJECT_META_UPDATE_KIND.startsWith(PROJECT_OP_PREFIX)).toBe(true)
      expect(isProjectOp(op)).toBe(true)
    })

    await it('send → apply replaces name + the whole properties bag', async () => {
      const data = projectData([])
      data.properties = { author: 'old', stale: 'gone' }
      const op = createProjectMetaUpdateOp({
        peerId: 'p1',
        seq: 2,
        name: 'New Name',
        properties: { author: 'alice', defaultTileSize: 32 },
      })
      applyProjectMetaUpdate(data, op.payload)
      expect(data.name).toBe('New Name')
      // Replace-on-apply: the whole bag lands, stale keys drop.
      expect(data.properties).toStrictEqual({ author: 'alice', defaultTileSize: 32 })
    })

    await it('is idempotent — applying twice equals applying once', async () => {
      const data = projectData([])
      const op = createProjectMetaUpdateOp({ peerId: 'p1', seq: 3, name: 'Twice', properties: { version: '2.0' } })
      applyProjectMetaUpdate(data, op.payload)
      const once = { name: data.name, properties: { ...data.properties } }
      applyProjectMetaUpdate(data, op.payload)
      expect(data.name).toBe(once.name)
      expect(data.properties).toStrictEqual(once.properties)
    })
  })

  await describe('systems.set', async () => {
    await it('builds a project op recognised by isProjectOp', async () => {
      const op = createGameSystemsSetOp({ peerId: 'p1', seq: 1, gameSystems: { 'combat-action': { enabled: true } } })
      expect(op.kind).toBe(GAME_SYSTEMS_SET_KIND)
      // Lock the literal wire string — a peer on the other side matches on it.
      expect(op.kind).toBe('__project/systems.set')
      expect(GAME_SYSTEMS_SET_KIND.startsWith(PROJECT_OP_PREFIX)).toBe(true)
      expect(isProjectOp(op)).toBe(true)
    })

    await it('send → apply replaces the whole record, keeping disabled entries', async () => {
      // `enabled: false` is dormancy, not deletion — the record is what
      // remembers a system was switched off rather than never known.
      const data = projectData([])
      data.gameSystems = { 'combat-action': { enabled: true } }
      const op = createGameSystemsSetOp({
        peerId: 'p1',
        seq: 2,
        gameSystems: { 'combat-action': { enabled: false, config: { pace: 2 } } },
      })
      applyGameSystemsSet(data, op.payload.gameSystems)
      expect(data.gameSystems).toStrictEqual({ 'combat-action': { enabled: false, config: { pace: 2 } } })
    })

    await it('is idempotent — applying twice equals applying once', async () => {
      const data = projectData([])
      const op = createGameSystemsSetOp({ peerId: 'p1', seq: 3, gameSystems: { economy: { enabled: true } } })
      applyGameSystemsSet(data, op.payload.gameSystems)
      const once = { ...data.gameSystems }
      applyGameSystemsSet(data, op.payload.gameSystems)
      expect(data.gameSystems).toStrictEqual(once)
    })

    await it('leaves no record behind when the sender has none', async () => {
      const data = projectData([])
      const before = structuredClone(data)
      applyGameSystemsSet(data, { economy: { enabled: true } })
      applyGameSystemsSet(data, {})
      expect(data).toStrictEqual(before)
    })
  })

  await describe('languages.set', async () => {
    const languages = { default: 'en', others: ['de'] }

    await it('builds a project op recognised by isProjectOp', async () => {
      const op = createLanguagesSetOp({ peerId: 'p1', seq: 1, languages })
      expect(op.kind).toBe(LANGUAGES_SET_KIND)
      expect(op.kind).toBe('__project/languages.set')
      expect(isProjectOp(op)).toBe(true)
    })

    await it('send → apply replaces the block, survives a JSON wire round-trip, is idempotent', async () => {
      const data = projectData([])
      const op = createLanguagesSetOp({ peerId: 'p1', seq: 2, languages })
      const wire = JSON.parse(JSON.stringify(op)) as typeof op
      expect(applyLanguagesSet(data, wire.payload.languages)).toBe(true)
      expect(applyLanguagesSet(data, wire.payload.languages)).toBe(true)
      expect(data.languages).toStrictEqual(languages)
    })

    await it('rejects a malformed payload and leaves the project untouched', async () => {
      const data = projectData([])
      data.languages = languages
      for (const bad of [
        { default: 'en', others: ['en'] },
        { default: 'en', others: ['de', 'de'] },
        { default: 'English', others: [] },
        { default: 'en', others: ['<script>'] },
        { default: 'en' },
        'en',
        null,
      ]) {
        expect(applyLanguagesSet(data, bad)).toBe(false)
      }
      expect(data.languages).toStrictEqual(languages)
    })
  })

  await describe('languages.set — the language of plain strings', async () => {
    const english = { default: 'en', others: ['de', 'fr'] }
    const german = { default: 'de', others: ['en', 'fr'] }
    const french = { default: 'fr', others: ['en', 'de'] }

    await it('is recorded once, when another language first becomes the default', async () => {
      const data = projectData([])
      expect(applyLanguagesSet(data, english)).toBe(true)
      expect('plainTextLanguage' in data).toBe(false)
      for (const next of [german, french, english, german]) {
        applyLanguagesSet(data, next)
        expect(data.plainTextLanguage).toBe('en')
      }
    })

    await it('travels with the list, and stays when an older version sends the list alone', async () => {
      const data = projectData([])
      const op = createLanguagesSetOp({ peerId: 'p', seq: 1, languages: german, plainTextLanguage: 'en' })
      const { payload } = JSON.parse(JSON.stringify(op)) as typeof op
      expect(applyLanguagesSet(data, payload.languages, payload.plainTextLanguage)).toBe(true)
      expect(data.plainTextLanguage).toBe('en')
      const old = createLanguagesSetOp({ peerId: 'p', seq: 2, languages: french })
      expect(old.payload).toStrictEqual({ languages: french })
      applyLanguagesSet(data, old.payload.languages)
      expect(data.plainTextLanguage).toBe('en')
    })

    await it('is the same for two people whose swaps cross', async () => {
      const [one, two] = [projectData([]), projectData([])]
      for (const data of [one, two]) data.languages = english
      applyLanguagesSet(one, german)
      applyLanguagesSet(two, french)
      applyLanguagesSet(one, french, two.plainTextLanguage)
      applyLanguagesSet(two, german, 'en')
      expect([one.plainTextLanguage, two.plainTextLanguage]).toStrictEqual(['en', 'en'])
    })

    await it('refuses a language that is none', async () => {
      const data = projectData([])
      for (const bad of ['<script>', 7, null]) expect(applyLanguagesSet(data, german, bad)).toBe(false)
      expect('languages' in data || 'plainTextLanguage' in data).toBe(false)
    })
  })

  await describe('ui.set', async () => {
    const skin = { base: 'plain', tint: '#336699', palette: { text: '#ffffff' } }

    await it('builds a project op, so a peer without this kind ignores it', async () => {
      const op = createUiSetOp({ peerId: 'p1', seq: 1, section: 'skin', value: skin })
      expect(op.kind).toBe(UI_SET_KIND)
      expect(op.kind).toBe('__project/ui.set')
      expect(isProjectOp(op)).toBe(true)
    })

    await it('survives a JSON wire round-trip and applies twice like once', async () => {
      const data = projectData([])
      const op = createUiSetOp({ peerId: 'p1', seq: 2, section: 'skin', value: skin })
      const wire = JSON.parse(JSON.stringify(op)) as typeof op
      expect(applyUiSet(data, wire.payload)).toBe(true)
      expect(applyUiSet(data, wire.payload)).toBe(true)
      expect(data.ui).toStrictEqual({ skin })
    })

    await it('null clears the section and leaves no ui key behind', async () => {
      const data = projectData([])
      const before = JSON.stringify(data)
      applyUiSet(data, { section: 'skin', value: skin })
      expect(applyUiSet(data, { section: 'skin', value: null })).toBe(true)
      expect(applyUiSet(data, { section: 'skin', value: null })).toBe(true)
      expect(JSON.stringify(data)).toBe(before)
    })

    await it('keeps the sections and skins of a newer editor', async () => {
      const data = projectData([])
      const screen = { mode: 'fixed' }
      data.ui = { screen } as never
      const newer = { base: 'from-the-future', glow: 2 }
      expect(applyUiSet(data, { section: 'skin', value: newer })).toBe(true)
      expect(data.ui).toStrictEqual({ screen, skin: newer } as never)
      expect(applyUiSet(data, { section: 'skin', value: null })).toBe(true)
      expect(data.ui).toStrictEqual({ screen } as never)
    })

    await it('ignores an unknown section and a malformed payload', async () => {
      const data = projectData([])
      data.ui = { skin }
      for (const bad of [
        { section: 'screen', value: { mode: 'fixed' } },
        { section: 'hud', value: { health: 'top-right' } },
        { section: 'hud', value: { health: { hidden: 'yes' } } },
        { section: 'hud', value: { health: { anchor: 'center' } } },
        { section: 'hud', value: ['health'] },
        { section: '__proto__', value: { polluted: true } },
        { section: 'skin' },
        { section: 'skin', value: 'wood' },
        { section: 'skin', value: { base: 'plain', tint: 'red' } },
        { section: 'skin', value: { base: 'plain', image: { id: 'x', type: 'image', path: '../../x.png' } } },
        undefined,
        null,
      ]) {
        expect(applyUiSet(data, bad)).toBe(false)
      }
      expect(data.ui).toStrictEqual({ skin })
    })

    await it('replaces the HUD section whole, with the slots and keys of a newer editor', async () => {
      const data = projectData([])
      data.ui = { skin }
      const hud = { health: { hidden: true }, gold: { anchor: 'bottom-left', size: 2 }, stamina: { hidden: false } }
      const op = createUiSetOp({ peerId: 'p1', seq: 3, section: 'hud', value: hud as never })
      expect(applyUiSet(data, JSON.parse(JSON.stringify(op)).payload)).toBe(true)
      expect(data.ui).toStrictEqual({ skin, hud } as never)
      expect(applyUiSet(data, { section: 'hud', value: { gold: {} } })).toBe(true)
      expect(data.ui).toStrictEqual({ skin, hud: { gold: {} } })
      expect(applyUiSet(data, { section: 'hud', value: null })).toBe(true)
      expect(data.ui).toStrictEqual({ skin })
    })

    await it('repairs a ui that is not an object', async () => {
      for (const broken of ['dark', ['dark'], null, 4]) {
        const data = projectData([])
        data.ui = broken as never
        expect(applyUiSet(data, { section: 'skin', value: skin })).toBe(true)
        expect(data.ui).toStrictEqual({ skin })
      }
    })
  })

  await describe('credits.set', async () => {
    const credit = { id: 'c1', role: 'art' as const, name: 'Tiles', license: 'CC0', url: 'https://example.org' }

    await it('builds a project op recognised by isProjectOp', async () => {
      const op = createCreditsSetOp({ peerId: 'p1', seq: 1, credits: [credit] })
      expect(op.kind).toBe(CREDITS_SET_KIND)
      expect(op.kind).toBe('__project/credits.set')
      expect(isProjectOp(op)).toBe(true)
    })

    await it('send → apply replaces the whole list, survives a JSON wire round-trip', async () => {
      const data = projectData([])
      data.credits = [{ id: 'old', role: 'code', name: 'Old' }]
      const op = createCreditsSetOp({ peerId: 'p1', seq: 2, credits: [credit] })
      const wire = JSON.parse(JSON.stringify(op)) as typeof op
      applyCreditsSet(data, wire.payload.credits)
      expect(data.credits).toStrictEqual([credit])
    })

    await it('is idempotent — applying twice equals applying once', async () => {
      const data = projectData([])
      applyCreditsSet(data, [credit])
      const once = structuredClone(data.credits)
      applyCreditsSet(data, [credit])
      expect(data.credits).toStrictEqual(once)
    })

    await it('keeps what a newer version of the app says about it', async () => {
      const data = projectData([])
      const newer = { ...credit, pronouns: 'they' }
      applyCreditsSet(data, [newer])
      expect(data.credits).toStrictEqual([newer] as typeof data.credits)
    })

    await it('an empty list clears the credits', async () => {
      const data = projectData([])
      applyCreditsSet(data, [credit])
      applyCreditsSet(data, [])
      expect(data.credits).toStrictEqual([])
    })

    await it('drops invalid peer entries instead of trusting them', async () => {
      const data = projectData([])
      applyCreditsSet(data, [
        credit,
        { ...credit, id: 'bad-url', url: 'javascript:alert(1)' },
        { ...credit, id: 'bad-role', role: 'painter' },
        credit,
        'garbage',
      ])
      expect(data.credits).toStrictEqual([credit])
    })
  })

  await describe('map.editor-data', async () => {
    function mapData(id: string): MapData {
      return {
        id,
        version: '1',
        tileWidth: 16,
        tileHeight: 16,
        columns: 4,
        rows: 4,
        layers: [],
      }
    }

    await it('builds a project op recognised by isProjectOp', async () => {
      const op = createMapEditorDataOp({ peerId: 'p1', seq: 1, mapId: 'overworld', editorData: { atlasX: 5 } })
      expect(op.kind).toBe(MAP_EDITOR_DATA_KIND)
      // Lock the literal wire string — a peer on the other side matches on it.
      expect(op.kind).toBe('__project/map.editor-data')
      expect(MAP_EDITOR_DATA_KIND.startsWith(PROJECT_OP_PREFIX)).toBe(true)
      expect(isProjectOp(op)).toBe(true)
    })

    await it('send → apply lands atlasX/atlasY on the right map only', async () => {
      const overworld = mapData('overworld')
      const dungeon = mapData('dungeon')
      const op = createMapEditorDataOp({
        peerId: 'p1',
        seq: 2,
        mapId: 'dungeon',
        editorData: { atlasX: 320, atlasY: 40 },
      })
      const patched = applyMapEditorData([overworld, dungeon], op.payload)
      expect(patched).toBe(dungeon)
      expect(dungeon.editorData?.atlasX).toBe(320)
      expect(dungeon.editorData?.atlasY).toBe(40)
      expect(overworld.editorData).toBeUndefined()
    })

    await it('merges shallowly — future editor-data keys survive an atlas patch', async () => {
      const map = mapData('m')
      map.editorData = { atlasX: 1, atlasY: 2, camera: { x: 0, y: 0, zoom: 2 } }
      applyMapEditorData([map], { mapId: 'm', editorData: { atlasX: 30, atlasY: 40 } })
      expect(map.editorData).toStrictEqual({ atlasX: 30, atlasY: 40, camera: { x: 0, y: 0, zoom: 2 } })
    })

    await it('is idempotent — applying twice equals applying once', async () => {
      const map = mapData('m')
      const payload = { mapId: 'm', editorData: { atlasX: 7, atlasY: 9 } }
      applyMapEditorData([map], payload)
      const once = { ...map.editorData }
      applyMapEditorData([map], payload)
      expect(map.editorData).toStrictEqual(once)
    })

    await it('ignores an op for a map this peer lacks', async () => {
      const map = mapData('m')
      const patched = applyMapEditorData([map], { mapId: 'unknown', editorData: { atlasX: 1 } })
      expect(patched).toBeNull()
      expect(map.editorData).toBeUndefined()
    })
  })

  await describe('map.music.set', async () => {
    const bare = (id: string): MapData => ({
      id,
      version: '1',
      tileWidth: 16,
      tileHeight: 16,
      columns: 4,
      rows: 4,
      layers: [],
    })

    await it('locks the wire string and is a project op', async () => {
      const op = createMapMusicSetOp({ peerId: 'p', seq: 1, mapId: 'm', music: { soundId: 'a' } })
      expect(op.kind).toBe('__project/map.music.set')
      expect(MAP_MUSIC_SET_KIND).toBe(op.kind)
      expect(isProjectOp(op)).toBe(true)
    })

    await it('sets, replaces and clears the music of the right map only', async () => {
      const a = bare('a')
      const b = bare('b')
      expect(applyMapMusicSet([a, b], { mapId: 'b', music: { soundId: 'x', volume: 0.5 } })).toBe(b)
      expect(b.music).toStrictEqual({ soundId: 'x', volume: 0.5 })
      expect(a.music).toBeUndefined()
      applyMapMusicSet([a, b], { mapId: 'b', music: null })
      expect(b.music).toBeUndefined()
    })

    await it('is idempotent and rejects a malformed value or an unknown map', async () => {
      const m = bare('m')
      const payload = { mapId: 'm', music: { soundId: 'x' } }
      applyMapMusicSet([m], payload)
      applyMapMusicSet([m], payload)
      expect(m.music).toStrictEqual({ soundId: 'x' })
      expect(applyMapMusicSet([m], { mapId: 'm', music: { soundId: '' } })).toBeNull()
      expect(applyMapMusicSet([m], { mapId: 'm', music: { soundId: 'y', volume: 2 } })).toBeNull()
      expect(m.music).toStrictEqual({ soundId: 'x' })
      expect(applyMapMusicSet([m], { mapId: 'nope', music: null })).toBeNull()
    })
  })

  await describe('map.mood.set', async () => {
    const bare = (id: string): MapData => ({
      id,
      version: '1',
      tileWidth: 16,
      tileHeight: 16,
      columns: 4,
      rows: 4,
      layers: [],
    })

    await it('locks the wire string and is a project op', async () => {
      const op = createMapMoodSetOp({ peerId: 'p', seq: 1, mapId: 'm', mood: 'night' })
      expect(op.kind).toBe('__project/map.mood.set')
      expect(MAP_MOOD_SET_KIND).toBe(op.kind)
      expect(isProjectOp(op)).toBe(true)
    })

    await it('sets, replaces and clears the mood of the right map only', async () => {
      const a = bare('a')
      const b = bare('b')
      expect(applyMapMoodSet([a, b], { mapId: 'b', mood: 'night' })).toBe(b)
      applyMapMoodSet([a, b], { mapId: 'b', mood: 'fog' })
      expect(b.mood).toBe('fog')
      expect('mood' in a).toBe(false)
      applyMapMoodSet([a, b], { mapId: 'b', mood: null })
      expect('mood' in b).toBe(false)
    })

    await it('keeps a mood of a newer build, and refuses what is no name or no map', async () => {
      const m = bare('m')
      applyMapMoodSet([m], { mapId: 'm', mood: 'aurora' as MapMood })
      expect(m.mood).toBe('aurora')
      for (const mood of [undefined, '', 3, {}]) {
        expect(applyMapMoodSet([m], { mapId: 'm', mood: mood as unknown as MapMood })).toBeNull()
      }
      expect(applyMapMoodSet([m], { mapId: 'nope', mood: 'fog' })).toBeNull()
      expect(m.mood).toBe('aurora')
    })
  })

  await describe('map.spritesets.set', async () => {
    const ref = (id: string, firstGid: number) => ({
      id,
      path: `./spritesets/${id}.json`,
      type: 'spriteset' as const,
      firstGid,
    })
    const bare = (id: string) =>
      ({
        id,
        name: id,
        version: '1.0.0',
        tileWidth: 16,
        tileHeight: 16,
        columns: 4,
        rows: 4,
        layers: [],
      }) as unknown as MapData

    await it('builds a project op with the locked wire string', async () => {
      const op = createMapSpriteSetsSetOp({ peerId: 'p1', seq: 1, mapId: 'm', spriteSets: [ref('a', 1)] })
      expect(op.kind).toBe(MAP_SPRITESETS_SET_KIND)
      expect(op.kind).toBe('__project/map.spritesets.set')
      expect(isProjectOp(op)).toBe(true)
    })

    await it('send → apply replaces the list on the right map only', async () => {
      const a = bare('a')
      const b = bare('b')
      const op = createMapSpriteSetsSetOp({ peerId: 'p1', seq: 2, mapId: 'b', spriteSets: [ref('x', 1), ref('y', 65)] })
      expect(applyMapSpriteSetsSet([a, b], op.payload)).toBe(b)
      expect(b.spriteSets?.map((r) => r.id)).toStrictEqual(['x', 'y'])
      expect(a.spriteSets).toBeUndefined()
    })

    await it('is idempotent and drops malformed or duplicate entries', async () => {
      const m = bare('m')
      const payload = {
        mapId: 'm',
        spriteSets: [ref('x', 1), ref('x', 9), { id: 3 }, null, { ...ref('z', 1), firstGid: Number.NaN }],
      }
      applyMapSpriteSetsSet([m], payload)
      const once = JSON.stringify(m.spriteSets)
      applyMapSpriteSetsSet([m], payload)
      expect(JSON.stringify(m.spriteSets)).toBe(once)
      expect(m.spriteSets?.map((r) => r.id)).toStrictEqual(['x'])
      expect(m.spriteSets?.[0].firstGid).toBe(1)
    })

    await it('drops refs with an unsafe path or an id that is not one safe segment', async () => {
      const m = bare('m')
      const bad = [
        { ...ref('a', 1), path: '../../x.json' },
        { ...ref('b', 1), path: '/etc/x.json' },
        { ...ref('c', 1), path: 'C:\\x.json' },
        ref('d/e', 1),
        ref('..', 1),
        ref('ok', 1),
      ]
      applyMapSpriteSetsSet([m], { mapId: 'm', spriteSets: bad })
      expect(m.spriteSets?.map((r) => r.id)).toStrictEqual(['ok'])
    })

    await it('keeps the way a map file names its sets', async () => {
      const m = bare('m')
      const refs = [{ ...ref('a', 1), path: '../spritesets/a.json' }]
      applyMapSpriteSetsSet([m], { mapId: 'm', spriteSets: refs })
      expect(m.spriteSets).toStrictEqual(refs)
    })

    await it('says what the list was before, for whoever added a sheet meanwhile', async () => {
      const { payload } = createMapSpriteSetsSetOp({
        peerId: 'p1',
        seq: 1,
        mapId: 'm',
        spriteSets: [ref('a', 1), ref('b', 9)],
        before: [ref('a', 1)],
      })
      expect(payload.before).toStrictEqual([ref('a', 1)])
    })

    await it('ignores an op for a map this peer lacks', async () => {
      expect(applyMapSpriteSetsSet([bare('m')], { mapId: 'nope', spriteSets: [] })).toBeNull()
    })
  })

  await describe('chunkSpriteSetAdd + SpriteSetAddReassembler', async () => {
    await it('round-trips a small payload through a single chunk', async () => {
      const payload: SpriteSetAddPayload = { data: spriteSetData('hero'), imageBase64: 'AAAA' }
      const chunks = chunkSpriteSetAdd({ transferId: 'host:0', payload })
      expect(chunks.length).toBe(1)
      expect(isProjectOp(stamp(chunks[0], 0))).toBe(true)

      const re = new SpriteSetAddReassembler()
      const result = re.accept(stamp(chunks[0], 0))
      expect(result).not.toBeNull()
      expect(result?.data.id).toBe('hero')
      expect(result?.imageBase64).toBe('AAAA')
    })

    await it('splits a large payload into many chunks + reassembles', async () => {
      // 40 KiB of base64 forces >1 chunk (16 KiB budget each).
      const payload: SpriteSetAddPayload = { data: spriteSetData('big'), imageBase64: 'A'.repeat(40 * 1024) }
      const chunks = chunkSpriteSetAdd({ transferId: 'host:1', payload })
      expect(chunks.length).toBeGreaterThan(1)
      expect(chunks.every((c) => c.payload.totalChunks === chunks.length)).toBe(true)

      const re = new SpriteSetAddReassembler()
      let result: SpriteSetAddPayload | null = null
      for (let i = 0; i < chunks.length; i++) {
        result = re.accept(stamp(chunks[i], i)) ?? result
      }
      expect(result).not.toBeNull()
      expect(result?.data.id).toBe('big')
      expect(result?.imageBase64.length).toBe(40 * 1024)
    })

    await it('reassembles out-of-order chunks', async () => {
      const payload: SpriteSetAddPayload = { data: spriteSetData('ooo'), imageBase64: 'B'.repeat(40 * 1024) }
      const chunks = chunkSpriteSetAdd({ transferId: 'host:2', payload }).map((c, i) => stamp(c, i))
      const re = new SpriteSetAddReassembler()
      // Feed reversed; only the final (completing) chunk yields a payload.
      const reversed = [...chunks].reverse()
      let result: SpriteSetAddPayload | null = null
      for (const c of reversed) result = re.accept(c) ?? result
      expect(result?.data.id).toBe('ooo')
      expect(result?.imageBase64.length).toBe(40 * 1024)
    })
  })

  await describe('applySpriteSetUpdate', async () => {
    await it('takes over only what the edit changed', async () => {
      const before = { ...spriteSetData('forest'), terrains: [{ id: 'path', name: 'Path', tiles: { '255': 1 } }] }
      const local = {
        ...before,
        name: 'Woods',
        terrains: [...before.terrains, { id: 'water', name: 'Water', tiles: { '255': 2 } }],
      }
      const data = structuredClone(before)
      data.sprites[0].solid = true
      data.terrains = [
        { ...data.terrains[0], name: 'Trail' },
        { id: 'sand', name: 'Sand', tiles: { '255': 3 } },
      ]
      const { payload } = createSpriteSetUpdateOp({ peerId: 'p', seq: 0, data, before })
      const merged = applySpriteSetUpdate(local, payload)
      expect([merged.name, merged.sprites[0].solid]).toStrictEqual(['Woods', true])
      expect(merged.terrains?.map(({ id, name }) => `${id} ${name}`).sort()).toStrictEqual([
        'path Trail',
        'sand Sand',
        'water Water',
      ])
      expect(applySpriteSetUpdate(merged, payload)).toStrictEqual(merged)
    })

    await it('keeps what two people put right about a figure, and takes only the one back to the guess that was', async () => {
      const before: SpriteSetData = { ...spriteSetData('hero'), points: { left: { head: { x: 0, y: 2 } } } }
      const hand = { x: -4, y: 11.5 }
      const local: SpriteSetData = { ...before, points: { ...before.points, down: { hand } } }
      const edited = (points: SpriteSetData['points']) => {
        const { points: _points, ...data } = before
        const { payload } = createSpriteSetUpdateOp({
          peerId: 'p',
          seq: 0,
          data: points ? { ...data, points } : data,
          before,
        })
        return applySpriteSetUpdate(local, payload).points
      }
      expect(edited({ left: { head: { x: 0, y: 2 }, hand } })).toStrictEqual({
        left: { head: { x: 0, y: 2 }, hand },
        down: { hand },
      })
      expect(edited(undefined)).toStrictEqual({ down: { hand } })
      // Also on the side whose only point is taken back here.
      local.points = { left: { head: { x: 0, y: 2 }, hand } }
      expect(edited(undefined)).toStrictEqual({ left: { hand } })
    })

    await it('leaves the sheet the id its own file has', async () => {
      const [local, data] = [spriteSetData('land'), { ...spriteSetData('terrain'), name: 'Meadow' }]
      const { payload } = createSpriteSetUpdateOp({ peerId: 'p', seq: 0, data })
      const { id, name } = applySpriteSetUpdate(local, payload)
      expect([id, name]).toStrictEqual(['land', 'Meadow'])
    })

    await it('does so for a guest whose own edit of the sheet is still on its way', async () => {
      const [file, before] = [spriteSetData('land'), spriteSetData('terrain')]
      const order = new ValueOrder(true)
      order.sent(createSpriteSetUpdateOp({ peerId: 'g', seq: 0, data: { ...before, name: 'Ours' }, before }))
      const data = { ...before, sprites: [{ ...before.sprites[0], solid: true }, ...before.sprites.slice(1)] }
      const theirs = { ...createSpriteSetUpdateOp({ peerId: 'h', seq: 0, data, before }), seen: 0 }
      const { id, name, sprites } = order.receive({ ...file, name: 'Ours' }, theirs) as SpriteSetData
      expect([id, name, sprites[0].solid]).toStrictEqual(['land', 'Ours', true])
    })

    await it('keeps the new pictures of both when two people add some in the same moment', async () => {
      const before = { ...spriteSetData('hero'), columns: 1, rows: 1, sprites: [{ id: 0, col: 0, row: 0 }] }
      const add = (turn: 'host' | 'guest', width: number) => {
        const ids = freePictureIds(before, 2, turn)
        const frames = ids.map((spriteId) => ({ spriteId, duration: 100 }))
        const data = { ...grownSheet(before, ids, width), characterAnimations: [{ id: turn, frames }] }
        const pictures = ids.map((id) => ({ id, imageBase64: turn }))
        return { data, op: createSpriteSetUpdateOp({ peerId: turn, seq: 0, data, before, pictures }) }
      }
      const [host, guest] = [add('host', 20), add('guest', 26)]
      const [atHost, atGuest] = [
        applySpriteSetUpdate(host.data, guest.op.payload),
        applySpriteSetUpdate(guest.data, host.op.payload),
      ]
      for (const { sprites, rows, spriteWidth, characterAnimations } of [atHost, atGuest]) {
        expect(sprites.map(({ id, row }) => [id, row])).toStrictEqual([0, 1, 2, 3, 4].map((id) => [id, id]))
        expect([rows, spriteWidth, characterAnimations?.length]).toStrictEqual([5, 26, 2])
      }
      expect(guest.op.payload.pictures?.map(({ id }) => id)).toStrictEqual([1, 3])
    })

    await it('leaves no empty list behind when the last brush goes', async () => {
      const before = { ...spriteSetData('forest'), terrains: [{ id: 'path', name: 'Path', tiles: { '255': 1 } }] }
      const { payload } = createSpriteSetUpdateOp({ peerId: 'p', seq: 0, data: spriteSetData('forest'), before })
      expect('terrains' in applySpriteSetUpdate(before, payload)).toBe(false)
    })

    await it('applySpriteSetUpdate pins the local image descriptor', async () => {
      const local = spriteSetData('forest')
      const peer = spriteSetData('forest')
      peer.image = { id: 'main', path: '../../evil.png', type: 'image' }
      peer.sprites[0].solid = true
      const merged = applySpriteSetUpdate(local, { data: peer })
      // Peer metadata lands, but it can't repoint our image file.
      expect(merged.sprites[0].solid).toBe(true)
      expect(merged.image?.path).toBe('forest.png')
      delete local.image
      expect('image' in applySpriteSetUpdate(local, { data: peer })).toBe(false)
    })
  })

  await describe('applySpriteSetReference', async () => {
    function ref(id: string, firstGid: number): SpriteSetReference {
      return { id, path: `./spritesets/${id}.json`, type: 'spriteset', firstGid }
    }
    function dataWithSets(refs: SpriteSetReference[]): GameProjectData {
      return {
        id: 'p',
        name: 'P',
        version: '1',
        spriteSets: refs,
        maps: [],
        startup: { initialMapId: 'm' },
      } as unknown as GameProjectData
    }

    await it('appends a new reference', async () => {
      const data = dataWithSets([ref('a', 1)])
      applySpriteSetReference(data, ref('b', 2))
      expect(data.spriteSets.map((s) => s.id)).toStrictEqual(['a', 'b'])
    })

    await it('replaces an existing reference by id (idempotent)', async () => {
      const data = dataWithSets([ref('a', 1)])
      applySpriteSetReference(data, ref('a', 99))
      expect(data.spriteSets.length).toBe(1)
      expect(data.spriteSets[0].firstGid).toBe(99)
    })

    await it('removes a reference by id, idempotent for unknown ids', async () => {
      const data = dataWithSets([ref('a', 1), ref('b', 2)])
      applySpriteSetRemove(data, 'a')
      expect(data.spriteSets.map((s) => s.id)).toStrictEqual(['b'])
      // Re-removing + removing an unknown id are both no-ops.
      applySpriteSetRemove(data, 'a')
      applySpriteSetRemove(data, 'zzz')
      expect(data.spriteSets.map((s) => s.id)).toStrictEqual(['b'])
    })
  })

  await describe('createSpriteSetRemoveOp', async () => {
    await it('builds a project op recognised by isProjectOp', async () => {
      const op = createSpriteSetRemoveOp({ peerId: 'p1', seq: 7, spriteSetId: 'forest' })
      expect(op.kind).toBe(SPRITESET_REMOVE_KIND)
      expect(SPRITESET_REMOVE_KIND.startsWith(PROJECT_OP_PREFIX)).toBe(true)
      expect(op.payload.spriteSetId).toBe('forest')
      expect(op.peerId).toBe('p1')
      expect(op.seq).toBe(7)
      expect(isProjectOp(op)).toBe(true)
    })
  })

  await describe('createSpriteSetPixelsOp', async () => {
    await it('says what was drawn, and of an undo only which edit it is', async () => {
      const place = { spriteSetId: 'forest', spriteId: 3, edit: 'ada-1' }
      const pixels = [['#d2504f', 0, -8, 7]]
      const [stroke, undo] = [
        { ...place, turn: 4, pixels },
        { ...place, isOn: false },
      ].map((payload) => createSpriteSetPixelsOp({ peerId: 'p1', seq: 7, ...payload }))
      expect(stroke).toStrictEqual({
        kind: SPRITESET_PIXELS_KIND,
        payload: { ...place, turn: 4, pixels },
        peerId: 'p1',
        seq: 7,
      })
      expect(undo.payload).toStrictEqual({ ...place, isOn: false })
      expect([stroke, undo].every(isProjectOp)).toBe(true)
    })
  })

  await describe('map ops', async () => {
    function mapRef(id: string): MapReference {
      return { id, path: `./maps/${id}.json`, type: 'map', name: id }
    }
    function dataWithMaps(ids: string[], initialMapId = ids[0] ?? 'none'): GameProjectData {
      return {
        id: 'p',
        name: 'P',
        version: '1',
        spriteSets: [],
        maps: ids.map(mapRef),
        startup: { initialMapId },
      } as unknown as GameProjectData
    }

    await it('exposes the four kinds under the project prefix', async () => {
      // Lock the literal wire strings — a peer matches on them.
      expect(MAP_CREATE_CHUNK_KIND).toBe('__project/map.create.chunk')
      expect(MAP_RENAME_KIND).toBe('__project/map.rename')
      expect(MAP_REMOVE_KIND).toBe('__project/map.remove')
      expect(STARTUP_SET_KIND).toBe('__project/startup.set')
      for (const kind of [MAP_CREATE_CHUNK_KIND, MAP_RENAME_KIND, MAP_REMOVE_KIND, STARTUP_SET_KIND]) {
        expect(kind.startsWith(PROJECT_OP_PREFIX)).toBe(true)
        expect(isProjectOp({ kind, payload: {}, peerId: 'a', seq: 0 })).toBe(true)
      }
    })

    await it('builds typed rename / remove / startup envelopes', async () => {
      const rn = createMapRenameOp({ peerId: 'p1', seq: 1, mapId: 'cave', to: { name: 'Deep Cave' } })
      expect(rn.kind).toBe(MAP_RENAME_KIND)
      expect(rn.payload).toStrictEqual({ mapId: 'cave', name: 'Deep Cave' })
      expect(isProjectOp(rn)).toBe(true)

      const rm = createMapRemoveOp({ peerId: 'p1', seq: 2, mapId: 'cave' })
      expect(rm.kind).toBe(MAP_REMOVE_KIND)
      expect(rm.payload).toStrictEqual({ mapId: 'cave' })
      expect(isProjectOp(rm)).toBe(true)

      const st = createStartupSetOp({ peerId: 'p1', seq: 3, initialMapId: 'cave' })
      expect(st.kind).toBe(STARTUP_SET_KIND)
      expect(st.payload).toStrictEqual({ initialMapId: 'cave' })
      expect(isProjectOp(st)).toBe(true)
    })

    await it('round-trips a whole map through chunkMapCreate + the reassembler', async () => {
      // A real map's layers dwarf the 16 KiB chunk budget; force >1 chunk
      // so the map path exercises the same reassembly as a sprite-set add.
      const mapData = {
        id: 'cave',
        name: 'Cave',
        version: '1.0.0',
        tileWidth: 16,
        tileHeight: 16,
        columns: 80,
        rows: 60,
        spriteSets: [],
        layers: [{ id: 'layer_0', name: 'Background', visible: true, sprites: new Array(20_000).fill(0) }],
      } as unknown as MapData
      const payload: MapCreatePayload = { reference: mapRef('cave'), mapData }
      const chunks = chunkMapCreate({ transferId: 'host:9', payload })
      expect(chunks.length).toBeGreaterThan(1)
      expect(chunks.every((c) => c.kind === MAP_CREATE_CHUNK_KIND)).toBe(true)

      const re = new MapCreateReassembler()
      let result: MapCreatePayload | null = null
      // Feed reversed: only the completing chunk yields a payload.
      const stamped = chunks.map((c, i) => ({ ...c, peerId: 'host', seq: i }) as MapCreateChunkOp)
      for (const op of [...stamped].reverse()) result = re.accept(op) ?? result
      expect(result?.reference.id).toBe('cave')
      expect(result?.mapData.columns).toBe(80)
      expect(result?.mapData.layers[0]?.sprites?.length).toBe(20_000)
    })

    await it('applyMapCreate appends, replaces by id and keeps the start map resolvable', async () => {
      const data = dataWithMaps(['forest'])
      applyMapCreate(data, mapRef('cave'))
      expect(data.maps.map((m) => m.id)).toStrictEqual(['forest', 'cave'])
      expect(data.startup.initialMapId).toBe('forest')

      // Re-applying the same transfer must not duplicate the reference.
      applyMapCreate(data, { ...mapRef('cave'), name: 'Deep Cave' })
      expect(data.maps.map((m) => m.id)).toStrictEqual(['forest', 'cave'])
      expect(data.maps[1].name).toBe('Deep Cave')

      // The first map of an empty project becomes the start map, because
      // a project whose initialMapId does not resolve fails validation.
      const empty = dataWithMaps([], 'nothing')
      applyMapCreate(empty, mapRef('first'))
      expect(empty.startup.initialMapId).toBe('first')
    })

    await it('applyMapCreate puts a map back before the first of those that followed it and are still there', async () => {
      const data = dataWithMaps(['forest', 'beach'])
      applyMapCreate(data, mapRef('cave'), ['gone', 'beach', 'forest'])
      expect(data.maps.map((m) => m.id)).toStrictEqual(['forest', 'cave', 'beach'])
      applyMapCreate(data, mapRef('hill'), ['gone'])
      expect(data.maps.map((m) => m.id)).toStrictEqual(['forest', 'cave', 'beach', 'hill'])
    })

    await it('applyMapRename renames the reference and the loaded map', async () => {
      const data = dataWithMaps(['forest', 'cave'])
      const loaded = [{ id: 'cave', name: 'Cave' } as MapData]
      const renamed = applyMapRename(data, loaded, { mapId: 'cave', name: 'Deep Cave' })
      expect(renamed?.name).toBe('Deep Cave')
      expect(data.maps[1].name).toBe('Deep Cave')

      // A map that is not loaded still gets its reference renamed.
      const refOnly = applyMapRename(data, loaded, { mapId: 'forest', name: 'Woods' })
      expect(refOnly).toBe(null)
      expect(data.maps[0].name).toBe('Woods')
    })

    await it('applyMapRemove drops the reference and repoints the start map', async () => {
      const data = dataWithMaps(['forest', 'cave'], 'forest')
      const removed = applyMapRemove(data, 'forest')
      expect(removed?.path).toBe('./maps/forest.json')
      expect(data.maps.map((m) => m.id)).toStrictEqual(['cave'])
      // The start map went away, so it moves to the first survivor.
      expect(data.startup.initialMapId).toBe('cave')
      // Re-removing + removing an unknown id are both no-ops.
      expect(applyMapRemove(data, 'forest')).toBe(null)
      expect(applyMapRemove(data, 'zzz')).toBe(null)
      expect(data.maps.map((m) => m.id)).toStrictEqual(['cave'])
    })

    await it('applyStartupSet only accepts a map the receiver has', async () => {
      const data = dataWithMaps(['forest', 'cave'], 'forest')
      expect(applyStartupSet(data, 'cave')).toBe(true)
      expect(data.startup.initialMapId).toBe('cave')
      // An unknown map would make the project unsaveable on this peer.
      expect(applyStartupSet(data, 'nowhere')).toBe(false)
      expect(data.startup.initialMapId).toBe('cave')
    })
  })
}
