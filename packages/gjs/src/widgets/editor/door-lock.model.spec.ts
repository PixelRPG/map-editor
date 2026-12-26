import { describe, expect, it } from '@gjsify/unit'
import { type ActionData, isActionData } from '@pixelrpg/engine'

import { canBeLocked, type LockableThing, lockedLike } from './door-lock.model.ts'

const OPEN: ActionData = { id: 'a-open', type: 'set-flag', flag: 'door-open', value: true }
const GATE: ActionData[] = [
  {
    id: 'a-if',
    type: 'if',
    condition: { type: 'has-item', itemId: 'ticket' },
    // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
    then: [
      { id: 'a-take', type: 'take-item', itemId: 'ticket', qty: 1 },
      { id: 'a-open', type: 'set-flag', flag: 'gate-open', value: true },
    ],
    otherwise: [{ id: 'a-shut', type: 'show-text', text: 'It is locked.' }],
  },
]

const door = (actions: ActionData[] = [OPEN]): LockableThing => ({
  components: [
    { type: 'actions', actions },
    { type: 'teleport', targetMapId: '' },
  ],
  states: [{ id: 'open', when: { flag: 'door-open' }, components: [{ type: 'actions', actions: [] }] }],
})

export default async () => {
  await describe('Locking a door', async () => {
    await it('is offered for a door that opens for everybody and then stays open', async () => {
      expect(canBeLocked(door())).toBe(true)
      expect(canBeLocked({ components: door().components })).toBe(false)
      expect(canBeLocked({ ...door(), components: [{ type: 'actions', actions: [OPEN] }] })).toBe(false)
      expect(canBeLocked(door([]))).toBe(false)
    })

    await it('is not offered twice, nor for a door that asks by itself', async () => {
      const locked = lockedLike([OPEN], GATE)
      expect(canBeLocked(door(locked ? [locked] : []))).toBe(false)
      expect(canBeLocked(door([OPEN, ...GATE]))).toBe(false)
    })

    await it('does what the door did for whoever has the item, and stops everybody else', async () => {
      const sound: ActionData = { id: 'a-take', type: 'show-text', text: 'Creak!' }
      const block = lockedLike([sound, OPEN], GATE)
      expect(block?.condition).toStrictEqual({ type: 'has-item', itemId: 'ticket' })
      expect(block?.then.map(({ type }) => type)).toStrictEqual(['take-item', 'show-text', 'set-flag'])
      expect((block?.then[2] as { flag?: string }).flag).toBe('door-open')
      expect(block?.otherwise?.map(({ type }) => type)).toStrictEqual(['show-text', 'stop'])
      expect(isActionData(block)).toBe(true)
      const ids = [block, ...(block?.then ?? []), ...(block?.otherwise ?? [])].map((a) => a?.id)
      expect(new Set(ids).size).toBe(ids.length)
    })
  })
}
