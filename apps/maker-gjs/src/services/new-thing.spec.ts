import { describe, expect, it } from '@gjsify/unit'
import {
  BUILT_IN_GAME_SYSTEMS,
  effectiveGameSystems,
  type EntityDefinition,
  ENTITY_UPSERT_KIND,
  GAME_SYSTEMS_SET_KIND,
  type GameProjectData,
  getComponentData,
  ITEM_UPSERT_KIND,
  type ProjectOp,
} from '@pixelrpg/engine'

import { choicesFor } from './behaviour-choice.ts'
import { GATE_OPEN_FLAG, offeredTemplates } from './entity-templates.ts'
import { createThing, freeKey, gateActions, openFlag, switchToPlace, thingToHide } from './new-thing.ts'
import { noFiles } from './no-files.test-data.ts'
import { NEW_SWITCH, switchesIn, switchFlagOf, switchValue } from './openers.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore, type ProjectSyncSession } from './project-store.ts'
import { parseStarterPacks } from './starter-packs.ts'

const packs = parseStarterPacks({
  packs: [
    {
      id: 'roguelike',
      name: 'Roguelike',
      spriteSet: 'a/b.json',
      license: 'CC0',
      credit: { id: 'c', role: 'art', name: 'Someone' },
      pictures: { chest: [608, 665], door: [32, 94], shop: [240], lock: [203, 262], key: [266], switch: [954, 955] },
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
  const store = new ProjectStore(noFiles())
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
  await describe('new thing — nothing the simple view would have to confess', async () => {
    await it('somebody new is listed among the characters, unless there is no picture of them', async () => {
      const made = (template: string, figure: object) => {
        const data = newGame()
        createThing(makeStore(data).store, packs, template, plain, figure)
        return data.entityLibrary?.[0].editorData?.template
      }
      const picture = { spriteSetId: 'roguelike', ids: [3] as const }
      expect(made('npc', { picture })).toBe('character')
      expect(made('npc', {})).toBe('npc')
      expect(made('sign', { picture })).toBe('sign')
    })

    const everySystem = Object.fromEntries(Object.keys(BUILT_IN_GAME_SYSTEMS).map((id) => [id, { enabled: true }]))
    const games = {
      'a new game': newGame,
      'a game without the pack': () => newGame(['other']),
      'a game with every system on': () => ({ ...newGame(), gameSystems: everySystem }),
    }
    for (const [title, game] of Object.entries(games)) {
      await it(`shows no "Simple view hides" banner for any ready-made thing: ${title}`, async () => {
        const told: string[] = []
        for (const template of offeredTemplates(game())) {
          for (const behaviour of [undefined, ...(choicesFor(template)?.choices.map((c) => c.value) ?? [])]) {
            const { store } = makeStore(game())
            expect(createThing(store, packs, template.id, plain, { behaviour }) !== null).toBe(true)
            if (store.hasSimpleViewHiddenContent()) told.push(`${template.id} ${behaviour ?? ''}`.trim())
          }
        }
        expect(told).toStrictEqual([])
      })
    }

    await it('still says so once somebody wrote a script', async () => {
      const data = newGame()
      const { store } = makeStore(data)
      createThing(store, packs, 'chest', plain)
      const [chest] = data.entityLibrary!
      store.upsertEntity({ ...chest, components: [...chest.components, { type: 'script', scriptId: 's' }] }, 'objects')
      expect(store.hasSimpleViewHiddenContent()).toBe(true)
      store.upsertEntity(chest, 'objects')
      expect(store.hasSimpleViewHiddenContent()).toBe(false)
    })
  })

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

    await it('wears the picture somebody brought, shut and open', async () => {
      const own = { spriteSetId: 'dragon-a1', ids: [0] } as const
      const data = newGame()
      createThing(makeStore(data).store, packs, 'chest', plain, { picture: own })
      const chest = data.entityLibrary![0]
      const open = chest.states?.[0].components?.find((c) => c.type === 'visual')
      for (const look of [picture(data), open]) {
        expect(look).toStrictEqual({ type: 'visual', spriteSetId: 'dragon-a1', spriteId: 0 })
      }
    })

    await it('leaves the picture empty in a project without the pack', async () => {
      const data = newGame(['other'])
      createThing(makeStore(data).store, packs, 'chest', plain)
      expect(picture(data)?.spriteSetId).toBe('')
    })
  })

  await describe('new thing — something to pick up', async () => {
    const itemOf = (data: GameProjectData, name: string) => {
      const thing = data.entityLibrary!.find((e) => e.name === name)!
      return { gives: getComponentData(thing, 'item')?.itemId, look: getComponentData(thing, 'visual')?.spriteId }
    }

    await it('is an item of that name at once', async () => {
      const data = newGame()
      createThing(makeStore(data).store, packs, 'item', plain, { name: 'Sword' })
      expect(data.items?.map(({ name, kind }) => ({ name, kind }))).toStrictEqual([{ name: 'Sword', kind: 'thing' }])
      expect(itemOf(data, 'Sword').gives).toBe(data.items![0].id)
    })

    await it('gives the chosen item and looks like it', async () => {
      const icon = { spriteSetId: 'roguelike', spriteId: 7 }
      const data = { ...newGame(), items: [{ id: 'bell', name: 'Bell', kind: 'thing' as const, icon }] }
      createThing(makeStore(data).store, packs, 'item', plain, { name: 'Loud bell', itemId: 'bell' })
      expect(itemOf(data, 'Loud bell')).toStrictEqual({ gives: 'bell', look: 7 })
      expect(data.items.length).toBe(1)
    })

    await it('gives the chosen item, but looks like the picture somebody brought', async () => {
      const icon = { spriteSetId: 'roguelike', spriteId: 7 }
      const data = { ...newGame(), items: [{ id: 'bell', name: 'Bell', kind: 'thing' as const, icon }] }
      const own = { spriteSetId: 'drawing-a1', ids: [0] } as const
      createThing(makeStore(data).store, packs, 'item', plain, { name: 'Loud bell', itemId: 'bell', picture: own })
      expect(itemOf(data, 'Loud bell')).toStrictEqual({ gives: 'bell', look: 0 })
      expect(data.items[0].icon).toStrictEqual(icon)
    })

    await it('takes the item that has the name already, and makes no second one', async () => {
      const data = { ...newGame(), items: [{ id: 'k', name: 'Old Key', kind: 'key' as const }] }
      createThing(makeStore(data).store, packs, 'item', plain, { name: 'old key' })
      expect(itemOf(data, 'old key').gives).toBe('k')
      expect(data.items.length).toBe(1)
    })

    await it('takes the item it made back with it, and leaves one that was there', async () => {
      const data = newGame()
      const { store } = makeStore(data)
      createThing(store, packs, 'item', plain, { name: 'Sword' })!.undo()
      expect(data.items ?? []).toStrictEqual([])
      store.upsertItem({ id: 'bell', name: 'Bell', kind: 'thing' })
      createThing(store, packs, 'item', plain, { name: 'Bell' })!.undo()
      expect(data.items?.map(({ id }) => id)).toStrictEqual(['bell'])
    })
  })

  await describe('new thing — a weapon', async () => {
    const fighting = () => ({ ...newGame(), gameSystems: { 'combat-action': { enabled: true } } })
    const swordPack = parseStarterPacks({
      packs: [
        {
          id: 'sword',
          name: 'Sword',
          spriteSet: 'a/s.json',
          license: 'CC0',
          credit: { id: 's', role: 'art', name: 'Someone' },
          pictures: { weapon: [0] },
        },
      ],
    })

    await it('is held in the hand and makes the hero stronger at once', async () => {
      const data = { ...fighting(), spriteSets: newGame(['sword']).spriteSets }
      createThing(makeStore(data).store, swordPack, 'weapon', plain, { name: 'Sword' })
      const [{ id, ...item }] = data.items!
      const icon = { spriteSetId: 'sword', spriteId: 0 }
      expect(item).toStrictEqual({ name: 'Sword', kind: 'gear', slot: 'hand', modifiers: { attack: 1 }, icon })
      const [thing] = data.entityLibrary!
      expect(getComponentData(thing, 'item')?.itemId).toBe(id)
      expect(getComponentData(thing, 'visual')).toStrictEqual({ type: 'visual', ...icon })
    })

    await it('is as strong as somebody says', async () => {
      const data = fighting()
      createThing(makeStore(data).store, packs, 'weapon', plain, { name: 'Axe', strength: 4 })
      expect(data.items?.[0].modifiers).toStrictEqual({ attack: 4 })
    })

    await it('takes the weapon of that name, but nothing that cannot be held', async () => {
      const gear = { id: 'axe', name: 'Axe', kind: 'gear' as const, slot: 'hand' as const }
      const data = { ...fighting(), items: [gear, { id: 'stick', name: 'Stick', kind: 'thing' as const }] }
      const { store } = makeStore(data)
      createThing(store, packs, 'weapon', plain, { name: 'axe' })
      expect(data.items.length).toBe(2)
      const made = createThing(store, packs, 'weapon', plain, { name: 'Stick' })!
      expect(data.items.map(({ name, kind }) => `${name} ${kind}`)).toStrictEqual([
        'Axe gear',
        'Stick thing',
        'Stick gear',
      ])
      made.undo()
      expect(data.items.length).toBe(2)
    })
  })

  await describe('new thing — a chest and what is inside', async () => {
    const given = (data: GameProjectData) =>
      (getComponentData(data.entityLibrary![0], 'actions') as unknown as { actions: { itemId?: string }[] }).actions[0]
        .itemId

    await it('holds the chosen item, a new one, or waits for it', async () => {
      const bell = { id: 'bell', name: 'Bell', kind: 'thing' as const }
      const chosen = { ...newGame(), items: [bell] }
      createThing(makeStore(chosen).store, packs, 'chest', plain, { itemId: 'bell' })
      expect([given(chosen), chosen.items.length]).toStrictEqual(['bell', 1])

      const made = { ...newGame(), items: [bell] }
      const { store, sent } = makeStore(made)
      createThing(store, packs, 'chest', plain, { newItem: 'Crown' })
      expect(made.items.map(({ name }) => name)).toStrictEqual(['Bell', 'Crown'])
      expect(given(made)).toBe((made.items[1] as { id: string }).id)
      // A friend must know the item when the chest arrives.
      const kinds = sent.map(({ kind }) => kind)
      expect(kinds.indexOf(ITEM_UPSERT_KIND)).toBeGreaterThan(-1)
      expect(kinds.indexOf(ITEM_UPSERT_KIND)).toBeLessThan(kinds.indexOf(ENTITY_UPSERT_KIND))

      const seen = newGame()
      const crown = { spriteSetId: 'roguelike', ids: [266] as const }
      createThing(makeStore(seen).store, packs, 'chest', plain, { newItem: 'Crown', newItemPicture: crown })
      expect(seen.items?.[0].icon).toStrictEqual({ spriteSetId: 'roguelike', spriteId: 266 })

      const later = newGame()
      createThing(makeStore(later).store, packs, 'chest', plain)
      expect([given(later), later.items]).toStrictEqual(['', undefined])
    })

    await it('holds the new item where both are named, and the chosen one stays as it is', async () => {
      const bell = { id: 'bell', name: 'Bell', kind: 'thing' as const }
      const data = { ...newGame(), items: [bell] }
      createThing(makeStore(data).store, packs, 'chest', plain, { itemId: 'bell', newItem: 'Crown' })
      expect(data.items.map(({ name }) => name)).toStrictEqual(['Bell', 'Crown'])
      expect(given(data)).toBe((data.items[1] as { id: string }).id)
    })

    await it('takes the new item back with the chest, and leaves one that was there', async () => {
      const data = newGame()
      const { store } = makeStore(data)
      createThing(store, packs, 'chest', plain, { newItem: 'Crown' })!.undo()
      expect(data.items ?? []).toStrictEqual([])
      store.upsertItem({ id: 'bell', name: 'Bell', kind: 'thing' })
      createThing(store, packs, 'chest', plain, { newItem: 'bell' })!.undo()
      expect(data.items?.map(({ id }) => id)).toStrictEqual(['bell'])
    })
  })

  await describe('new thing — a gate and its key', async () => {
    await it('makes the key along with it: an item, and a thing that gives it', async () => {
      const data = newGame()
      const created = createThing(makeStore(data).store, packs, 'lock', plain)!
      const icon = { spriteSetId: 'roguelike', spriteId: 266 }
      const id = data.items![0].id
      expect(data.items).toStrictEqual([{ id, name: 'Key', kind: 'key', icon }])
      const key = data.entityLibrary!.find((e) => e.id === created.keyThingId)!
      expect(getComponentData(key, 'item')?.itemId).toBe(id)
      expect(getComponentData(key, 'visual')).toStrictEqual({ type: 'visual', ...icon })
      const gate = JSON.stringify(data.entityLibrary!.find((e) => e.id === created.id))
      // Asked for once and taken once.
      expect(gate.split(`"itemId":"${id}"`).length - 1).toBe(2)
      expect(gate).not.toContain('"itemId":""')
    })

    await it('gives a second gate a key of its own', async () => {
      const data = newGame()
      const { store } = makeStore(data)
      createThing(store, packs, 'lock', plain)
      createThing(store, packs, 'lock', plain, { name: 'Gate 2' })
      expect(data.items?.map((i) => i.name)).toStrictEqual(['Key', 'Key 2'])
      const second = data.entityLibrary!.find((e) => e.name === 'Gate 2')
      expect(JSON.stringify(second)).toContain(data.items![1].id)
      expect(JSON.stringify(second)).not.toContain(data.items![0].id)
      expect(data.flags?.length).toBe(1)
    })

    await it('takes a key the project has, and makes none', async () => {
      const data = { ...newGame(), items: [{ id: 'old', name: 'Old key', kind: 'key' as const }] }
      const created = createThing(makeStore(data).store, packs, 'lock', plain, { itemId: 'old' })!
      expect([created.keyThingId, data.items.length, data.entityLibrary?.length]).toStrictEqual([null, 1, 1])
      expect(JSON.stringify(data.entityLibrary)).toContain('"itemId":"old"')
    })

    await it('lends the list of a gate to a door, with the item in every place', async () => {
      const list = gateActions(newGame() as never, 'ticket')
      expect(list.length).toBe(1)
      expect(JSON.stringify(list).split('"itemId":"ticket"').length - 1).toBe(2)
      const { store } = makeStore(newGame())
      const flags = [openFlag(store, plain), openFlag(store, plain)]
      expect([flags, store.flags().map(({ id, scope }) => [id, scope])]).toStrictEqual([
        ['door-open', 'door-open'],
        [['door-open', 'thing']],
      ])
      // A gate that a switch opened so far has no flag of its own yet.
      expect(openFlag(store, plain, GATE_OPEN_FLAG)).toBe('gate-open')
      expect(store.flags().map(({ id, scope }) => [id, scope])).toStrictEqual([
        ['door-open', 'thing'],
        ['gate-open', 'thing'],
      ])
      expect(JSON.stringify(gateActions(newGame() as never, 'ticket', 'door-open'))).toContain('"flag":"door-open"')
    })

    await it('starts on a key that opens nothing yet, else on a new one', async () => {
      const data = newGame()
      expect(freeKey(data, [], packs)).toBe(undefined)
      data.items = [
        { id: 'pie', name: 'Pie', kind: 'thing' },
        { id: 'toms', name: "Tom's key", kind: 'key' },
      ]
      expect(freeKey(data, [], packs)).toBe('toms')
      createThing(makeStore(data).store, packs, 'lock', plain, { itemId: 'toms' })
      expect(freeKey(data, [], packs)).toBe(undefined)
      // Made in a talk, where nobody says that it is a key: its picture does.
      const icon = { spriteSetId: 'roguelike', spriteId: 266 }
      data.items!.push({ id: 'old', name: 'Old key', kind: 'thing', icon })
      expect(freeKey(data, [], packs)).toBe('old')
    })

    await it('names the thing that has to be hidden, as long as the item is nowhere to be got', async () => {
      const lies = { id: 'paper', name: 'Ticket', components: [{ type: 'item', itemId: 'ticket' }] }
      const map = (...objectPlacements: object[]) => [{ id: 'm', objectPlacements }] as never
      const hide = (library: object[], maps = map()) =>
        thingToHide({ ...newGame(), entityLibrary: library } as never, maps, 'ticket')
      expect(hide([])).toBe(null)
      expect(hide([lies])).toBe('paper')
      expect(hide([lies], map({ id: 'p', defId: 'paper' }))).toBe(null)
      for (const giver of [
        { type: 'shop', stock: [{ itemId: 'ticket' }] },
        { type: 'actions', actions: [{ id: 'g', type: 'give-item', itemId: 'ticket' }] },
      ]) {
        expect(hide([lies, { id: 'inga', name: 'Inga', components: [giver] }])).toBe(null)
      }
    })

    await it('takes all of it back with one Undo', async () => {
      const data = newGame()
      createThing(makeStore(data).store, packs, 'lock', plain)!.undo()
      expect([data.entityLibrary, data.items ?? [], data.flags ?? []]).toStrictEqual([[], [], []])
    })

    await it('leaves a key that another gate needs by now', async () => {
      const data = newGame()
      const { store } = makeStore(data)
      const first = createThing(store, packs, 'lock', plain)!
      const second = createThing(store, packs, 'lock', plain, { name: 'Other', itemId: data.items![0].id })!
      first.undo()
      expect(data.items?.map((i) => i.name)).toStrictEqual(['Key'])
      expect(data.entityLibrary?.map((e) => e.id).sort()).toStrictEqual([second.id, first.keyThingId].sort())
      expect(data.flags?.length).toBe(1)
    })
  })

  await describe('new thing — a switch, and a gate that it opens', async () => {
    const actionsOf = (thing: EntityDefinition | undefined) => getComponentData(thing!, 'actions')?.actions

    await it('sets a flag of its own for the whole game, and looks pressed then', async () => {
      const data = newGame()
      const { store } = makeStore(data)
      createThing(store, packs, 'switch', plain, { name: 'Lever' })
      createThing(store, packs, 'switch', plain, { name: 'Lever 2' })
      expect(data.flags?.map(({ name, scope, initial }) => [name, scope, initial])).toStrictEqual([
        ['Lever is on', 'game', false],
        ['Lever 2 is on', 'game', false],
      ])
      const [first, second] = data.entityLibrary!
      const [flag, other] = data.flags!.map(({ id }) => id)
      expect(actionsOf(first)).toStrictEqual([{ id: 'a-press', type: 'set-flag', flag, value: true }])
      expect(first.states?.[0].when).toStrictEqual({ flag })
      expect(first.states?.[0].components).toStrictEqual([
        { type: 'visual', spriteSetId: 'roguelike', spriteId: 955 },
        { type: 'actions', actions: [] },
      ])
      expect(second.states?.[0].when).toStrictEqual({ flag: other })
      expect(switchesIn(data.entityLibrary!, data.flags!)).toStrictEqual([
        { thingId: first.id, name: 'Lever', flag, picture: { spriteSetId: 'roguelike', spriteId: 954 } },
        { thingId: second.id, name: 'Lever 2', flag: other, picture: { spriteSetId: 'roguelike', spriteId: 954 } },
      ])
    })

    await it('opens a gate as long as it is on, without a key and without a memory of the gate', async () => {
      const data = newGame()
      const { store } = makeStore(data)
      createThing(store, packs, 'switch', plain, { name: 'Lever' })
      const [{ id: flag }] = data.flags!
      const made = createThing(store, packs, 'lock', plain, { switchFlag: flag })!
      const gate = data.entityLibrary!.find(({ id }) => id === made.id)!
      expect([made.keyThingId, data.items ?? [], data.flags!.length]).toStrictEqual([null, [], 1])
      expect(gate.states?.[0].when).toStrictEqual({ flag })
      expect(gate.states?.[0].components?.[1]).toStrictEqual({ type: 'collision', blocking: false })
      expect((actionsOf(gate) as { type: string }[]).map(({ type }) => type)).toStrictEqual(['show-text'])
      expect(store.hasSimpleViewHiddenContent()).toBe(false)
    })

    await it('comes along with the gate that wants a new one, and goes with its Undo', async () => {
      const data = newGame()
      const { store } = makeStore(data)
      const made = createThing(store, packs, 'lock', plain, { switchFlag: '' })!
      const lever = data.entityLibrary!.find(({ id }) => id === made.keyThingId)
      expect(lever?.editorData?.template).toBe('switch')
      const gate = data.entityLibrary!.find(({ id }) => id === made.id)
      expect(gate?.states?.[0].when).toStrictEqual({ flag: data.flags![0].id })
      expect(switchToPlace(data, [], data.flags![0].id)).toBe(made.keyThingId)
      const map = { objectPlacements: [{ id: 'p', defId: made.keyThingId }] } as never
      expect(switchToPlace(data, [map], data.flags![0].id)).toBe(null)
      made.undo()
      expect([data.entityLibrary, data.flags, data.items ?? []]).toStrictEqual([[], [], []])
    })

    await it('stays when another gate waits for it by now', async () => {
      const data = newGame()
      const { store } = makeStore(data)
      const first = createThing(store, packs, 'lock', plain, { switchFlag: '' })!
      const second = createThing(store, packs, 'lock', plain, { switchFlag: data.flags![0].id })!
      first.undo()
      expect(data.entityLibrary!.map(({ id }) => id).sort()).toStrictEqual([first.keyThingId!, second.id].sort())
      expect(data.flags!.length).toBe(1)
    })

    await it('takes no key for a switch: the ids of items have no colon', async () => {
      expect(['toms-key', '', switchValue('lever'), NEW_SWITCH].map(switchFlagOf)).toStrictEqual([
        null,
        null,
        'lever',
        '',
      ])
    })
  })

  await describe('new thing — a system that is off', async () => {
    await it('offers Enemy, what is carried or breaks, Shop and Inn last, saying what they turn on', async () => {
      const offered = offeredTemplates(newGame())
      expect(offered.slice(-4).map((t) => [t.id, t.turnsOn?.id])).toStrictEqual([
        ['carriable', 'carrying'],
        ['breakable', 'carrying'],
        ['shop', 'economy'],
        ['inn', 'economy'],
      ])
      // The weapon is an item to find; it would turn on fighting for nothing.
      expect(offered.filter((t) => t.turnsOn?.id === 'combat-action').map((t) => t.id)).toStrictEqual(['enemy'])
      const on = offeredTemplates({
        gameSystems: {
          economy: { enabled: true },
          'combat-action': { enabled: true },
          carrying: { enabled: true },
        },
      })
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

    await it('offers Undo until the thing is changed or the system has another user', async () => {
      for (const later of ['rename', 'inn', 'flag'] as const) {
        const data = newGame()
        const { store } = makeStore(data)
        const created = createThing(store, packs, 'shop', plain)!
        const was = created.left()
        if (later === 'rename') store.upsertEntity({ ...data.entityLibrary![0], name: 'Bakery' }, 'objects')
        else if (later === 'inn') createThing(store, packs, 'inn', plain)
        else store.upsertFlag({ id: 'f', name: 'f', kind: 'yes-no', initial: false, scope: 'game' })
        expect(created.left() === was).toBe(later === 'flag')
      }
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
      const second = createThing(store, packs, 'inn', plain)
      first.undo()
      expect(data.entityLibrary?.map((e) => e.id)).toStrictEqual([second?.id])
      expect(economyOn(data)).toBe(true)
    })
  })

  await describe('new thing — in a game that carries', async () => {
    const carrying = (): GameProjectData => ({ ...newGame(), gameSystems: { carrying: { enabled: true } } })
    const own = { spriteSetId: 'roguelike', ids: [7] as const }
    const carriable = (data: GameProjectData) => getComponentData(data.entityLibrary![0], 'carriable')
    const made = (data: GameProjectData, template: string, tags: readonly string[] = []) => {
      createThing(makeStore(data).store, packs, template, plain, { picture: own, tagsOf: () => tags })
      return carriable(data)
    }

    await it('is a sign one can pull out of the earth, and only there', async () => {
      expect(made(carrying(), 'sign')?.leaves).toBe('hole')
      expect(made(newGame(), 'sign')).toBe(undefined)
    })

    await it('leaves a hole when a plant is lifted, and none for a pot', async () => {
      expect(made(carrying(), 'carriable', ['nature', 'bush'])).toStrictEqual({ type: 'carriable', leaves: 'hole' })
      expect(made(carrying(), 'carriable', ['nature', 'pot'])).toStrictEqual({ type: 'carriable' })
      expect(made(carrying(), 'breakable', ['flower'])).toStrictEqual({
        type: 'carriable',
        breaks: true,
        leaves: 'hole',
      })
    })

    await it('leaves a chest and a door where they stand', async () => {
      for (const template of ['chest', 'door']) expect(made(carrying(), template, ['nature'])).toBe(undefined)
    })
  })
}
