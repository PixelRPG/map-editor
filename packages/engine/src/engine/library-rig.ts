/** A friend stands before a thing at 8/5 in a run, and whoever leads it builds in the library. */

import type { Engine } from '../engine.ts'
import { ControlLockComponent, PlacementIdComponent } from '../components/index.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import { arriveAt } from '../services/hero-arrival.ts'
import type { EntityDefinition, GameProjectData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { say } from './talk-rig.ts'
import type { ProjectLoader } from './project-loader.ts'
import { GUEST, hearDoors, playTwo, throughDoor, type TwoDevices } from './two-devices-rig.ts'

export const speaks = (text: string, once = false) => [
  { type: 'collision' },
  { type: 'trigger', on: 'action-button', once },
  { type: 'actions', actions: [say(text)] },
]
export const guard = (maxHp: number) => [
  { type: 'collision' },
  { type: 'stats', maxHp },
  { type: 'hurtbox' },
  { type: 'hostile', behaviour: 'stationary', aggroTiles: 1, contactDamage: 0, respawn: false },
]

/** The word of a changed sheet waits for its turn and never gets it, so only the marks of a scene tell of it. */
export const keepSheetsBack = ({ together }: Engine) => void Object.assign(together, { tellSheet() {} })

/** The friend stands before a thing at 8/5, and whoever leads builds. */
export async function friendBefore(components: readonly unknown[], more: TwoDevices = {}) {
  const rig = await playTwo({ ...more, things: [{ id: 'thing', at: [8, 5], components }, ...(more.things ?? [])] })
  const { engine, data } = rig.leader.game
  const scene = rig.leader.game.scene()
  hearDoors(rig)
  engine.buildInRun(true)
  const hero = rig.hero(rig.leader, GUEST)
  const before = { tileX: 7, tileY: 5, facing: 'right' } as const
  if (hero) arriveAt({ scene, mapResource: scene.mapResource, events: scene.mapEvents }, hero, before)
  await rig.pass(500)
  const heard: string[] = []
  rig.guest.game.engine.events.on(EngineEvent.SHOW_TEXT_REQUESTED, ({ text }) => void heard.push(String(text)))
  const press = async () => {
    rig.guest.wish = { actionHeld: true }
    await rig.pass(150)
    rig.guest.wish = {}
    await rig.pass(600)
  }
  const readOn = async () => {
    for (let i = 0; i < 6 && SessionState.get(scene, ControlLockComponent); i++) await press()
  }
  const bodies = () =>
    [rig.leader, rig.guest].map(({ game }) =>
      game.scene().world.entities.find((one) => one.isActive && one.get(PlacementIdComponent)?.id === 'thing'),
    )
  return {
    ...rig,
    engine,
    data,
    press,
    heard,
    bodies,
    readOn,
    /** What the friend hears next, read to its end. */
    async asks() {
      heard.length = 0
      await press()
      await readOn()
      return [...heard]
    },
    goTo: (mapId: string) => throughDoor(rig, mapId),
    /** The project as the run has it, at whoever leads and at the friend. */
    runProjects: () =>
      [rig.leader, rig.guest].map(
        ({ game }) => (game.engine as unknown as { loader: ProjectLoader }).loader.runProject,
      ),
    hearts: () => bodies().map((one) => one?.get(StatsRuntimeComponent)?.hp),
    /** The same as an edit in the library, by whoever leads. */
    async edit(change: (data: GameProjectData) => void) {
      change(data)
      engine.projectChanged()
      await rig.pass(400)
    },
  }
}
/** What an edit makes of the thing. */
export const thing = (components: readonly unknown[], name = 'thing') =>
  ({ id: 'thing', name, components }) as unknown as EntityDefinition
