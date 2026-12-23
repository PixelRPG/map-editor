import { describe, expect, it } from '@gjsify/unit'
import { type LookAction, setLookTarget, speedChoices, stayChoices } from './camera-look.model.ts'

const look: LookAction = { id: 'l', type: 'camera-look-at', target: 'placement', targetPlacementId: 'p', easeMs: 250 }

export default async () => {
  await describe('camera look card model', async () => {
    await it('selects the named timing a stored value means', async () => {
      const speed = speedChoices(700)
      expect(speed.choices.map((c) => c.value)).toStrictEqual([0, 250, 700])
      expect(speed.selected).toBe(2)
    })

    await it('lists a file’s own speed beside the named ones, absent included', async () => {
      for (const easeMs of [undefined, 400, 1234]) {
        const speed = speedChoices(easeMs)
        expect(speed.selected).toBe(3)
        expect(speed.choices[3]).toStrictEqual({ key: 'other', value: easeMs })
      }
    })

    await it('reads an absent stay as "a moment" and keeps it absent', async () => {
      const stay = stayChoices(undefined)
      expect(stay.choices.length).toBe(4)
      expect(stay.choices[stay.selected]).toStrictEqual({ key: 'moment', value: undefined })
      expect(stayChoices(600).choices[1]?.value).toBe(600)
      expect(stayChoices(900).selected).toBe(4)
    })

    await it('drops what only the old target used', async () => {
      expect(setLookTarget(look, 'tile')).toStrictEqual({
        id: 'l',
        type: 'camera-look-at',
        target: 'tile',
        easeMs: 250,
        tileX: 0,
        tileY: 0,
      })
      expect(setLookTarget(look, 'player')).toStrictEqual({
        id: 'l',
        type: 'camera-look-at',
        target: 'player',
        easeMs: 250,
      })
      expect(setLookTarget(look, 'placement')).toBe(look)
    })
  })
}
