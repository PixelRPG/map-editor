import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition } from '@pixelrpg/engine'

import { DeletedParts } from './deleted-parts.ts'
import { captureEntityDeletion, deletedEntityLabel, deletionOffer } from './entity-deletion.ts'
import type { ProjectStore } from './project-store.ts'

const entity = (id: string, name = id.toUpperCase()): EntityDefinition => ({
  id,
  name,
  components: [{ type: 'transform' }],
})

const library: EntityDefinition[] = [entity('link'), entity('chest'), entity('guard')]

export default async () => {
  await describe('captureEntityDeletion', async () => {
    await it('snapshots the named entity', async () => {
      const deletion = captureEntityDeletion(library, 'chest', 'link')
      expect(deletion?.entity.id).toBe('chest')
      expect(deletion?.wasPlayer).toBe(false)
    })

    await it('flags the entity the player pointer names', async () => {
      expect(captureEntityDeletion(library, 'link', 'link')?.wasPlayer).toBe(true)
    })

    await it('treats a project without a player as nobody being the player', async () => {
      expect(captureEntityDeletion(library, 'link', null)?.wasPlayer).toBe(false)
      expect(captureEntityDeletion(library, 'link', undefined)?.wasPlayer).toBe(false)
    })

    await it('yields null for an unknown id', async () => {
      expect(captureEntityDeletion(library, 'nobody', 'link')).toBe(null)
    })

    await it('yields null for an empty library', async () => {
      expect(captureEntityDeletion([], 'link', 'link')).toBe(null)
    })
  })

  await describe('undoing a delete', async () => {
    const rig = (hero: string | undefined) => {
      const data = { entityLibrary: library.slice(1), playerActorId: hero }
      const store = {
        data,
        deleted: new DeletedParts(),
        findEntity: (id: string) => data.entityLibrary.find((e) => e.id === id) ?? null,
        upsertEntities: (all: EntityDefinition[]) => data.entityLibrary.push(...all) > 0,
        putOnMaps() {},
        entityIsBack: (id: string) => store.deleted.drop('entity', id),
        setPlayerActor: (id: string) => {
          data.playerActorId = id
        },
      } as unknown as ProjectStore
      return { data, offer: deletionOffer(store, 'cast', [{ entity: library[0], wasPlayer: true }], () => {}) }
    }

    await it('makes the character the hero again', async () => {
      const { data, offer } = rig(undefined)
      const was = offer.left()
      offer.undo()
      expect([data.playerActorId, data.entityLibrary.length]).toStrictEqual(['link', 3])
      expect(offer.left() === was).toBe(false)
    })

    await it('leaves a hero who was chosen since', async () => {
      const { data, offer } = rig('guard')
      offer.undo()
      expect([data.playerActorId, data.entityLibrary.length]).toStrictEqual(['guard', 3])
    })
  })

  await describe('deletedEntityLabel', async () => {
    await it('prefers the display name', async () => {
      expect(deletedEntityLabel({ entity: entity('link', 'Link'), wasPlayer: false })).toBe('Link')
    })

    await it('falls back to the id for a blank name', async () => {
      expect(deletedEntityLabel({ entity: entity('link', '   '), wasPlayer: false })).toBe('link')
      expect(deletedEntityLabel({ entity: entity('link', ''), wasPlayer: false })).toBe('link')
    })
  })
}
