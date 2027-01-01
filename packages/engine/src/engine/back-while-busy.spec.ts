/** A friend whose device is still building a map or reading one when their line breaks, and who is back before that is done. */

import { describe, expect, it } from '@gjsify/unit'
import { PlaceObjectCommand } from '../commands/object-placement.command.ts'
import { PlacementIdComponent } from '../components/index.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'
import { playTwo } from './two-devices-rig.ts'

type Rig = Awaited<ReturnType<typeof playTwo>>
type Device = Rig['leader']
/** Two rows below the heroes, in nobody's way. */
const AT = { layerId: 'ground', tileX: 9, tileY: 9 }

const loaderOf = ({ game }: Device) => game.engine as unknown as { loader: ProjectLoader }
/** The stone on the map at that device: as a body, and in what the next scene is made of. */
function stones({ game }: Device) {
  const { mapResource } = game.scene() as { mapResource: MapResource }
  const bodies = game.entities().filter((one) => one.isActive && one.get(PlacementIdComponent)?.id === 'stone')
  const placed = mapResource.mapData.objectPlacements?.filter(({ id }) => id === 'stone') ?? []
  return [bodies.length, placed.length]
}

/** The leader goes to the cave and puts a stone there, while the friend is still building the cave. */
async function busyWithTheCave() {
  const rig = await playTwo({ figures: { stone: [{ type: 'collision' }] } })
  const { engine } = rig.leader.game
  const join = (isBack: boolean) => {
    const line = rig.newLine()
    engine.together.lead(line.host, { name: 'Fox', place: 1, isBack })
    return rig.guest.game.engine.together.playAlong(line.guest)
  }
  // With a place at the door, which is kept for them.
  rig.leave()
  join(false)
  await rig.pass(800)
  const { loader } = loaderOf(rig.guest)
  const show = loader.lookOn.bind(loader)
  let stands = () => {}
  let isBuilding = false
  loader.lookOn = async (start) => {
    loader.lookOn = show
    isBuilding = true
    await new Promise<void>((resolve) => {
      stands = resolve
    })
    await show(start)
  }
  await engine.loadMap('cave', { keepRuntimeMode: true, spawnOverride: { tileX: 5, tileY: 5, facing: 'right' } })
  await rig.pass(400)
  expect(isBuilding).toBe(true)
  engine.buildInRun(true)
  engine.executeCommand(new PlaceObjectCommand({ placement: { id: 'stone', defId: 'stone', ...AT } }))
  await rig.pass(200)
  return {
    ...rig,
    engine,
    lose: () => rig.line.hangUp(),
    comeBack: () => join(true),
    stands: () => stands(),
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('a friend who is back while their device is busy with what came before', async () => {
    await it('has the map as it is now, and not as it was when their line broke', async () => {
      const { engine, pass, leader, guest, lose, comeBack, stands } = await busyWithTheCave()
      lose()
      await pass(100)
      engine.undo()
      await pass(100)
      const along = comeBack()
      await pass(600)
      stands()
      await pass(1000)
      expect([along.problem, along.isLooking]).toStrictEqual([null, true])
      expect([stones(leader), stones(guest)]).toStrictEqual([
        [0, 0],
        [0, 0],
      ])
    })

    await it('has each edit once, whichever line it came over', async () => {
      const { pass, leader, guest, lose, comeBack, stands } = await busyWithTheCave()
      lose()
      await pass(200)
      const along = comeBack()
      await pass(600)
      stands()
      await pass(1000)
      expect([along.problem, along.isLooking]).toStrictEqual([null, true])
      expect([stones(leader), stones(guest)]).toStrictEqual([
        [1, 1],
        [1, 1],
      ])
    })
  })
}
