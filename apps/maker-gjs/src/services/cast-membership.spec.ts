/** The "Character" switch of a thing, on and off again. */

import { describe, expect, it } from '@gjsify/unit'
import { type EntityDefinition, isCharacterEntity } from '@pixelrpg/engine'
import { withCastMembership } from './cast-membership.ts'
import { OBJECTS_CATEGORY, thingCategory } from './thing-categories.ts'

const thing = (editorData?: EntityDefinition['editorData']): EntityDefinition => ({
  id: 'thing',
  name: 'Thing',
  components: [{ type: 'visual' }],
  ...(editorData ? { editorData } : {}),
})

export default async () => {
  await describe('the "Character" switch', async () => {
    await it('files a thing under NPCs while it is on', async () => {
      const on = withCastMembership(thing({ template: 'sign' }), true)
      expect(isCharacterEntity(on)).toBe(true)
      expect(thingCategory(on)).toBe('npc')
    })

    await it('leaves nothing behind on a sign, an NPC or a thing with an icon', async () => {
      for (const before of [
        thing({ template: 'sign' }),
        thing({ template: 'npc', category: 'npc' }),
        thing({ template: 'event', icon: 'preferences-system-symbolic' }),
      ]) {
        const stored = JSON.parse(JSON.stringify(withCastMembership(before, true))) as EntityDefinition
        expect(withCastMembership(stored, false)).toStrictEqual(before)
      }
    })

    await it('makes an object of a thing that had no labels', async () => {
      const off = withCastMembership(withCastMembership(thing(), true), false)
      expect(off.editorData).toStrictEqual({ template: 'object' })
      expect(thingCategory(off)).toBe(OBJECTS_CATEGORY)
    })

    await it('keeps the group of somebody made as a character', async () => {
      const off = withCastMembership(thing({ template: 'character', category: 'npc' }), false)
      expect(isCharacterEntity(off)).toBe(false)
      expect(thingCategory(off)).toBe('npc')
    })
  })
}
