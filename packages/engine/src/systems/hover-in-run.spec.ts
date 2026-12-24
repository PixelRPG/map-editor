/** The mark under the mouse while a run begins and ends without the mouse moving, as with a key. */
import { describe, expect, it } from '@gjsify/unit'
import { PointerType, vec } from 'excalibur'
import { ActiveToolComponent } from '../components/index.ts'
import { DOM_AVAILABLE, open } from '../engine/played-project.ts'
import { SessionState } from '../utils/session-state.ts'

/** The open map at (0, 0) of the canvas, one pixel for one, and a pointer over tile (`x`, 0). */
async function editing() {
  const game = await open()
  Object.assign(game.engine.excalibur.screen, { screenToWorldCoordinates: (at: { x: number; y: number }) => at })
  SessionState.set(game.scene(), new ActiveToolComponent('select'))
  const pointer = game.engine.excalibur.input.pointers.primary
  const mark = () => {
    const border = game.entities().find(({ name }) => name === 'select-hover-border') as
      | { pos: { x: number }; graphics: { isVisible: boolean } }
      | undefined
    return border?.graphics.isVisible ? border.pos.x / 16 : null
  }
  const point = (x: number, pointerType = PointerType.Mouse) =>
    pointer.emit('move', { screenPos: vec(x * 16 + 8, 8), pointerType } as never)
  return { ...game, mark, point }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('the mark under the mouse', async () => {
    await it('is gone from the first frame of a run, and back after it where the mouse is then', async () => {
      const game = await editing()
      game.point(2)
      expect(game.mark()).toBe(2)
      game.engine.setRuntimeMode(true)
      expect(game.mark()).toBe(null)
      game.frame(3)
      game.point(4)
      expect(game.mark()).toBe(null)
      game.engine.setRuntimeMode(false)
      game.frame()
      expect(game.mark()).toBe(4)
    })

    await it('does not come back for a finger, which is gone', async () => {
      const game = await editing()
      game.engine.setRuntimeMode(true)
      game.point(4, PointerType.Touch)
      game.engine.setRuntimeMode(false)
      game.frame()
      expect(game.mark()).toBe(null)
    })
  })
}
