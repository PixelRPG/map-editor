import { describe, expect, it } from '@gjsify/unit'

import type { Command, EditZonePayload } from '../commands/index.ts'
import { isStableId } from '../types/data/stable-id.ts'
import { ZoneOperations } from './zone-operations.ts'

function open(map: unknown = { zones: [] }) {
  const sent: Command<EditZonePayload>[] = []
  const operations = new ZoneOperations(
    () => (map ? ({ mapResource: { mapData: map } } as never) : null),
    (command) => sent.push(command as Command<EditZonePayload>),
  )
  return { operations, sent }
}

export default async () => {
  await describe('making a zone', async () => {
    await it('sends one command that creates it under the typed name', async () => {
      const { operations, sent } = open()
      const id = operations.add('  Forest ')
      expect(isStableId(id)).toBe(true)
      expect(sent.map((command) => command.kind)).toStrictEqual(['zone.edit'])
      expect(sent[0].payload).toStrictEqual({ zoneId: id, before: null, after: { name: 'Forest' } })
    })

    await it('gives two zones of one name ids of their own', async () => {
      const { operations } = open()
      const first = operations.add('Forest')
      const second = operations.add('Forest')
      expect(first === second).toBe(false)
    })

    await it('does nothing for an empty name or without a map', async () => {
      const named = open()
      expect(named.operations.add('   ')).toBeNull()
      expect(named.sent.length).toBe(0)
      expect(open(null).operations.add('Forest')).toBeNull()
    })
  })
}
