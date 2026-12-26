import { describe, expect, it } from '@gjsify/unit'
import { type ActionData, isActionData } from '@pixelrpg/engine'

import { canBeLocked, isLockedByHand, type LockableThing, lockedLike, lockedWith, lockOf } from './door-lock.model.ts'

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

    const locked = (): ActionData[] => {
      const block = lockedLike([OPEN], GATE)
      return block ? [block] : []
    }

    await it('can be taken back, with what the door did before', async () => {
      const lock = lockOf(door(locked()))
      expect(lock?.itemId).toBe('ticket')
      expect(lock?.inside.map(({ type }) => type)).toStrictEqual(['set-flag'])
      expect(canBeLocked(door([...(lock?.inside ?? [])]))).toBe(true)
    })

    await it('knows a lock with other words, and no longer one that was rebuilt', async () => {
      const [block] = locked() as Extract<ActionData, { type: 'if' }>[]
      const [words, stop] = block.otherwise ?? []
      const other = { ...block, otherwise: [{ ...words, text: 'Bring me a ticket!' } as ActionData, stop] }
      expect(lockOf(door([other]))?.itemId).toBe('ticket')
      const rebuilt = [
        [...locked(), OPEN],
        [{ ...block, otherwise: [stop] }],
        // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
        [{ ...block, then: block.then.slice(1) }],
        GATE,
      ]
      for (const list of rebuilt) {
        expect([lockOf(door(list)), isLockedByHand(door(list))]).toStrictEqual([null, true])
      }
      expect([isLockedByHand(door()), isLockedByHand(door(locked()))]).toStrictEqual([false, false])
    })

    await it('takes another item and keeps the rest', async () => {
      const gate = JSON.parse(JSON.stringify(GATE).replaceAll('ticket', 'key')) as ActionData[]
      const next = lockedWith(door(locked()), gate) ?? []
      expect(lockOf(door([...next]))).toStrictEqual({ itemId: 'key', inside: lockOf(door(locked()))?.inside ?? [] })
      expect(lockedWith(door(), gate)).toBe(null)
    })
  })
}
