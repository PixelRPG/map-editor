import type { Entity } from 'excalibur'
import { PlacementIdComponent } from '../components/index.ts'
import { bodyName } from '../services/body-name.ts'
import type { BodyName } from '../types/index.ts'

/** What events call `entity`. A bare body of a spec gets an id of a placement first, as every spawned one has. */
export function named(entity: Entity | undefined): BodyName {
  if (!entity) throw new Error('nobody to name')
  if (!bodyName(entity)) entity.addComponent(new PlacementIdComponent(`p-${entity.id}`))
  return bodyName(entity) as BodyName
}
