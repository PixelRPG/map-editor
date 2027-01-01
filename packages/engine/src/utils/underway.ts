import type { Component, Entity } from 'excalibur'

/**
 * The class of a component that is there for as long as its owner is in the middle of something, which nobody
 * breaks off from outside. Each class says it of itself, so that whoever asks need not know them all.
 */
interface UnderwayClass {
  readonly isUnderway?: true
}

/** Whether `entity` is in the middle of something: a blow, a step back, a route, a list, a thing over the head, time out. */
export function isUnderway(entity: Entity): boolean {
  return entity.getComponents().some((part: Component) => (part.constructor as UnderwayClass).isUnderway === true)
}
