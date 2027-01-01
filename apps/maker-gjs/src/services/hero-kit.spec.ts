import { describe, expect, it } from '@gjsify/unit'
import {
  ENTITY_UPSERT_KIND,
  effectiveGameSystems,
  type EntityDefinition,
  GAME_SYSTEMS_SET_KIND,
  type GameProjectData,
  getComponentData,
  type ProjectOp,
} from '@pixelrpg/engine'

import {
  type FightingReport,
  FIGHTING,
  giveHeroKit,
  givePlayerKit,
  heroCannotFight,
  heroWithoutSwing,
  othersWhoCannotFight,
  turnFightingOn,
} from './hero-kit.ts'
import { createThing } from './new-thing.ts'
import { noFiles } from './no-files.test-data.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore, type ProjectSyncSession } from './project-store.ts'
import { parseStarterPacks } from './starter-packs.ts'

const packs = parseStarterPacks({
  packs: [
    {
      id: 'plum',
      name: 'Plum',
      spriteSet: 'a/b.json',
      license: 'CC0',
      credit: { id: 'c', role: 'art', name: 'Someone' },
      pictures: { enemy: [3] },
    },
  ],
})

const LOOK = [
  { type: 'visual', spriteSetId: 'people-child', spriteId: 3, animationId: 'idle-down' },
  { type: 'movement', tilesPerSec: 6 },
]
const OWN_WEAPON = { type: 'weapon', damage: 7, reachTiles: 3, swingMs: 90, sound: 'swish' }

function newGame(more: EntityDefinition['components'] = [], over: Partial<GameProjectData> = {}): GameProjectData {
  const hero = {
    id: 'hero',
    name: 'Mia',
    components: [...structuredClone(LOOK), ...structuredClone(more)],
    editorData: { template: 'character', category: 'hero' },
  }
  const friend = { id: 'friend', name: 'Tom', components: structuredClone(LOOK) }
  return {
    version: '1',
    id: 'p',
    name: 'P',
    startup: { initialMapId: 'm' },
    maps: [{ id: 'm', path: './maps/m.json', type: 'map' }],
    spriteSets: [{ id: 'plum', path: './spritesets/plum.json', type: 'spriteset', firstGid: 1 }],
    gameSystems: { audio: { enabled: true } },
    entityLibrary: [hero, friend],
    playerActorId: 'hero',
    ...over,
  }
}

/** One person's editor: the project, what it sent to the others and how often it wrote. */
function editor(data: GameProjectData) {
  const sent: ProjectOp[] = []
  let writes = 0
  const writeText = () => {
    writes += 1
    return true
  }
  const store = new ProjectStore(
    noFiles({
      writeText,
    }),
  )
  store.setProject({
    resource: { path: '/tmp/hero-kit-spec/game-project.json', data, spriteSets: new Map(), maps: new Map() },
  } as unknown as LoadedProject)
  store.setCollabSession({
    sendProjectOp: (build: (stamp: { peerId: string; seq: number }) => ProjectOp) =>
      sent.push(JSON.parse(JSON.stringify(build({ peerId: 'me', seq: sent.length })))),
  } as unknown as ProjectSyncSession)
  return { store, sent, writes: () => writes }
}

const plain = (msgid: string) => msgid
const heroOf = (data: GameProjectData) => data.entityLibrary!.find((e) => e.id === 'hero')!
const typesOf = (data: GameProjectData) => heroOf(data).components.map((c) => c.type)
const fighting = (data: GameProjectData) => effectiveGameSystems(data).some((s) => s.id === FIGHTING)
/** Key order counts too: the file on disk has to be the same one. */
const written = (data: GameProjectData) => JSON.stringify(data)
const makeEnemy = (store: ProjectStore) => createThing(store, packs, 'enemy', plain)!

function switchOn(store: ProjectStore): FightingReport {
  return turnFightingOn(store)!
}

export default async () => {
  await describe('hero kit — the hero is the child’s', async () => {
    await it('leaves a hero’s own weapon exactly as it was', async () => {
      for (const start of [makeEnemy, switchOn]) {
        const data = newGame([OWN_WEAPON])
        start(editor(data).store)
        expect(heroOf(data).components.slice(0, 3)).toStrictEqual([...LOOK, OWN_WEAPON])
        expect(typesOf(data).filter((type) => type === 'weapon').length).toBe(1)
        expect([heroOf(data).name, heroOf(data).editorData?.category]).toStrictEqual(['Mia', 'hero'])
      }
    })

    await it('gives back exactly the same project data on Undo', async () => {
      const games: (() => GameProjectData)[] = [
        () => newGame(),
        () => newGame([OWN_WEAPON]),
        () => newGame([{ type: 'stats', maxHp: 9, hp: 2 }, { type: 'hurtbox' }]),
        () => newGame([], { gameSystems: undefined }),
        () => newGame([], { gameSystems: { [FIGHTING]: { enabled: false, config: { heroGetsUp: true } } } }),
        () => newGame([], { gameSystems: { [FIGHTING]: { enabled: true } } }),
        () => newGame([], { playerActorId: undefined }),
      ]
      for (const game of games) {
        for (const start of [makeEnemy, switchOn]) {
          const data = game()
          const before = written(data)
          start(editor(data).store).undo()
          expect(written(data)).toBe(before)
        }
      }
    })
  })

  await describe('hero kit — what it adds', async () => {
    await it('gives a bare hero what a fight needs, and nobody else', async () => {
      const data = newGame()
      const friend = JSON.stringify(data.entityLibrary![1])
      expect(makeEnemy(editor(data).store).fighting?.hero).toBe('equipped')
      expect(typesOf(data)).toStrictEqual(['visual', 'movement', 'stats', 'weapon', 'hurtbox', 'invulnerable'])
      expect(getComponentData(heroOf(data), 'stats')?.maxHp).toBe(3)
      expect(getComponentData(heroOf(data), 'weapon')?.damage).toBe(1)
      expect(JSON.stringify(data.entityLibrary![1])).toBe(friend)
      expect(fighting(data)).toBe(true)
    })

    await it('turns fighting on without a hero and says that there is none', async () => {
      for (const playerActorId of [undefined, 'gone']) {
        const data = newGame([], { playerActorId })
        expect(makeEnemy(editor(data).store).fighting).toStrictEqual({ turnedOn: true, hero: 'none' })
        expect(fighting(data)).toBe(true)
        expect(typesOf(data)).toStrictEqual(['visual', 'movement'])
      }
    })

    await it('leaves an armed hero alone once fighting is on', async () => {
      // No hurtbox on purpose: this hero cannot be hurt, and a second enemy must not change that.
      const data = newGame([OWN_WEAPON], { gameSystems: { [FIGHTING]: { enabled: true } } })
      const hero = JSON.stringify(heroOf(data))
      expect(makeEnemy(editor(data).store).fighting).toBe(null)
      expect(JSON.stringify(heroOf(data))).toBe(hero)
    })

    await it('changes nothing when a project is opened', async () => {
      const data = newGame([], { gameSystems: { [FIGHTING]: { enabled: true } } })
      const before = written(data)
      const { store, sent, writes } = editor(data)
      expect(heroCannotFight(data)).toBe(true)
      expect([written(data), sent.length, writes()]).toStrictEqual([before, 0, 0])
      giveHeroKit(store)
      expect(heroCannotFight(data)).toBe(false)
    })

    await it('finds nothing to say about a hero while fighting is off, or about no hero', async () => {
      expect(heroCannotFight(newGame())).toBe(false)
      const on = { gameSystems: { [FIGHTING]: { enabled: true } } }
      expect(heroCannotFight(newGame([], { ...on, playerActorId: undefined }))).toBe(false)
      expect(heroCannotFight(newGame([OWN_WEAPON], on))).toBe(false)
    })

    await it('finds the figures of the further players who cannot hit, and arms the one it is told', async () => {
      const figure = (id: string, components: EntityDefinition['components'] = []) => ({
        id,
        name: `Is ${id}`,
        components,
      })
      const withOthers = (players: number, moreHeroes: string[], isOn = true) => {
        const data = newGame([OWN_WEAPON], { moreHeroes })
        data.gameSystems = { [FIGHTING]: { enabled: isOn }, 'game-ui': { enabled: true, config: { players } } }
        data.entityLibrary?.push(figure('bo'), figure('cem', [OWN_WEAPON]), figure('dee'))
        return data
      }
      const found = (data: GameProjectData) => othersWhoCannotFight(data).map(({ player, id }) => [player, id])
      expect(found(withOthers(4, ['bo', 'cem', 'dee']))).toStrictEqual([
        [2, 'bo'],
        [4, 'dee'],
      ])
      expect(found(withOthers(2, ['cem', 'dee']))).toStrictEqual([])
      expect(found(withOthers(1, ['bo']))).toStrictEqual([])
      expect(found(withOthers(4, ['bo'], false))).toStrictEqual([])
      expect(found(withOthers(4, ['gone', '', 'bo']))).toStrictEqual([[4, 'bo']])
      expect(found(withOthers(4, ['bo', 'bo']))).toStrictEqual([[2, 'bo']])
      const data = withOthers(2, ['bo'])
      const before = written(data)
      const report = givePlayerKit(editor(data).store, 'bo')
      expect([report?.name, found(data)]).toStrictEqual(['Is bo', []])
      report?.undo()
      expect(written(data)).toBe(before)
      expect(givePlayerKit(editor(data).store, 'gone')).toBe(null)
    })
  })

  await describe('hero kit — a hero who hits only with something in the hand', async () => {
    const HELD = { ...OWN_WEAPON, needsHeldItem: true }
    const wolf = { id: 'wolf', name: 'Wolf', components: [{ type: 'hostile' }] }
    const chest = (itemId: string) => ({
      id: 'chest',
      name: 'Chest',
      components: [{ type: 'actions', actions: [{ id: 'a', type: 'give-item', itemId, count: 1 }] }],
    })
    const items = [
      { id: 'sword', name: 'Sword', slot: 'hand' },
      { id: 'hat', name: 'Hat', slot: 'head' },
    ]
    /** Who is found when `there` stand on the one map. */
    const found = (hero: EntityDefinition['components'], there: readonly EntityDefinition[], mapIds = ['yard']) => {
      const project = newGame(hero, { gameSystems: { [FIGHTING]: { enabled: true } } })
      project.items = items as GameProjectData['items']
      project.maps = mapIds.map((id) => ({ id, name: id, path: `${id}.json` })) as GameProjectData['maps']
      project.entityLibrary = [...(project.entityLibrary ?? []), ...there]
      const objectPlacements = there.map(({ id }) => ({ id, defId: id, layerId: 'l', tileX: 1, tileY: 1 }))
      const maps = [{ id: 'yard', objectPlacements }] as unknown as Parameters<typeof heroWithoutSwing>[0]['maps']
      return heroWithoutSwing({ project, maps, characterIds: [] })?.id ?? null
    }

    await it('finds them while nobody gives anything for the hand', async () => {
      expect(found([HELD], [wolf])).toBe('hero')
      expect(found([HELD], [wolf, chest('hat')])).toBe('hero')
      expect(found([HELD], [wolf, chest('sword')])).toBe(null)
      expect(found([HELD, { type: 'outfit', hand: 'sword' }], [wolf])).toBe(null)
    })

    await it('says nothing without an enemy, of a hero who always hits, and while a map is not read', async () => {
      expect(found([HELD], [])).toBe(null)
      expect(found([OWN_WEAPON], [wolf])).toBe(null)
      expect(found([HELD], [wolf], ['yard', 'attic'])).toBe(null)
    })
  })

  await describe('hero kit — an Undo that comes late', async () => {
    await it('keeps what was changed on the hero meanwhile', async () => {
      const data = newGame()
      const { store } = editor(data)
      const made = makeEnemy(store)
      const hero = heroOf(data)
      const components = hero.components.map((c) => (c.type === 'stats' ? { ...c, maxHp: 5 } : c))
      store.upsertEntity({ ...hero, name: 'Mia II', components }, 'cast')
      made.undo()
      expect(typesOf(data)).toStrictEqual(['visual', 'movement', 'stats'])
      expect([heroOf(data).name, getComponentData(heroOf(data), 'stats')?.maxHp]).toStrictEqual(['Mia II', 5])
    })

    await it('leaves the hero armed for a second enemy made meanwhile', async () => {
      const data = newGame()
      const { store } = editor(data)
      const first = makeEnemy(store)
      const second = makeEnemy(store)
      expect(second.fighting).toBe(null)
      first.undo()
      expect(data.entityLibrary!.map((e) => e.id)).toStrictEqual(['hero', 'friend', second.id])
      expect(typesOf(data)).toContain('weapon')
      expect(fighting(data)).toBe(true)
    })

    await it('leaves a system alone that was switched on meanwhile', async () => {
      const data = newGame()
      const { store } = editor(data)
      const made = makeEnemy(store)
      store.setGameSystemEnabled('swimming', true)
      made.undo()
      expect(data.gameSystems).toStrictEqual({ audio: { enabled: true }, swimming: { enabled: true } })
    })
  })

  await describe('hero kit — two people', async () => {
    await it('gives both the same project, after the tap and after Undo', async () => {
      const mine = newGame([], { gameSystems: undefined })
      const theirs = structuredClone(mine)
      const me = editor(mine)
      const you = editor(theirs)
      const before = written(mine)
      const deliver = () => {
        for (const op of me.sent.splice(0)) you.store.applyRemoteProjectOp(op)
      }
      const made = makeEnemy(me.store)
      // The system first: a peer must know it when a thing that needs it arrives.
      expect(me.sent.map((op) => op.kind)).toStrictEqual([
        GAME_SYSTEMS_SET_KIND,
        ENTITY_UPSERT_KIND,
        ENTITY_UPSERT_KIND,
      ])
      deliver()
      expect(written(theirs)).toBe(written(mine))
      expect(typesOf(theirs)).toContain('weapon')
      made.undo()
      deliver()
      expect([written(mine), written(theirs)]).toStrictEqual([before, before])
      expect(you.sent.length).toBe(0)
    })
  })
}
