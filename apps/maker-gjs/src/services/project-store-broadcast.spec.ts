import { describe, expect, it } from '@gjsify/unit'
import {
  ENTITY_REMOVE_KIND,
  ENTITY_UPSERT_KIND,
  type EntityDefinition,
  MAP_REMOVE_KIND,
  MAP_RENAME_KIND,
  type MapCreatePayload,
  type MapData,
  type MapReference,
  PLAYER_SET_KIND,
  PROJECT_META_UPDATE_KIND,
  type ProjectOp,
  SPRITESET_REMOVE_KIND,
  SPRITESET_UPDATE_KIND,
  type SkinPicturePayload,
  type SpriteSetAddPayload,
  type SpriteSetData,
  STARTUP_SET_KIND,
} from '@pixelrpg/engine'

import {
  bindProjectSinks,
  broadcastEntityRemove,
  broadcastEntityUpsert,
  broadcastMapCreate,
  broadcastMapRemove,
  broadcastMapRename,
  broadcastPlayerSet,
  broadcastProjectMeta,
  broadcastSpriteSetAdd,
  broadcastSpriteSetRemove,
  broadcastSpriteSetUpdate,
  broadcastStartupSet,
  type ProjectSyncSession,
} from './project-store-broadcast.ts'

const npc: EntityDefinition = { id: 'npc-1', name: 'NPC', components: [] }
const descriptor = { id: 'tiles', name: 'Tiles' } as unknown as SpriteSetData
const mapRef: MapReference = { id: 'cave', path: './maps/cave.json', type: 'map', name: 'Cave' }
const mapData = { id: 'cave', name: 'Cave', columns: 20, rows: 14 } as unknown as MapData

/** Recording session fake — captures everything that reaches the wire. */
function makeSession() {
  const ops: ProjectOp[] = []
  const adds: SpriteSetAddPayload[] = []
  const mapCreates: MapCreatePayload[] = []
  const session: ProjectSyncSession & {
    ops: ProjectOp[]
    adds: SpriteSetAddPayload[]
    mapCreates: MapCreatePayload[]
  } = {
    ops,
    adds,
    mapCreates,
    pictureTurn: 'host',
    sendProjectOp: (build) => ops.push(build({ peerId: 'local-peer', seq: ops.length })),
    sendSpriteSetAdd: (payload) => adds.push(payload),
    sendMapCreate: (payload) => mapCreates.push(payload),
    onProjectOpReceived: null,
    onSpriteSetAddReceived: null,
    onMapCreateReceived: null,
    sendSkinPicture: () => {},
    sendMapEdit: () => {},
    onSkinPictureReceived: null,
  }
  return session
}

export default async () => {
  await describe('project-op broadcast', async () => {
    await it('stamps each mutation with its wire kind and the local peer envelope', async () => {
      const session = makeSession()
      broadcastEntityUpsert(session, npc)
      broadcastEntityRemove(session, 'npc-1')
      broadcastPlayerSet(session, null)
      broadcastProjectMeta(session, { name: 'Renamed', properties: { author: 'someone' } })
      broadcastSpriteSetRemove(session, 'tiles')

      expect(session.ops.map((op) => op.kind)).toStrictEqual([
        ENTITY_UPSERT_KIND,
        ENTITY_REMOVE_KIND,
        PLAYER_SET_KIND,
        PROJECT_META_UPDATE_KIND,
        SPRITESET_REMOVE_KIND,
      ])
      expect(session.ops.map((op) => op.seq)).toStrictEqual([0, 1, 2, 3, 4])
      expect(session.ops.every((op) => op.peerId === 'local-peer')).toBe(true)
    })

    await it('carries the payload each op kind is defined to carry', async () => {
      const session = makeSession()
      broadcastEntityUpsert(session, npc)
      broadcastPlayerSet(session, 'npc-1')
      broadcastProjectMeta(session, { name: 'Renamed', properties: { author: 'someone' } })

      const [upsert, player, meta] = session.ops
      if (upsert.kind === ENTITY_UPSERT_KIND) expect(upsert.payload.entity.id).toBe('npc-1')
      if (player.kind === PLAYER_SET_KIND) expect(player.payload.playerActorId).toBe('npc-1')
      if (meta.kind === PROJECT_META_UPDATE_KIND) {
        expect(meta.payload.name).toBe('Renamed')
        expect(meta.payload.properties.author).toBe('someone')
      }
    })

    await it('sends a new sheet with its picture, and an edit of it as an op without one', async () => {
      const session = makeSession()
      broadcastSpriteSetAdd(session, descriptor, 'AAAA')
      // The file has a name of its own for the sheet; the others know the one of the project.
      const inFile = { ...descriptor, id: 'from-elsewhere' }
      broadcastSpriteSetUpdate(session, 'tiles', { data: inFile, before: { ...inFile, name: 'Before' } })

      expect(session.adds[0].imageBase64).toBe('AAAA')
      expect(session.adds[0].data.id).toBe('tiles')
      const [update] = session.ops
      if (update.kind === SPRITESET_UPDATE_KIND) {
        expect([update.payload.data.id, update.payload.before?.id]).toStrictEqual(['tiles', 'tiles'])
        expect(update.payload.before?.name).toBe('Before')
      }
      expect(session.ops.map(({ kind }) => kind)).toStrictEqual([SPRITESET_UPDATE_KIND])
    })

    await it('sends map edits — create on its own chunked channel, the rest as ops', async () => {
      const session = makeSession()
      broadcastMapCreate(session, mapRef, mapData)
      broadcastMapRename(session, 'cave', { name: 'Deep Cave' })
      broadcastMapRemove(session, 'forest')
      broadcastStartupSet(session, 'cave')

      // A map's data dwarfs the op budget, so create rides the chunked
      // channel like a sprite-set add, never `sendProjectOp`.
      expect(session.mapCreates).toHaveLength(1)
      expect(session.mapCreates[0].reference.path).toBe('./maps/cave.json')
      expect(session.mapCreates[0].mapData.id).toBe('cave')

      expect(session.ops.map((op) => op.kind)).toStrictEqual([MAP_RENAME_KIND, MAP_REMOVE_KIND, STARTUP_SET_KIND])
      const [rename, remove, startup] = session.ops
      if (rename.kind === MAP_RENAME_KIND) expect(rename.payload).toStrictEqual({ mapId: 'cave', name: 'Deep Cave' })
      if (remove.kind === MAP_REMOVE_KIND) expect(remove.payload.mapId).toBe('forest')
      if (startup.kind === STARTUP_SET_KIND) expect(startup.payload.initialMapId).toBe('cave')
      expect(session.ops.every((op) => op.peerId === 'local-peer')).toBe(true)
    })

    await it('is a silent no-op in solo editing (no session)', async () => {
      broadcastEntityUpsert(null, npc)
      broadcastEntityRemove(null, 'npc-1')
      broadcastPlayerSet(null, null)
      broadcastProjectMeta(null, { name: 'Renamed', properties: {} })
      broadcastSpriteSetRemove(null, 'tiles')
      broadcastSpriteSetAdd(null, descriptor, 'AAAA')
      broadcastSpriteSetUpdate(null, 'tiles', { data: descriptor, before: descriptor })
      broadcastMapCreate(null, mapRef, mapData)
      broadcastMapRename(null, 'cave', { name: 'Deep Cave' })
      broadcastMapRemove(null, 'cave')
      broadcastStartupSet(null, 'cave')
    })
  })

  await describe('bindProjectSinks', async () => {
    await it('routes all four inbound channels at the applier', async () => {
      const session = makeSession()
      const seen: string[] = []
      bindProjectSinks(session, {
        projectOp: () => seen.push('op'),
        spriteSetAdd: () => seen.push('add'),
        mapCreate: () => seen.push('map-create'),
        skinPicture: () => seen.push('picture'),
      })

      session.onSkinPictureReceived?.({} as SkinPicturePayload)
      session.onProjectOpReceived?.({} as ProjectOp)
      session.onSpriteSetAddReceived?.({} as SpriteSetAddPayload)
      session.onMapCreateReceived?.({} as MapCreatePayload)
      expect(seen).toStrictEqual(['picture', 'op', 'add', 'map-create'])
    })

    await it('clears all four so the session buffers again', async () => {
      const session = makeSession()
      bindProjectSinks(session, {
        projectOp: () => {},
        spriteSetAdd: () => {},
        mapCreate: () => {},
        skinPicture: () => {},
      })
      bindProjectSinks(session, null)

      expect(session.onProjectOpReceived).toBeNull()
      expect(session.onSpriteSetAddReceived).toBeNull()
      expect(session.onMapCreateReceived).toBeNull()
      expect(session.onSkinPictureReceived).toBeNull()
    })

    await it('takes a waiting picture before the look that names it', async () => {
      const seen: string[] = []
      const session = makeSession()
      for (const [sink, name] of [
        ['onSkinPictureReceived', 'picture'],
        ['onProjectOpReceived', 'op'],
      ]) {
        Object.defineProperty(session, sink, { set: () => seen.push(name) })
      }
      const none = () => {}
      bindProjectSinks(session, {
        projectOp: none,
        spriteSetAdd: none,
        mapCreate: none,
        skinPicture: none,
      })
      expect(seen).toStrictEqual(['picture', 'op'])
    })
  })
}
