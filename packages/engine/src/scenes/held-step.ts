import type { Engine, Scene, System } from 'excalibur'

/**
 * One frame of a world that whoever builds holds (`WorldHeldComponent`), in place of `Scene.update`.
 * `tools` are the systems of the editor, which go on: whoever builds looks around, paints and selects.
 * Everything else of the map stands where it stood, as in `stepPausedScene`.
 */
export function stepHeldScene(scene: Scene, engine: Engine, tools: readonly System[], elapsedMs: number): void {
  const { entityManager } = scene.world
  entityManager.processComponentRemovals()
  entityManager.processEntityRemovals()
  for (const tool of tools) tool.onUpdate(elapsedMs)
  entityManager.findEntitiesForRemoval()
  entityManager.processComponentRemovals()
  entityManager.processEntityRemovals()
  scene.camera.update(engine, elapsedMs)
  scene.input.update()
}
