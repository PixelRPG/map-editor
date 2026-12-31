import type { Engine, Scene, System } from 'excalibur'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { AskSystem } from '../systems/ask.system.ts'
import { CameraControlSystem } from '../systems/camera-control.system.ts'
import { DialogueSystem } from '../systems/dialogue.system.ts'
import { EndingSystem } from '../systems/ending.system.ts'
import { HeadSignSystem } from '../systems/head-sign.system.ts'
import { HeroMarkSystem } from '../systems/hero-mark.system.ts'
import { HudSystem } from '../systems/hud.system.ts'
import { InputSystem } from '../systems/input.system.ts'
import { MenuSystem } from '../systems/menu.system.ts'
import { OtherDevicesSystem } from '../systems/other-devices.system.ts'
import { PictureBorderSystem } from '../systems/picture-border.system.ts'
import { PlayAlongSystem } from '../systems/play-along.system.ts'
import { RunPauseSystem } from '../systems/run-pause.system.ts'
import { SkipControlSystem } from '../systems/skip-control.system.ts'
import { TitleSystem } from '../systems/title.system.ts'
import { TouchControlSystem } from '../systems/touch-control.system.ts'

type AnySystem = abstract new (...args: never[]) => System

const STEPS = new Map<unknown, (system: never) => void>()

function during<T extends AnySystem>(type: T, step: (system: InstanceType<T>) => void): void {
  STEPS.set(type, step)
}

/*
 * Everything that happens in a frame of a paused run. A system that is not
 * here stands still, so a new one needs no thought about pausing. One belongs
 * here only if it reads the input that ends the pause, or keeps a picture on
 * screen in its place when the surface or the skin changes. No time is handed
 * out: a step gets 0 ms.
 */
during(InputSystem, (system) => system.onUpdate(0))
during(RunPauseSystem, (system) => system.onUpdate())
during(PlayAlongSystem, (system) => system.onUpdate())
during(OtherDevicesSystem, (system) => system.onUpdate())
during(MenuSystem, (system) => system.onUpdate())
during(TouchControlSystem, (system) => system.onUpdate(0))
during(HudSystem, (system) => system.onUpdate(0))
during(HeadSignSystem, (system) => system.onUpdate(0))
during(HeroMarkSystem, (system) => system.onUpdate(0))
during(CameraControlSystem, (system) => system.onUpdate(0))
during(PictureBorderSystem, (system) => system.onUpdate(0))
during(TitleSystem, (system) => system.onUpdate())
during(EndingSystem, (system) => system.onUpdate())
during(DialogueSystem, (system) => system.refit())
during(AskSystem, (system) => system.refit())
during(SkipControlSystem, (system) => system.refit())

/** Whether `system` has anything to do in a paused run. */
export function stepsWhilePaused(system: System): boolean {
  return STEPS.has(system.constructor)
}

/**
 * One frame of a paused run, in place of `Scene.update`. Timers, entities,
 * actions, motion and collision stand still with the systems. The camera
 * strategies run without time, so another window size finds the view in place.
 */
export function stepPausedScene(scene: Scene, engine: Engine): void {
  for (const system of scene.world.systemManager.systems) STEPS.get(system.constructor)?.(system as never)
  const { entityManager } = scene.world
  entityManager.findEntitiesForRemoval()
  entityManager.processComponentRemovals()
  entityManager.processEntityRemovals()
  // Ended by one of the steps: the view stays where the run left it, as after a stop between two frames.
  if (isRuntimeModeActive(scene)) scene.camera.update(engine, 0)
  scene.input.update()
}
