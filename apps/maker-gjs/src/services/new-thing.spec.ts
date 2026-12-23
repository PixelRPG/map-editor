import { describe, expect, it } from '@gjsify/unit'
import {
  effectiveGameSystems,
  GAME_SYSTEMS_SET_KIND,
  type GameProjectData,
  getComponentData,
  type ProjectOp,
} from '@pixelrpg/engine'

import { offeredTemplates } from './entity-templates.ts'
import { createThing } from './new-thing.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore, type ProjectStoreIo, type ProjectSyncSession } from './project-store.ts'
import { parseStarterPacks } from './starter-packs.ts'

const packs = parseStarterPacks({
  packs: [
    {
      id: 'roguelike',
      name: 'Roguelike',
      spriteSet: 'a/b.json',
      license: 'CC0',
      credit: { id: 'c', role: 'art', name: 'Someone' },
      pictures: { chest: [608, 665], door: [32, 94], shop: [240] },
    },
  ],
})

/** A new game: only `audio` on, and the starter's sheet in the project. */
function newGame(spriteSetIds = ['roguelike']): GameProjectData {
  return {
    version: '1',
    id: 'p',
    name: 'P',
    startup: { initialMapId: 'm' },
    maps: [{ id: 'm', path: './maps/m.json', type: 'map' }],
    spriteSets: spriteSetIds.map((id) => ({ id, path: `./spritesets/${id}.json`, type: 'spriteset', firstGid: 1 })),
    gameSystems: { audio: { enabled: true } },
    entityLibrary: [],
  }
}

function makeStore(data: GameProjectData) {
  const sent: ProjectOp[] = []
  const store = new ProjectStore({ writeText: () => true, exists: () => false } as unknown as ProjectStoreIo)
  store.setProject({
    resource: { path: '/tmp/new-thing-spec/game-project.json', data, spriteSets: new Map(), maps: new Map() },
  } as unknown as LoadedProject)
  store.setCollabSession({
    sendProjectOp: (build: (stamp: { peerId: string; seq: number }) => ProjectOp) =>
      sent.push(build({ peerId: 'me', seq: sent.length })),
  } as unknown as ProjectSyncSession)
  return { store, sent }
}

const plain = (msgid: string) => msgid
const economyOn = (data: GameProjectData) => effectiveGameSystems(data).some((s) => s.id === 'economy')
const picture = (data: GameProjectData) => getComponentData(data.entityLibrary![0], 'visual')

export default async () => {
  await describe('new thing — pictures', async () => {
    await it('gives a chest and a door a shut and an open picture', async () => {
      for (const [template, shut, open] of [
        ['chest', 608, 665],
        ['door', 32, 94],
      ] as const) {
        const data = newGame()
        createThing(makeStore(data).store, packs, template, plain)
        expect(picture(data)).toStrictEqual({ type: 'visual', spriteSetId: 'roguelike', spriteId: shut })
        const shown = data.entityLibrary![0].states?.[0].components?.find((c) => c.type === 'visual')
        expect(shown).toStrictEqual({ type: 'visual', spriteSetId: 'roguelike', spriteId: open })
      }
    })

    await it('leaves the picture empty in a project without the pack', async () => {
      const data = newGame(['other'])
      createThing(makeStore(data).store, packs, 'chest', plain)
      expect(picture(data)?.spriteSetId).toBe('')
    })
  })

  await describe('new thing — a system that is off', async () => {
    await it('offers Shop and Inn last, saying what they turn on, and nothing else that is off', async () => {
      const offered = offeredTemplates(newGame())
      expect(offered.slice(-2).map((t) => [t.id, t.turnsOn?.id])).toStrictEqual([
        ['shop', 'economy'],
        ['inn', 'economy'],
      ])
      expect(offered.some((t) => t.id === 'enemy')).toBe(false)
      const on = offeredTemplates({ gameSystems: { economy: { enabled: true } } })
      expect(on.filter((t) => t.id === 'shop').length).toBe(1)
      expect(on.some((t) => t.turnsOn)).toBe(false)
    })

    await it('switches it on in one op, before the thing, and Undo takes both back', async () => {
      const data = newGame()
      const { store, sent } = makeStore(data)
      const created = createThing(store, packs, 'shop', plain)!
      expect(created.turnedOn?.id).toBe('economy')
      expect(economyOn(data)).toBe(true)
      expect(sent.filter((op) => op.kind === GAME_SYSTEMS_SET_KIND).length).toBe(1)
      expect(sent[0].kind).toBe(GAME_SYSTEMS_SET_KIND)
      created.undo()
      expect(data.entityLibrary).toStrictEqual([])
      expect(economyOn(data)).toBe(false)
    })

    await it('leaves a system on that was on before', async () => {
      const data = { ...newGame(), gameSystems: { economy: { enabled: true } } }
      const created = createThing(makeStore(data).store, packs, 'shop', plain)!
      expect(created.turnedOn).toBe(null)
      created.undo()
      expect(economyOn(data)).toBe(true)
    })

    await it('leaves it on while another thing needs it', async () => {
      const data = newGame()
      const { store } = makeStore(data)
      const first = createThing(store, packs, 'shop', plain)!
      createThing(store, packs, 'inn', plain)
      first.undo()
      expect(data.entityLibrary?.map((e) => e.id)).toStrictEqual(['inn'])
      expect(economyOn(data)).toBe(true)
    })
  })
}
