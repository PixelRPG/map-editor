import { type Entity, GraphicsComponent, type Scene } from 'excalibur'
import { BesideBodyComponent } from '../components/beside-body.component.ts'
import { EditorViewModeComponent } from '../components/editor-view-mode.component.ts'
import { LeftBehindComponent } from '../components/left-behind.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { SessionState } from '../utils/session-state.ts'
import { isBuiltInRun, isWorldAlive } from './runtime-mode.ts'

/**
 * Whoever builds in a run sees the world as it is by now, or, with a switch of the view, the map as the
 * game begins. That changes only what is seen and what a click means: the world goes on underneath, and
 * the heroes of friends are seen in both.
 */
export function showsBeginning(scene: Scene): boolean {
  return isBuiltInRun(scene) && SessionState.get(scene, EditorViewModeComponent)?.showBeginning === true
}

/** Whether what one sees on `scene` are the things of a world that is alive, where they are by now. */
export function isWorldSeen(scene: Scene): boolean {
  return isWorldAlive(scene) && !showsBeginning(scene)
}

const SIGN = 'sign:'

/** The name of the actor that stands for a placed thing where it has no body to see (`SignsInRunSystem`). */
export const signName = (placementId: string): string => `${SIGN}${placementId}`

export const isSign = ({ name }: Entity): boolean => name.startsWith(SIGN)

/**
 * `draw` without the bodies of the placed things and what belongs to them. They are hidden for this one
 * picture only, so no system that blinks or fades one ever finds it changed.
 */
export function withoutBodies(scene: Scene, draw: () => void): void {
  const shown = scene.world.entities.flatMap((entity) => {
    const body = entity.get(BesideBodyComponent)?.body ?? entity
    if (!body.has(PlacementIdComponent) && !body.has(LeftBehindComponent)) return []
    return [entity, ...entity.children].flatMap((one) => {
      const graphics = one.get(GraphicsComponent)
      return graphics?.isVisible ? [graphics] : []
    })
  })
  for (const graphics of shown) graphics.isVisible = false
  try {
    draw()
  } finally {
    for (const graphics of shown) graphics.isVisible = true
  }
}
