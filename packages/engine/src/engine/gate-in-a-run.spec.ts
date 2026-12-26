/**
 * A locked gate and a door that is a `teleport` component, in a project that
 * is really played: made of the same parts as the editor's templates.
 */

import { describe, expect, it } from '@gjsify/unit'
import {
  ActionRunComponent,
  CollisionComponent,
  EntityStatesComponent,
  PlacementIdComponent,
} from '../components/index.ts'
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
  applyGameSystemsSet(data, { 'combat-action': { enabled: false } })
  maps.room.objectPlacements = [
    place('g1', 1, 'gate'),
    place('g2', 2, 'gate'),
    place('d1', 3, 'door'),
    place('d2', 4, 'old-door'),
    place('w1', 5, 'way'),
    place('g3', 6, 'lever-gate'),
    place('s1', 7, 'lever'),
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
  engine.events.on(EngineEvent.SHOW_TEXT_REQUESTED, ({ text }) => void texts.push(String(text)))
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
