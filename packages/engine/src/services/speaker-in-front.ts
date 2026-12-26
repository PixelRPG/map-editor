import { type Actor, type Entity, GraphicsComponent } from 'excalibur'
import { depthZ } from './depth-sort.ts'
import { overlaps, type UiRect } from './ui-anchor.ts'

/** Whoever covers less of a face than this hides nobody. */
const HIDDEN_SHARE = 0.25

/**
 * Draws each of `speaking` over everybody else while one of `others` stands
 * before their face. Whoever is seen stays where they are in the picture: a
 * hero who talks to them from below would be stood upon.
 *
 * @returns what puts them back.
 */
export function bringSpeakersInFront(speaking: readonly Entity[], others: Iterable<Entity>): () => void {
  const pictures = [...others].filter((one) => !speaking.includes(one)).flatMap(pictureOf)
  const lifted = speaking.flatMap(pictureOf).flatMap(({ actor, rect }) => {
    // Head and shoulders.
    const face = { ...rect, height: rect.height / 2 }
    const isHidden = pictures.some((other) => other.actor.z > actor.z && coveredShare(face, other.rect) >= HIDDEN_SHARE)
    if (!isHidden) return []
    const was = actor.z
    actor.z = depthZ({ plane: 'hero', depth: 'in-front', footY: 0, map: { top: 0, height: 0 } })
    return [{ actor, was, z: actor.z }]
  })
  return () => {
    // Whoever has walked meanwhile was given their place already.
    for (const { actor, was, z } of lifted) if (actor.z === z) actor.z = was
  }
}

function pictureOf(entity: Entity): { actor: Actor; rect: UiRect }[] {
  const graphics = entity.get(GraphicsComponent)
  if (!entity.isActive || !graphics?.current || !graphics.isVisible || graphics.opacity === 0) return []
  const { left, top, width, height } = graphics.bounds
  return [{ actor: entity as Actor, rect: { x: left, y: top, width, height } }]
}

function coveredShare(face: UiRect, by: UiRect): number {
  if (!overlaps(face, by)) return 0
  const width = Math.min(face.x + face.width, by.x + by.width) - Math.max(face.x, by.x)
  const height = Math.min(face.y + face.height, by.y + by.height) - Math.max(face.y, by.y)
  return (width * height) / (face.width * face.height)
}
