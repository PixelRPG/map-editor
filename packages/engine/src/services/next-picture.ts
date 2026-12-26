import { Animation, type Graphic, GraphicsComponent, GraphicsGroup, type Scene } from 'excalibur'
import { BakedChunksComponent } from '../components/index.ts'

/** Milliseconds until `graphic` shows another picture by itself, `Infinity` for one that never does. */
function untilNext(graphic: Graphic | null | undefined): number {
  if (graphic instanceof Animation) {
    const speed = Math.abs(graphic.speed)
    if (!graphic.isPlaying || graphic.frames.length < 2 || speed === 0) return Number.POSITIVE_INFINITY
    return Math.max(0, graphic.currentFrameTimeLeft / speed)
  }
  if (!(graphic instanceof GraphicsGroup)) return Number.POSITIVE_INFINITY
  return Math.min(...graphic.members.map((member) => untilNext('graphic' in member ? member.graphic : member)))
}

/** Of the chunks drawn so far; one no longer in sight stands still, so its tiles may only ask for a look too many. */
function untilNextTile({ slots }: BakedChunksComponent): number {
  let soonest = Number.POSITIVE_INFINITY
  for (const level of slots)
    for (const slot of level)
      for (const tile of slot?.live ?? [])
        for (const graphic of tile.getGraphics()) soonest = Math.min(soonest, untilNext(graphic))
  return soonest
}

/**
 * Milliseconds until the first animation in sight goes on: until then a map
 * that nobody touches looks the same. Water and other tiles count as well as
 * things. `Infinity` where nothing is animated.
 */
export function untilNextPicture(scene: Scene): number {
  let soonest = Number.POSITIVE_INFINITY
  for (const entity of scene.world.entities) {
    if (entity.hasTag('ex.offscreen')) continue
    const current = entity.get(GraphicsComponent)?.current
    if (current) soonest = Math.min(soonest, untilNext(current))
    const baked = entity.get(BakedChunksComponent)
    if (baked) soonest = Math.min(soonest, untilNextTile(baked))
  }
  return soonest
}
