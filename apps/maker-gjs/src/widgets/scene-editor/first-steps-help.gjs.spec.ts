/** Where "Show me" points. The widgets are stand-ins; the module itself needs GTK's enums. */

import { describe, expect, it } from '@gjsify/unit'
import { noteInput } from '@pixelrpg/gjs'

import type { FirstStepId } from '../../services/first-steps.model.ts'
import type { HelpStage } from './first-steps-help.ts'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate it. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

const widget = (name: string, mapped = true) => ({ name, get_mapped: () => mapped })

interface Scene {
  layout?: 'phone' | 'wide'
  panel?: 'none' | 'brush' | 'selected'
  stage?: Partial<HelpStage>
}

function stageOf({ layout = 'phone', panel = 'none', stage = {} }: Scene): HelpStage {
  return {
    editor: {
      layout,
      canvasHolder: widget('map'),
      brushBadge: widget('brush'),
      floatingPlay: widget('play'),
      backButton: widget('back'),
      editButton: widget('edit'),
      inspectorToggle: widget('panel-button'),
      toolGroup: { ...widget('tools'), toggleFor: (tool: string) => widget(`tool:${tool}`) },
    },
    inspector: { ...widget('panel', panel !== 'none'), visiblePage: panel, selectedTab: widget('selected-tab') },
    tool: 'select',
    selectedId: null,
    signId: 'sign',
    emptyChestId: null,
    holdsChest: false,
    hasChest: true,
    ...stage,
  } as unknown as HelpStage
}

export default async () => {
  await describe('"Show me" of the first steps', async () => {
    const module = isGjs ? await import('./first-steps-help.ts') : null
    if (!module) {
      await it.skip('needs GJS: points at the next thing to press')
      return
    }
    // The stand-ins have no display to ask for a touchscreen.
    noteInput(false)
    const pointsAt = (step: FirstStepId, scene: Scene = {}) =>
      (module.firstStepsHelp(step, stageOf(scene))?.mark.target() as unknown as { name: string } | undefined)?.name

    await it('points at Play for the two tasks of a run', async () => {
      expect(pointsAt('read-sign')).toBe('play')
      expect(pointsAt('open-chest')).toBe('play')
    })

    await it('leads to the words of the sign, one press at a time', async () => {
      const selected = { selectedId: 'sign' }
      expect(pointsAt('own-text', { stage: { tool: 'pencil' } })).toBe('tool:select')
      expect(pointsAt('own-text')).toBe('map')
      expect(module.firstStepsHelp('own-text', stageOf({}))?.lookAt).toBe('sign')
      expect(pointsAt('own-text', { stage: selected })).toBe('edit')
      expect(pointsAt('own-text', { layout: 'wide', stage: selected })).toBe('panel-button')
      expect(pointsAt('own-text', { layout: 'wide', panel: 'brush', stage: selected })).toBe('selected-tab')
      expect(pointsAt('own-text', { layout: 'wide', panel: 'selected', stage: selected })).toBe('panel')
    })

    await it('leads to the paint tool, then to the map', async () => {
      expect(pointsAt('paint')).toBe('tool:pencil')
      expect(pointsAt('paint', { stage: { tool: 'pencil' } })).toBe('map')
    })

    await it('says click to a mouse and tap to a finger', async () => {
      const words = () => module.firstStepsHelp('paint', stageOf({ stage: { tool: 'pencil' } }))?.mark.text
      expect(words()).toBe('Click the map to paint')
      noteInput(true)
      expect(words()).toBe('Tap the map to paint')
      noteInput(false)
    })

    await it('leads to a chest on the map with something in it', async () => {
      expect(pointsAt('chest', { stage: { hasChest: false } })).toBe('back')
      expect(pointsAt('chest')).toBe('brush')
      expect(pointsAt('chest', { stage: { holdsChest: true } })).toBe('map')
      expect(pointsAt('chest', { stage: { emptyChestId: 'chest', selectedId: 'chest' } })).toBe('edit')
    })
  })
}
