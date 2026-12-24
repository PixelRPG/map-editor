/** The frame around the selected thing belongs to the editor: a run shows the game without it. */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, Scene } from 'excalibur'

import { PlacementIdComponent, SelectedPlacementsComponent } from '../components/index.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { SessionState } from '../utils/session-state.ts'
import { SelectionHighlightSystem } from './selection-highlight.system.ts'

export default async () => {
  await describe('selection highlight', async () => {
    // Graphics need a DOM canvas, which only GJS / the browser provide.
    if (typeof document === 'undefined') return

    await it('hides the frame in a run and shows it again after Stop', async () => {
      const scene = new Scene()
      const system = new SelectionHighlightSystem()
      scene.world.add(system)
      system.onInitialize(scene.world, scene)
      const chest = new Actor({ x: 8, y: 8, width: 16, height: 16 })
      chest.addComponent(new PlacementIdComponent('chest'))
      scene.add(chest)
      SessionState.set(scene, new SelectedPlacementsComponent(['chest']))

      const shown = (running: boolean) => {
        applyRuntimeMode(scene, running)
        system.onUpdate(16)
        return scene.actors.find((a) => a.name === 'selection-highlight:chest')?.graphics.isVisible
      }
      expect(shown(false)).toBe(true)
      expect(shown(true)).toBe(false)
      expect(shown(false)).toBe(true)
    })
  })
}
