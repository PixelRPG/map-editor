import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData } from '@pixelrpg/engine'

import { buildFlagRows } from './game-flags.model.ts'

const write = (flag: string) => ({ id: 'w', type: 'set-flag', flag, value: true })

const project = {
  flags: [
    { id: 'key', name: 'Has key', kind: 'yes-no' },
    { id: 'idle', name: 'Idle', kind: 'yes-no' },
    { id: 'spare', name: 'Spare', kind: 'yes-no' },
  ],
  items: [{ id: 'lamp', name: { en: 'Lamp', de: 'Lampe' }, kind: 'thing', use: { actions: [write('idle')] } }],
  // Shares its id with the library's door on purpose.
  routines: [{ id: 'door', name: 'Open up', actions: [write('idle')] }],
  entityLibrary: [
    {
      id: 'door',
      name: 'Door',
      components: [
        {
          type: 'actions',
          actions: [{ id: 'a', type: 'set-flag', flag: 'key', value: true }],
        },
      ],
      states: [{ id: 's', when: { flag: 'ghost' }, components: [] }],
    },
    {
      id: 'hero',
      name: 'Hero',
      components: [],
      states: [{ id: 's', when: { flag: 'key' }, components: [] }],
    },
  ],
} as unknown as GameProjectData

const maps = [
  {
    id: 'm',
    name: 'Forest',
    objectPlacements: [
      {
        id: 'p1',
        defId: 'door',
        overrides: {
          name: 'Front door',
          components: [
            {
              type: 'actions',
              actions: [{ id: 'b', type: 'set-flag', flag: 'key', value: true }],
            },
          ],
        },
      },
    ],
  },
] as unknown as MapData[]

export default async () => {
  await describe('buildFlagRows', async () => {
    await it('keeps named flags first and appends unnamed used ids', async () => {
      const rows = buildFlagRows({ project, maps, characterIds: ['hero'] })
      expect(rows.map((r) => r.id)).toStrictEqual(['key', 'idle', 'spare', 'ghost'])
      // Only a flag of the list has a name of its own to change.
      expect(rows.map((r) => r.isListed)).toStrictEqual([true, true, true, false])
    })

    await it('puts what each thing remembers on its own last', async () => {
      const open = { id: 'open', name: 'Door is open', kind: 'yes-no', initial: false, scope: 'thing' } as const
      const flags = [open, ...(project.flags ?? [])]
      const rows = buildFlagRows({ project: { ...project, flags }, maps, characterIds: ['hero'] })
      expect(rows.map((r) => r.id)).toStrictEqual(['key', 'idle', 'spare', 'ghost', 'open'])
      expect(rows.map((r) => r.isOwn)).toStrictEqual([false, false, false, false, true])
    })

    await it('leaves an unused flag with no usages', async () => {
      const rows = buildFlagRows({ project, maps, characterIds: ['hero'] })
      expect(rows[2].usages.length).toBe(0)
    })

    await it('names an item in use and a routine as what they are, never as a thing of the same id', async () => {
      const idle = buildFlagRows({ project, maps, characterIds: ['hero'] })[1].usages
      expect(idle.map((u) => [u.ownerKind, u.ownerName, u.mapName, u.link])).toStrictEqual([
        ['item', 'Lamp', null, { action: 'win.edit-item', target: 'lamp' }],
        ['routine', 'Open up', null, { action: 'win.edit-routine', target: 'door' }],
      ])
    })

    await it('names placements by override and links by kind', async () => {
      const key = buildFlagRows({ project, maps, characterIds: ['hero'] })[0].usages
      const placed = key.find((u) => u.access === 'write' && u.mapName === 'Forest')!
      expect(placed.ownerName).toBe('Front door')
      expect(placed.link).toStrictEqual({
        action: 'win.focus-placement',
        target: ['m', 'p1'],
      })
      const lib = key.find((u) => u.ownerName === 'Hero')!
      expect(lib.access).toBe('read')
      expect(lib.link).toStrictEqual({
        action: 'win.open-character',
        target: 'hero',
      })
      const obj = buildFlagRows({
        project,
        maps: [],
        characterIds: ['hero'],
      })[0].usages.find((u) => u.ownerName === 'Door')!
      expect(obj.link).toStrictEqual({
        action: 'win.open-object',
        target: 'door',
      })
    })
  })
}
