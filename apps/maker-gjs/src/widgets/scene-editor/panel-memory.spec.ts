import { describe, expect, it } from '@gjsify/unit'
import { PanelMemory } from './panel-memory.ts'

const WIDE = false
const PHONE = true

export default async () => {
  await describe('the side panel after a run', async () => {
    await it('is as it was before', async () => {
      const panel = new PanelMemory<string>()
      for (const isOpen of [true, false]) {
        panel.runBegins(WIDE, isOpen)
        expect(panel.runEnds(WIDE)).toBe(isOpen)
      }
    })

    await it('comes back on the wide window when the run ended on a phone', async () => {
      const panel = new PanelMemory<string>()
      panel.runBegins(WIDE, true)
      panel.becamePhone(false, null)
      expect(panel.runEnds(PHONE)).toBe(null)
      expect(panel.becameWide().isOpen).toBe(true)
    })

    await it('comes back when only the run began on a phone', async () => {
      const panel = new PanelMemory<string>()
      panel.becamePhone(true, null)
      panel.runBegins(PHONE, false)
      // The game is on: no panel beside it, however wide the window gets.
      expect(panel.becameWide().isOpen).toBe(false)
      expect(panel.runEnds(WIDE)).toBe(true)
    })
  })

  await describe('the side panel after a phone width', async () => {
    await it('is as it was, and has the keyboard again once', async () => {
      const panel = new PanelMemory<string>()
      panel.becamePhone(true, 'name field')
      expect(panel.becameWide()).toStrictEqual({ isOpen: true, focus: 'name field' })
      expect(panel.becameWide().focus).toBe(null)
      panel.becamePhone(false, null)
      expect(panel.becameWide()).toStrictEqual({ isOpen: false, focus: null })
    })
  })

  await describe('the page a chosen thing takes the place of', async () => {
    await it('comes back, whichever thing was chosen after the first', async () => {
      const panel = new PanelMemory<string>()
      expect(panel.thingShown('layers')).toBe(true)
      expect(panel.thingShown('selected')).toBe(false)
      expect(panel.thingLeft('selected')).toBe('layers')
      expect(panel.thingLeft('selected')).toBe(null)
    })

    await it('stays away when the person picked another page meanwhile', async () => {
      const panel = new PanelMemory<string>()
      panel.thingShown('layers')
      expect(panel.thingLeft('brush')).toBe(null)
      expect(panel.thingLeft('selected')).toBe(null)
    })
  })
}
