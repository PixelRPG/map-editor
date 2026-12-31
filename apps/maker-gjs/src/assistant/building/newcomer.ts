import { type EntityDefinition, type LocalizedText, withNameText } from '@pixelrpg/engine'

import { takenThingIds } from '../../services/placed-things.ts'
import { uniqueIdFrom } from '../../services/project-store-sprite-sets.ts'
import type { Asked } from '../asked.ts'
import type { Draft } from './draft.ts'
import { Faults, refuse } from './faults.ts'
import { type Place, placesAsked, putThere } from './places.ts'
import { putBack } from './whom.ts'
import type { Work } from './work.ts'

interface Making {
  /** With its name only, for others in the call to find. */
  begun(id: string, text: LocalizedText, draft: Draft): EntityDefinition
  /** With all that was said of it; `places` is where it goes. */
  made(entity: EntityDefinition, places: readonly Place[]): EntityDefinition
}

/** Somebody or something new for the library, and on the maps where it is to be. */
export function somebodyNew(kind: 'person' | 'thing', asked: Asked, work: Work, { begun, made }: Making): () => void {
  const { names } = work
  const { draft } = names
  const text = draft.words(asked.value(kind), asked.nameOf(kind))
  const { name } = withNameText({ name: '' }, text, draft.languages)
  const known = (['person', 'thing'] as const).find((one) => names.isCalled(one, name))
  if (known) {
    return refuse(asked.nameOf(kind), `there is a ${known} "${name}" already. {"change": "${name}", …} changes it`)
  }
  const id = uniqueIdFrom(name, takenThingIds(draft.data, draft.maps), kind, draft.mark)
  draft.data.entityLibrary = [...(draft.data.entityLibrary ?? []), begun(id, text, draft)]
  return () => {
    const faults = new Faults()
    const entity = draft.data.entityLibrary?.find((one) => one.id === id) as EntityDefinition
    const asks = () => placesAsked(asked.value('at'), asked.nameOf('at'), names)
    const places = (asked.has('at') && faults.try(asks)) || []
    faults.try(() => putBack({ entity }, made(entity, places), names))
    for (const place of places) faults.try(() => putThere(id, place, asked.nameOf('at'), work))
    faults.end()
  }
}
