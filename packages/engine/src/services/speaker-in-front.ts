import { type Actor, type Entity, GraphicsComponent } from 'excalibur'
import { depthZ } from './depth-sort.ts'
import { inkOf } from './picture-ink.ts'
import { overlaps, type UiRect } from './ui-anchor.ts'

/** Whoever covers less of a face than this hides nobody. */
const HIDDEN_SHARE = 0.25

/**
 * Draws each of `speaking` over everybody else while one of `others` stands
 * before their face. Whoever is seen stays where they are in the picture: a
 * hero who talks to them from below would be stood upon. What counts is where
 * something is drawn: the frame of a small hero may reach over the whole face.
 *
 * @returns what puts them back.
 */
export function bringSpeakersInFront(speaking: readonly Entity[], others: Iterable<Entity>): () => void {
  const pictures = [...others].filter((one) => !speaking.includes(one)).flatMap(pictureOf)
  const lifted = speaking.flatMap(pictureOf).flatMap(({ actor, rect }) => {
    const isHidden = pictures.some((other) => other.actor.z > actor.z && isFaceUnder(rect, other.rect))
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

/** Whether the face of `one` is under what is drawn of `other`, who stands before them. */
export function hidesFace(other: Entity, one: Entity): boolean {
  const [cover] = pictureOf(other)
  const [picture] = pictureOf(one)
  return cover !== undefined && picture !== undefined && isFaceUnder(picture.rect, cover.rect)
}

function isFaceUnder(picture: UiRect, cover: UiRect): boolean {
  // Head and shoulders.
  return coveredShare({ ...picture, height: picture.height / 2 }, cover) >= HIDDEN_SHARE
}

function pictureOf(entity: Entity): { actor: Actor; rect: UiRect }[] {
  const graphics = entity.get(GraphicsComponent)
  if (!entity.isActive || !graphics?.current || !graphics.isVisible || graphics.opacity === 0) return []
  const { left, top, width, height } = graphics.bounds
  const ink = inkOf(graphics.current)
  const rect = {
    x: left + ink.x * width,
    y: top + ink.y * height,
    width: ink.width * width,
    height: ink.height * height,
  }
  return [{ actor: entity as Actor, rect }]
}

function coveredShare(face: UiRect, by: UiRect): number {
  // A face of nothing is hidden by nobody.
  if (face.width * face.height === 0 || !overlaps(face, by)) return 0
  const width = Math.min(face.x + face.width, by.x + by.width) - Math.max(face.x, by.x)
  const height = Math.min(face.y + face.height, by.y + by.height) - Math.max(face.y, by.y)
  return (width * height) / (face.width * face.height)
}
