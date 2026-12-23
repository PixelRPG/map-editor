/**
 * What "Create" in the New thing chooser does to a project: the thing from
 * its template, with the starter pack's picture, and the game system it
 * needs switched on. The matching way back is returned with it.
 *
 * The translator is passed in: importing `gettext` here would pull `gi` into
 * the node test bundle.
 */

import type { GameProjectData, GameSystemSpec, EntityDefinition, NpcBehavior } from '@pixelrpg/engine'
import { withBehaviour } from './behaviour-choice.ts'
import { findEntityTemplate, type EntityTemplate, type OfferedTemplate } from './entity-templates.ts'
import { type ProjectStore, uniqueIdFrom } from './project-store.ts'
import type { StarterPack, ThingPictureIds } from './starter-packs.ts'

/** The part of the {@link ProjectStore} a new thing is written through. */
export type NewThingStore = Pick<
  ProjectStore,
  'data' | 'flags' | 'upsertFlag' | 'upsertEntity' | 'removeEntity' | 'setGameSystemEnabled'
>

export interface CreatedThing {
  readonly id: string
  /** The game system this creation switched on, if it did. */
  readonly turnedOn: GameSystemSpec | null
  /** Take the thing out again, and switch off what was switched on for it. */
  undo(): void
}

interface ThingPicture {
  spriteSetId: string
  ids: ThingPictureIds
}

/** The picture a pack of this project has for `templateId`; `null` without such a pack. */
export function thingPicture(
  packs: readonly StarterPack[],
  project: Pick<GameProjectData, 'spriteSets'>,
  templateId: string,
): ThingPicture | null {
  const present = new Set(project.spriteSets.map((set) => set.id))
  for (const pack of packs) {
    const ids = pack.pictures[templateId]
    if (ids && present.has(pack.id)) return { spriteSetId: pack.id, ids }
  }
  return null
}

/** A fresh entity from `template`, sharing nothing with it. */
export function seedThing(
  id: string,
  template: EntityTemplate,
  name: string,
  picture: ThingPicture | null,
): EntityDefinition {
  const entity: EntityDefinition = {
    id,
    name,
    components: structuredClone(template.components),
    ...(template.states ? { states: structuredClone(template.states) } : {}),
    editorData: {
      template: template.id,
      icon: template.icon,
      ...(template.category ? { category: template.category } : {}),
    },
  }
  if (!picture) return entity
  const [shut, open = shut] = picture.ids
  const paint = (components: EntityDefinition['components'], spriteId: number) => {
    for (const component of components) {
      if (component.type === 'visual') Object.assign(component, { spriteSetId: picture.spriteSetId, spriteId })
    }
  }
  paint(entity.components, shut)
  for (const state of entity.states ?? []) paint(state.components ?? [], state.id === 'open' ? open : shut)
  return entity
}

/** Whether anything in the library needs a component of `system`. */
function isInUse(system: GameSystemSpec, library: readonly EntityDefinition[]): boolean {
  const owned = new Set(system.components.map((spec) => spec.type))
  return library.some((entity) => entity.components.some((component) => owned.has(component.type)))
}

/**
 * Create a thing in the project. `name` and `behaviour` are what the
 * chooser's name page settled on; without them the template's stand.
 * `null` without a project or for a template it is not offered.
 */
export function createThing(
  store: NewThingStore,
  packs: readonly StarterPack[],
  templateId: string,
  translate: (msgid: string) => string,
  name?: string,
  behaviour?: NpcBehavior,
): CreatedThing | null {
  const data = store.data
  if (!data) return null
  const template: OfferedTemplate | undefined = findEntityTemplate(templateId, data)
  if (!template) return null
  const turnedOn = template.turnsOn ?? null
  // Before the thing: a peer must know the system when the thing arrives.
  if (turnedOn) store.setGameSystemEnabled(turnedOn.id, true)
  const id = uniqueIdFrom(template.label, new Set((data.entityLibrary ?? []).map((e) => e.id)), 'object')
  for (const flag of template.flags ?? []) {
    if (!store.flags().some((f) => f.id === flag.id)) store.upsertFlag({ ...flag, name: translate(flag.name) })
  }
  const seeded = seedThing(id, template, name ?? translate(template.label), thingPicture(packs, data, template.id))
  store.upsertEntity(behaviour ? withBehaviour(seeded, behaviour) : seeded, 'objects')

  return {
    id,
    turnedOn,
    undo() {
      // The toast can outlive its project.
      if (store.data !== data) return
      store.removeEntity(id, 'objects')
      // A second shop made meanwhile still needs it.
      if (turnedOn && !isInUse(turnedOn, data.entityLibrary ?? [])) store.setGameSystemEnabled(turnedOn.id, false)
    },
  }
}
