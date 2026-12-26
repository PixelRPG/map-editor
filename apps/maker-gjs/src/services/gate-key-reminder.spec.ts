import { describe, expect, it } from '@gjsify/unit'
import { GateKeyReminder } from './gate-key-reminder.ts'
import type { UndoOffer } from './undo-toasts.ts'

function setUp() {
  const placed = new Set<string>()
  const shown = new Set<string>()
  const undone: string[] = []
  const asked: string[] = []
  const show = (title: string) => {
    shown.add(title)
    return { dismiss: () => void shown.delete(title) }
  }
  const reminder = new GateKeyReminder({
    isPlaced: (id) => placed.has(id),
    askToHide: (name, id) => {
      asked.push(name)
      return show(`hide ${name} (${id})`)
    },
  })
  let undo = () => {}
  const make = (gateId: string, name: string, keyThingId: string | null) => {
    const offer: UndoOffer = { undo: () => void undone.push(gateId), left: () => gateId }
    reminder.gateMade(gateId, name, keyThingId, offer, (wrapped) => {
      expect(wrapped.left()).toBe(gateId)
      undo = () => wrapped.undo()
      return show(`made ${gateId}`)
    })
  }
  const place = (id: string) => {
    placed.add(id)
    reminder.thingsChanged()
  }
  return { reminder, make, place, asked, undone, pressUndo: () => undo(), said: () => [...shown] }
}

export default async () => {
  await describe('the key of a new gate', async () => {
    await it('is asked for once, when the gate stands', async () => {
      const { reminder, make, place, asked, said } = setUp()
      make('gate', 'Key', 'key')
      reminder.thingsChanged()
      expect(said()).toStrictEqual(['made gate'])
      place('gate')
      expect(said()).toStrictEqual(['hide Key (key)'])
      reminder.thingsChanged()
      expect(asked).toStrictEqual(['Key'])
    })

    await it('is not asked for any more once it lies somewhere', async () => {
      const { reminder, make, place, said } = setUp()
      make('gate', 'Key', 'key')
      place('gate')
      place('key')
      expect(said()).toStrictEqual([])
      // Nor for another project.
      make('gate', 'Coin', 'coin')
      reminder.forget()
      reminder.thingsChanged()
      expect(said()).toStrictEqual([])
    })

    await it('is not asked for when nothing gives it, or the gate was taken back', async () => {
      const { make, place, pressUndo, undone, said } = setUp()
      make('gate', 'Key', null)
      place('gate')
      expect(said()).toStrictEqual(['made gate'])
      make('fence', 'Ticket', 'ticket')
      expect(said()).toStrictEqual(['made gate', 'made fence'])
      pressUndo()
      place('fence')
      expect(undone).toStrictEqual(['fence'])
      expect(said()).toStrictEqual(['made gate', 'made fence'])
    })

    await it('is asked for at once when a door that stands wants it', async () => {
      const { reminder, make, place, said } = setUp()
      place('door')
      make('gate', 'Key', 'key')
      reminder.doorLocked('door', 'Ticket', 'ticket')
      expect(said()).toStrictEqual(['hide Ticket (ticket)'])
      reminder.doorLocked('door', 'Coin', null)
      expect(said()).toStrictEqual([])
    })
  })
}
