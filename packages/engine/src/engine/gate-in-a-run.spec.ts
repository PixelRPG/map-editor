/**
 * A locked gate and a door that is a `teleport` component, in a project that
 * is really played: made of the same parts as the editor's templates.
 */

import { named } from '../utils/named.fixture.ts'
import { heard } from '../utils/heard.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import type { Actor } from 'excalibur'
import {
  ActionRunComponent,
  CollisionComponent,
  EntityStatesComponent,
  PlacementIdComponent,
  TileTransformComponent,
} from '../components/index.ts'
import { actorFootOffset } from '../services/actor-tile.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { applyEntityUpsert, applyFlagUpsert, applyGameSystemsSet, applyItemUpsert } from '../sync/project-operations.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** Shut until its own `flag` is set, then open and free to walk through. */
const opening = (id: string, flag: string, actions: unknown[], more: unknown[] = []) =>
  ({
    id,
    name: id,
    components: [
      { type: 'collision' },
      { type: 'trigger', on: 'action-button' },
      { type: 'actions', actions },
      ...more,
    ],
    states: [
      {
        id: 'open',
        when: { flag },
        components: [
          { type: 'collision', blocking: false },
          { type: 'actions', actions: [] },
        ],
      },
    ],
  }) as unknown as EntityDefinition

const gate = (id: string, itemId: string) =>
  opening(id, 'gate-open', [
    {
      id: 'if',
      type: 'if',
      condition: { type: 'has-item', itemId },
      // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
      then: [
        { id: 'take', type: 'take-item', itemId, qty: 1 },
        { id: 'open', type: 'set-flag', flag: 'gate-open', value: true },
      ],
      otherwise: [{ id: 'shut', type: 'show-text', text: 'It is locked.' }],
    },
  ])

const press = (value: boolean) => ({
  type: 'actions',
  actions: [{ id: 'press', type: 'set-flag', flag: 'lever', value }],
})

/** One that goes on and off. */
const lever = {
  id: 'lever',
  name: 'lever',
  components: [{ type: 'collision' }, { type: 'trigger', on: 'action-button' }, press(true)],
  states: [{ id: 'on', when: { flag: 'lever' }, components: [press(false)] }],
} as unknown as EntityDefinition

const gateOfLever = opening('lever-gate', 'lever', [
  { id: 'shut', type: 'show-text', text: 'Something else opens it.' },
])

/** Somebody who can walk. */
const wolf = {
  id: 'wolf',
  name: 'wolf',
  components: [{ type: 'collision' }, { type: 'movement', tilesPerSec: 4 }],
} as unknown as EntityDefinition

const openDoor = { id: 'open', type: 'set-flag', flag: 'door-open', value: true }
const toCave = { type: 'teleport', targetMapId: 'cave', targetTileX: 4, targetTileY: 3 }

/** A way without a state for "open": its lock remembers that by itself, as the editor makes it. */
const hiddenWay = {
  id: 'way',
  name: 'way',
  components: [
    { type: 'trigger', on: 'walk-onto' },
    {
      type: 'actions',
      actions: [
        {
          id: 'if',
          type: 'if',
          condition: {
            type: 'any',
            of: [
              { type: 'has-item', itemId: 'key' },
              { type: 'flag-is', flag: 'door-open', equals: true },
            ],
          },
          // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
          then: [
            { id: 'take', type: 'take-item', itemId: 'key', qty: 1, once: true },
            { id: 'open', type: 'set-flag', flag: 'door-open', value: true },
          ],
          otherwise: [
            { id: 'shut', type: 'show-text', text: 'It is locked.' },
            { id: 'stop', type: 'stop' },
          ],
        },
      ],
    },
    toCave,
  ],
} as unknown as EntityDefinition

async function play(actions: unknown[] = [openDoor], target: Record<string, unknown> = toCave) {
  const game = await open()
  const { engine, data, maps } = game
  for (const id of ['gate-open', 'door-open'])
    applyFlagUpsert(data, { id, name: id, kind: 'yes-no', initial: false, scope: 'thing' })
  applyItemUpsert(data, { id: 'key', name: 'Key', kind: 'key' })
  applyEntityUpsert(data, gate('gate', 'key'))
  applyEntityUpsert(data, opening('door', 'door-open', actions, [target]))
  applyEntityUpsert(data, opening('old-door', 'door-open', [openDoor, { id: 'tp', ...toCave }]))
  applyEntityUpsert(data, hiddenWay)
  applyFlagUpsert(data, { id: 'lever', name: 'Lever is on', kind: 'yes-no', initial: false, scope: 'game' })
  applyEntityUpsert(data, lever)
  applyEntityUpsert(data, gateOfLever)
  applyEntityUpsert(data, wolf)
  applyGameSystemsSet(data, { 'combat-action': { enabled: false } })
  maps.room.objectPlacements = [
    place('g1', 1, 'gate'),
    place('g2', 2, 'gate'),
    place('d1', 3, 'door'),
    place('d2', 4, 'old-door'),
    place('w1', 5, 'way'),
    place('g3', 6, 'lever-gate'),
    place('s1', 7, 'lever'),
    // On the map, with room to stand in and to walk on.
    { ...place('g5', 3, 'lever-gate'), tileY: 3 },
    { ...place('w2', 1, 'wolf'), tileY: 5 },
  ]
  maps.cave.objectPlacements = [place('g4', 1, 'lever-gate')]
  await engine.loadMap('room')
  engine.setSaveStore(memorySaves())
  engine.events.on(EngineEvent.TELEPORT_REQUESTED, ({ targetMapId, targetTileX, targetTileY }) =>
    (engine as unknown as { loader: ProjectLoader }).loader.teleport(targetMapId, targetTileX, targetTileY),
  )
  engine.setRuntimeMode(true)
  game.frame(4)

  const texts: string[] = []
  engine.events.on(EngineEvent.SHOW_TEXT_REQUESTED, ({ text }) => void texts.push(heard(text)))
  const errors: string[] = []
  engine.events.on(EngineEvent.ERROR, ({ message }) => void errors.push(message))
  const thing = (id: string) => {
    const found = game.entities().find((e) => e.get(PlacementIdComponent)?.id === id)
    if (!found) throw new Error(`no thing ${id}`)
    return found
  }
  return {
    ...game,
    texts,
    errors,
    /** The action button in front of `id`, and what it sets going. */
    async use(id: string) {
      engine.events.emit(EngineEvent.TRIGGER_FIRED, { entityId: thing(id).id, by: 'action-button' })
      game.frame(3)
      await settled()
    },
    async read() {
      engine.events.emit(EngineEvent.DIALOGUE_CLOSED, {})
      game.frame(3)
      await settled()
    },
    /** Open by its state, and no longer in the way. */
    isOpen: (id: string) =>
      thing(id).get(EntityStatesComponent)?.activeStateId === 'open' && !thing(id).has(CollisionComponent),
    isBlocked: () => game.scene().mapResource.getTileMapForPlane('ground')?.getTile(3, 3)?.isSolid,
    /** Put the hero's feet there, in tiles: 3.5 is the middle of tile 3. */
    stand(x: number, y: number) {
      const hero = game.heroes()[0] as Actor
      hero.pos.x = x * 16
      hero.pos.y = y * 16 - actorFootOffset(hero)
      game.frame(3)
    },
    /** Lead somebody to a tile, as their own walk does. */
    lead(id: string, tileX: number, tileY: number) {
      const who = thing(id) as Actor
      who.pos.x = (tileX + 0.5) * 16
      who.pos.y = (tileY + 0.5) * 16
      Object.assign(who.get(TileTransformComponent), { tileX, tileY })
      engine.events.emit(EngineEvent.NPC_TILE_CHANGED, { who: named(who) })
      game.frame(3)
    },
    async saveAndLoad() {
      engine.events.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      const content = await engine.saveStore?.read('1')
      if (!content || !('file' in content)) throw new Error('nothing was saved')
      await engine.loadSave(content.file)
      game.frame(3)
    },
    talks: (id: string) => thing(id).has(ActionRunComponent),
    keys: () => engine.getRuntimeSnapshot()?.players.local?.bag.key ?? 0,
    mapId: () => engine.currentMapId,
  }
}

export default async () => {
  await describe('a locked gate', async () => {
    if (!DOM_AVAILABLE) return

    await it('stays shut and says so without the key', async () => {
      const game = await play()
      await game.use('g1')
      expect(game.texts).toStrictEqual(['It is locked. You need “Key”.'])
      await game.read()
      expect(game.isOpen('g1')).toBe(false)
    })

    await it('uses up one key, and the next gate needs one of its own', async () => {
      const game = await play()
      game.engine.setBagItem('local', 'key', 1)
      await game.use('g1')
      expect([game.isOpen('g1'), game.isOpen('g2'), game.keys()]).toStrictEqual([true, false, 0])
      await game.use('g2')
      expect(game.texts).toStrictEqual(['It is locked. You need “Key”.'])
      await game.read()
      expect(game.isOpen('g2')).toBe(false)
      game.engine.setBagItem('local', 'key', 1)
      await game.use('g2')
      expect(game.isOpen('g2')).toBe(true)
    })

    await it('stays open through a door and after a load', async () => {
      const game = await play()
      const { engine } = game
      game.engine.setBagItem('local', 'key', 1)
      await game.use('g1')
      await engine.loadMap('cave', { keepRuntimeMode: true })
      await engine.loadMap('room', { keepRuntimeMode: true })
      game.frame(3)
      expect([game.isOpen('g1'), game.isOpen('g2')]).toStrictEqual([true, false])

      engine.events.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      const content = await engine.saveStore?.read('1')
      if (!content || !('file' in content)) throw new Error('nothing was saved')
      await engine.newGame('room')
      game.frame(3)
      expect(game.isOpen('g1')).toBe(false)
      await engine.loadSave(content.file)
      game.frame(3)
      expect([game.isOpen('g1'), game.isOpen('g2')]).toStrictEqual([true, false])
    })
  })

  await describe('a gate that a switch opens', async () => {
    if (!DOM_AVAILABLE) return

    await it('is open as long as the switch is on, and shuts again', async () => {
      const game = await play()
      await game.use('g3')
      expect([game.texts, game.isOpen('g3')]).toStrictEqual([['Something else opens it.'], false])
      await game.read()
      await game.use('s1')
      expect([game.isOpen('g3'), game.isOpen('g1')]).toStrictEqual([true, false])
      await game.use('s1')
      expect(game.isOpen('g3')).toBe(false)
    })

    await it('stays open on the other side of a door', async () => {
      const game = await play()
      await game.use('s1')
      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      game.frame(3)
      expect(game.isOpen('g4')).toBe(true)
      await game.engine.loadMap('room', { keepRuntimeMode: true })
      game.frame(3)
      expect(game.isOpen('g3')).toBe(true)
    })
  })

  await describe('a gate that shuts while somebody stands in it', async () => {
    if (!DOM_AVAILABLE) return

    /** The lever is on and off again, with `enter` between the two. */
    const shutOn = async (enter: (game: Awaited<ReturnType<typeof play>>) => void) => {
      const game = await play()
      await game.use('s1')
      enter(game)
      await game.use('s1')
      return game
    }

    await it('stays open until the hero is off its tile', async () => {
      const game = await shutOn(({ stand }) => stand(3.5, 3.5))
      expect([game.isOpen('g5'), game.isBlocked()]).toStrictEqual([true, false])
      // One foot is still in it.
      game.stand(3.5, 4.1)
      expect(game.isOpen('g5')).toBe(true)
      game.stand(3.5, 4.3)
      expect([game.isOpen('g5'), game.isBlocked()]).toStrictEqual([false, true])
    })

    await it('shuts at once on a hero who stands beside it', async () => {
      const game = await shutOn(({ stand }) => stand(3.5, 4.3))
      expect(game.isOpen('g5')).toBe(false)
    })

    await it('stays open when the switch is on again before they leave', async () => {
      const game = await shutOn(({ stand }) => stand(3.5, 3.5))
      await game.use('s1')
      game.stand(3.5, 4.5)
      expect(game.isOpen('g5')).toBe(true)
    })

    await it('waits for somebody else who walks', async () => {
      const game = await shutOn(({ lead }) => lead('w2', 3, 3))
      expect(game.isOpen('g5')).toBe(true)
      game.lead('w2', 3, 4)
      expect([game.isOpen('g5'), game.isBlocked()]).toStrictEqual([false, true])
    })

    await it('is open for a hero who was saved in it', async () => {
      const game = await shutOn(({ stand }) => stand(3.5, 3.5))
      await game.saveAndLoad()
      expect([game.isOpen('g5'), game.isBlocked()]).toStrictEqual([true, false])
      game.stand(3.5, 4.5)
      expect([game.isOpen('g5'), game.isBlocked()]).toStrictEqual([false, true])
    })

    await it('is open for a hero who begins in it, also after a restart', async () => {
      const game = await play()
      applyEntityUpsert(game.data, {
        id: 'start',
        name: 'start',
        components: [{ type: 'spawn-point', spawnId: 'player' }],
      } as unknown as EntityDefinition)
      game.maps.room.objectPlacements?.push({ ...place('start', 3), tileY: 3 })
      for (let time = 0; time < 2; time++) {
        await game.engine.newGame('room')
        game.frame(3)
        expect([game.isOpen('g5'), game.isBlocked()]).toStrictEqual([true, false])
        game.stand(3.5, 4.5)
        expect(game.isOpen('g5')).toBe(false)
      }
    })
  })

  await describe('a door with a teleport component', async () => {
    if (!DOM_AVAILABLE) return

    await it('leads to its map at once, and is open on the way back', async () => {
      const game = await play()
      await game.use('d1')
      expect(game.mapId()).toBe('cave')
      await game.engine.loadMap('room', { keepRuntimeMode: true })
      game.frame(3)
      expect(game.isOpen('d1')).toBe(true)
      await game.use('d1')
      expect(game.mapId()).toBe('cave')
    })

    await it('waits until the text of its own list is read', async () => {
      const game = await play([openDoor, { id: 'say', type: 'show-text', text: 'It creaks.' }])
      await game.use('d1')
      expect([game.texts[0], game.talks('d1'), game.mapId()]).toStrictEqual(['It creaks.', true, 'room'])
      await game.read()
      expect(game.mapId()).toBe('cave')
    })

    await it('goes nowhere when the run ends while its text is open', async () => {
      const game = await play([{ id: 'say', type: 'show-text', text: 'It creaks.' }])
      await game.use('d1')
      game.engine.setRuntimeMode(false)
      game.engine.setRuntimeMode(true)
      await game.read()
      expect(game.mapId()).toBe('room')
    })

    await it('just opens while it names no map', async () => {
      const game = await play([openDoor], { type: 'teleport', targetMapId: '', targetTileX: 0, targetTileY: 0 })
      await game.use('d1')
      expect([game.isOpen('d1'), game.mapId(), game.errors.length]).toStrictEqual([true, 'room', 0])
    })

    await it('takes the key of a hidden way once and is open from then on', async () => {
      const game = await play()
      const again = async () => {
        await game.engine.loadMap('room', { keepRuntimeMode: true })
        game.frame(3)
        await game.use('w1')
        return [game.mapId(), game.keys()]
      }
      await game.use('w1')
      expect(game.texts).toStrictEqual(['It is locked. You need “Key”.'])
      await game.read()
      expect(game.mapId()).toBe('room')
      game.engine.setBagItem('local', 'key', 2)
      expect(await again()).toStrictEqual(['cave', 1])
      expect(await again()).toStrictEqual(['cave', 1])
      game.engine.setBagItem('local', 'key', 0)
      expect(await again()).toStrictEqual(['cave', 0])
    })

    await it('still leads on when its way out is a step of the list', async () => {
      const game = await play()
      await game.use('d2')
      expect(game.mapId()).toBe('cave')
    })
  })
}
