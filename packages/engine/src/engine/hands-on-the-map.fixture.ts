/** For specs: somebody builds with a mouse or a finger while a friend plays on at another device. */

import { PointerType } from 'excalibur'
import { handOn, type Point } from './hand.fixture.ts'
import { playTwo, type TwoDevices } from './two-devices-rig.ts'
import { showOn } from './two-heroes-rig.ts'

const VIEW = 160
export const MIDDLE: Point = [VIEW / 2, VIEW / 2]
/** Bare ground: where the run began, in the middle, lies its start. */
const GROUND: Point = [40, 120]

/** A friend is in the run, and whoever leads it builds on a map four times as large as what they see. */
export async function buildWithFriend(ground: TwoDevices = {}) {
  const given: { hand?: ReturnType<typeof handOn> } = {}
  const rig = await playTwo({
    size: [40, 40],
    start: [20, 20],
    ...ground,
    onOpened: (game, isLeader) => {
      if (isLeader) given.hand = handOn(game.engine)
    },
  })
  const { hand } = given
  if (!hand) throw new Error('no hand')
  const { engine, scene } = rig.leader.game
  showOn(engine.excalibur, { width: VIEW, height: VIEW })
  await rig.pass(200)
  engine.buildInRun(true)
  await rig.pass(200)
  const view = () => {
    const { pos, zoom } = scene().camera
    return { x: Math.round(pos.x), y: Math.round(pos.y), zoom }
  }
  return {
    rig,
    hand,
    engine,
    scene,
    view,
    /** Press, move and let go, a frame at a time. Returns how far the map came along on the canvas, and that a while later. */
    async drag(type = PointerType.Mouse, [x, y]: Point = GROUND) {
      const [dx, dy] = [40, 24]
      const from = view()
      hand.down([x, y], type)
      await rig.pass(40)
      for (const part of [0.25, 0.5, 0.75, 1]) {
        hand.move([x + dx * part, y + dy * part], type)
        await rig.pass(40)
      }
      hand.up([x + dx, y + dy], type)
      const moved = () => {
        const { pos, zoom } = scene().camera
        return [Math.round((from.x - pos.x) * zoom), Math.round((from.y - pos.y) * zoom)]
      }
      const atOnce = moved()
      await rig.pass(600)
      return [atOnce, moved()]
    },
  }
}
