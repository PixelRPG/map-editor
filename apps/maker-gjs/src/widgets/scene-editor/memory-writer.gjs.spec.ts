/** What the Game memory page is told and where its edits go. The page is a stand-in; the module itself needs GTK. */

import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition, GameProjectResource, MapData } from '@pixelrpg/engine'
import type { MemoryPlayer, MemorySections } from '@pixelrpg/gjs'
import { type LiveState, LiveStateService } from '../../services/live-state.service.ts'
import { type MemoryPage, MemoryWriter } from './memory-writer.ts'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate it. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

const library = [{ id: 'anna', name: 'Anna' }] as unknown as EntityDefinition[]
const cave = {
  id: 'cave',
  objectPlacements: [{ id: 'p1', inline: { id: 'bert', name: 'Bert' } }],
} as unknown as MapData
const resource = {
  data: {
    flags: [{ id: 'open', name: 'Open', kind: 'boolean', initial: false }],
    items: [{ id: 'key', name: { en: 'Key', de: 'Schlüssel' } }],
    languages: { default: 'en' },
  },
  maps: new Map([['cave', { mapData: cave }]]),
} as unknown as GameProjectResource

function setUp() {
  const told: string[] = []
  const shown: { sections?: MemorySections; players?: readonly MemoryPlayer[]; probe?: unknown[] } = {}
  const page: MemoryPage = {
    onWrite: null,
    onBag: null,
    onGold: null,
    onEquip: null,
    onSave: null,
    onLoad: null,
    onProbe: null,
    setProbe: (...args) => {
      shown.probe = args
    },
    setSections: (sections) => {
      told.push('page')
      shown.sections = sections
    },
    setSaves: () => {},
    setPlayers: (players) => {
      shown.players = players
    },
  }
  const memory = new MemoryWriter(page, {
    resource: () => resource,
    // Another map is open than the one Bert is on.
    map: () => ({ id: 'village', objectPlacements: [] }) as unknown as MapData,
    library: () => library,
    statesChanged: (states) => told.push(states ? 'states' : 'no states'),
  })
  const live = {
    flags: { open: true },
    thingFlags: {},
    placementStates: {},
    players: { hero: { equipped: {}, talkedTo: ['anna', 'bert'] } },
    localPlayerId: 'hero',
  } as unknown as LiveState
  return { told, shown, page, memory, service: new LiveStateService(() => live) }
}

export default async () => {
  await describe('the Game memory page in a run', async () => {
    if (!isGjs) {
      await it.skip('needs GJS: shows what the run remembers')
      return
    }
    await it('shows what the run remembers, after the things have their states', async () => {
      const { told, shown, memory, service } = setUp()
      memory.setLiveState(service)
      expect(told).toStrictEqual([])
      service.start()
      expect(told).toStrictEqual(['states', 'page'])
      expect(shown.sections?.game.map(({ name, value }) => [name, value])).toStrictEqual([['Open', true]])
      service.stop()
      // The view empties the page itself; only the states are gone here.
      expect(told).toStrictEqual(['states', 'page', 'no states'])
    })

    await it('names people of every map, and items in the language of the run', async () => {
      const { shown, memory, service } = setUp()
      memory.setLiveState(service)
      service.start()
      expect(shown.players?.[0].people.map(({ name }) => name)).toStrictEqual(['Anna', 'Bert'])
      expect(shown.players?.[0].bag[0].name).toBe('Key')
      memory.playLocale = () => 'de'
      service.refresh()
      expect(shown.players?.[0].bag[0].name).toBe('Schlüssel')
    })

    await it('listens to one live state only', async () => {
      const { told, memory, service } = setUp()
      memory.setLiveState(service)
      const next = setUp().service
      memory.setLiveState(next)
      service.start()
      expect(told).toStrictEqual([])
      next.start()
      expect(told).toStrictEqual(['states', 'page'])
    })

    await it('hands an edit to its writer, also to one that came later', async () => {
      const { shown, page, memory, service } = setUp()
      const written: unknown[][] = []
      memory.setLiveState(service)
      page.onWrite?.('open', true, null)
      memory.flagWriter = (...args) => written.push(['flag', ...args])
      memory.bagWriter = (...args) => written.push(['bag', ...args])
      memory.goldWriter = (...args) => written.push(['gold', ...args])
      memory.equipWriter = (...args) => written.push(['equip', ...args])
      memory.saveWriter = (...args) => written.push(['save', ...args])
      memory.saveLoader = (...args) => written.push(['load', ...args])
      page.onWrite?.('open', false, 'p1')
      page.onBag?.('hero', 'key', 2)
      page.onGold?.('hero', 5)
      page.onEquip?.('hero', 'hand', null)
      page.onSave?.('1')
      page.onLoad?.('auto')
      expect(written).toStrictEqual([
        ['flag', 'open', false, 'p1'],
        ['bag', 'hero', 'key', 2],
        ['gold', 'hero', 5],
        ['equip', 'hero', 'hand', null],
        ['save', '1'],
        ['load', 'auto'],
      ])
      page.onProbe?.(true)
      expect(shown.probe).toStrictEqual([true, null])
      memory.probeSwitch = () => 'frames.csv'
      page.onProbe?.(true)
      expect(shown.probe).toStrictEqual([true, 'frames.csv'])
    })
  })
}
