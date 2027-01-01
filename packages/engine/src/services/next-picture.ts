import { Animation, type Graphic, GraphicsComponent, GraphicsGroup, type Scene } from 'excalibur'
import { BakedChunksComponent } from '../components/index.ts'
import { MovingSprite } from './moving-sprite.ts'
import { type PictureClock, pictureClockOf } from './picture-clock.ts'

/** Milliseconds until `graphic` shows another picture by itself, `Infinity` for one that never does. */
function untilNext(graphic: Graphic | null | undefined, clock: PictureClock): number {
  if (graphic instanceof MovingSprite) return graphic.untilNextStep(clock)
  if (graphic instanceof Animation) {
    const speed = Math.abs(graphic.speed)
    if (!graphic.isPlaying || graphic.frames.length < 2 || speed === 0) return Number.POSITIVE_INFINITY
    return Math.max(0, graphic.currentFrameTimeLeft / speed)
  }
  if (!(graphic instanceof GraphicsGroup)) return Number.POSITIVE_INFINITY
  return Math.min(...graphic.members.map((member) => untilNext('graphic' in member ? member.graphic : member, clock)))
}

/** Only of the chunks in sight: water elsewhere stands still, perhaps a moment before its next step, and would ask for one frame after the other. */
function untilNextTile({ liveInSight }: BakedChunksComponent, clock: PictureClock): number {
  // One picture is the same object in all the cells that show it.
  const shown = new Set<Graphic>()
  for (const { live } of liveInSight)
    for (const { tile } of live) for (const graphic of tile.getGraphics()) shown.add(graphic)
  let soonest = Number.POSITIVE_INFINITY
  for (const graphic of shown) soonest = Math.min(soonest, untilNext(graphic, clock))
  return soonest
}

/**
 * Milliseconds until the first animation in sight goes on: until then a map
 * that nobody touches looks the same. Water and other tiles count as well as
 * things. `Infinity` where nothing is animated.
 */
export function untilNextPicture(scene: Scene): number {
  const clock = pictureClockOf(scene.engine?.graphicsContext ?? scene)
  let soonest = Number.POSITIVE_INFINITY
  for (const entity of scene.world.entities) {
    if (entity.hasTag('ex.offscreen')) continue
    const graphics = entity.get(GraphicsComponent)
    // Nor does what is hidden go on.
    if (graphics && !graphics.isVisible) continue
    const current = graphics?.current
    if (current) soonest = Math.min(soonest, untilNext(current, clock))
    const baked = entity.get(BakedChunksComponent)
    if (baked) soonest = Math.min(soonest, untilNextTile(baked, clock))
  }
  return soonest
}
