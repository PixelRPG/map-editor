/** When the tips of the map page wait, go and come back. The widgets are stand-ins; the module itself needs GTK's enums. */

import { describe, expect, it } from '@gjsify/unit'
import { type CoachStep, type CoachStore, noteInput } from '@pixelrpg/gjs'

import type { OpenStep } from '../../services/first-steps.ts'
import type { MapTipsHost } from './map-tips.ts'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate it. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

const STORE: CoachStore = { isSeen: () => false, markSeen: () => {}, markUnseen: () => {} }
const ABOUT = { signId: 'sign', emptyChestId: null }
const step = (id: OpenStep['id'], number: number) => ({ id, number }) as OpenStep

const widget = (name: string) => ({ name, get_mapped: () => true })

export default async () => {
  await describe('The tips of the map page', async () => {
    const module = isGjs ? await import('./map-tips.ts') : null
    if (!module) {
      await it.skip('needs GJS: wait while something lies over the map')
      return
    }
    // The stand-ins have no display to ask for a touchscreen.
    noteInput(false)

    /** The map page, and marks that only write down what they are told. */
    const page = () => {
      const told: string[] = []
      const now = { sheetOpen: false, isPlaying: false, armed: null as string | null, tool: 'select' }
      const card = { task: null as { number: number } | null, focusButton: () => told.push('focus') }
      const editor = {
        get sheetOpen() {
          return now.sheetOpen
        },
        layout: 'phone',
        canvasHolder: widget('map'),
        brushBadge: widget('brush'),
        floatingPlay: widget('play'),
        toolGroup: { ...widget('tools'), toggleFor: (tool: string) => widget(`tool:${tool}`) },
        firstSteps: card,
        setFirstStepsTask: (task: { number: number } | null) => {
          card.task = task
        },
        collapseSheet: () => told.push('collapse'),
      }
      const marks = {
        visibleId: null as string | null,
        start: () => told.push('start'),
        stop: () => {
          told.push('stop')
          marks.visibleId = null
        },
        dismiss: () => told.push('dismiss'),
        hold: (held: boolean) => told.push(held ? 'wait' : 'go on'),
        point: (mark: CoachStep) => {
          told.push(`point at ${(mark.target() as unknown as { name: string }).name}`)
          marks.visibleId = mark.id
        },
      }
      const host = {
        editor: () => editor,
        inspector: () => widget('panel'),
        isPlaying: () => now.isPlaying,
        tool: () => now.tool,
        selectedId: () => null,
        armedObjectId: () => now.armed,
        library: () => [{ id: 'my-chest', name: 'Chest', components: [], editorData: { template: 'chest' } }],
        goTo: (id: string) => told.push(`go to ${id}`),
      }
      let made = 0
      const tips = new module.MapTips(host as unknown as MapTipsHost, () => {
        made++
        return marks
      })
      const take = () => told.splice(0)
      return { tips, now, marks, take, made: () => made }
    }

    await it('has nothing to hold back before the first tip', async () => {
      const { tips, take, made } = page()
      tips.sheetMoved()
      tips.setUnderDialog(true)
      tips.runChanged()
      expect(tips.visibleId).toBeNull()
      expect(take()).toStrictEqual([])
      expect(made()).toBe(0)
    })

    await it('begins held back when a dialog lay over the map before', async () => {
      const { tips, take } = page()
      tips.setUnderDialog(true)
      tips.start(STORE)
      expect(take()).toStrictEqual(['wait', 'start'])
    })

    await it('waits until the sheet, the dialog and the run are all gone', async () => {
      const { tips, now, take } = page()
      tips.start(STORE)
      take()
      now.sheetOpen = true
      tips.sheetMoved()
      tips.setUnderDialog(true)
      now.isPlaying = true
      tips.runChanged()
      now.sheetOpen = false
      tips.sheetMoved()
      tips.setUnderDialog(false)
      expect(take()).toStrictEqual(['wait', 'wait', 'wait', 'wait', 'wait'])
      now.isPlaying = false
      tips.runChanged()
      expect(take()).toStrictEqual(['go on'])
    })

    await it('puts "Show me" away when it is pressed again', async () => {
      const { tips, take } = page()
      tips.helpWithStep(step('own-text', 2), ABOUT, STORE)
      expect(take()).toStrictEqual(['go to sign', 'go on', 'point at map'])
      tips.helpWithStep(step('own-text', 2), ABOUT, STORE)
      expect(take()).toStrictEqual(['stop'])
    })

    await it('shares one set of marks between the tips and "Show me"', async () => {
      const { tips, made } = page()
      tips.start(STORE)
      tips.helpWithStep(step('paint', 3), ABOUT, STORE)
      expect(made()).toBe(1)
    })

    await it('takes "Show me" away for a dialog and a run, and leaves a tip of the tour up', async () => {
      const { tips, marks, take } = page()
      const events = [() => tips.setUnderDialog(true), () => tips.runChanged()]
      for (const event of events) {
        tips.helpWithStep(step('paint', 3), ABOUT, STORE)
        take()
        event()
        expect(take()[0]).toBe('stop')
        marks.visibleId = 'paint'
        event()
        expect(take()).not.toContain('stop')
      }
    })

    await it('takes "Show me" away with its task, and keeps it while that stays', async () => {
      const { tips, take } = page()
      tips.setFirstStep(step('paint', 3))
      tips.helpWithStep(step('paint', 3), ABOUT, STORE)
      take()
      tips.setFirstStep(step('paint', 3))
      expect(take()).toStrictEqual([])
      tips.setFirstStep(step('chest', 4))
      expect(take()).toStrictEqual(['stop'])
    })

    await it('knows a chest in the hand only from the tool that puts it on the map', async () => {
      const { tips, now, take } = page()
      now.armed = 'my-chest'
      tips.helpWithStep(step('chest', 4), ABOUT, STORE)
      expect(take()).toContain('point at brush')
      const other = page()
      Object.assign(other.now, { armed: 'my-chest', tool: 'object' })
      other.tips.helpWithStep(step('chest', 4), ABOUT, STORE)
      expect(other.take()).toContain('point at map')
    })

    await it('brings the keyboard to the card with the sheet out of the way', async () => {
      const { tips, take } = page()
      tips.focusFirstSteps()
      expect(take()).toStrictEqual(['collapse', 'focus'])
    })
  })
}
