import { describe, expect, it } from '@gjsify/unit'
import { type EntityDefinition, NPC_BEHAVIORS } from '@pixelrpg/engine'

import { asBehaviour, BEHAVIOUR_CHOICES, behaviourOf, offersBehaviour, withBehaviour } from './behaviour-choice.ts'
import { ENTITY_TEMPLATES } from './entity-templates.ts'

const walker = (extra: Record<string, unknown> = {}): EntityDefinition => ({
  id: 'anna',
  name: 'Anna',
  components: [
    { type: 'visual', spriteSetId: 's', spriteId: 1 },
    { type: 'npc-route', behavior: 'route', waypoints: [{ tileX: 1, tileY: 2 }], facing: 'left', ...extra },
  ],
})

export default async () => {
  await describe('behaviour choice — plain words over npc-route.behavior', async () => {
    await it('offers exactly the four engine behaviours, in the engine order', async () => {
      expect(BEHAVIOUR_CHOICES.map((c) => c.value)).toStrictEqual([...NPC_BEHAVIORS])
      expect(BEHAVIOUR_CHOICES.map((c) => c.title)).toStrictEqual([
        'Stands still',
        'Walks around',
        'Follows a route',
        'Follows the player',
      ])
    })

    await it('reads the field, and falls back to standing still', async () => {
      expect(behaviourOf(walker())).toBe('route')
      expect(behaviourOf({ components: [] })).toBe('still')
      expect(behaviourOf(walker({ behavior: 'dance' }))).toBe('still')
      expect(asBehaviour(undefined)).toBe('still')
    })

    await it('sets the field and leaves the route and facing alone', async () => {
      const next = withBehaviour(walker(), 'wander')
      expect(behaviourOf(next)).toBe('wander')
      expect(next.components[1]).toStrictEqual({
        type: 'npc-route',
        behavior: 'wander',
        waypoints: [{ tileX: 1, tileY: 2 }],
        facing: 'left',
      })
      expect(next.components[0]).toStrictEqual(walker().components[0])
    })

    await it('adds a route component to a person that had none', async () => {
      const bare: EntityDefinition = {
        id: 'p',
        name: 'P',
        components: [{ type: 'visual', spriteSetId: '', spriteId: 0 }],
      }
      const next = withBehaviour(bare, 'follow')
      expect(behaviourOf(next)).toBe('follow')
      expect(next.components.length).toBe(2)
    })

    await it('never mutates its input, and choosing the old value again undoes the change', async () => {
      const before = walker()
      const snapshot = JSON.stringify(before)
      const changed = withBehaviour(before, 'follow')
      expect(JSON.stringify(before)).toBe(snapshot)
      const undone = withBehaviour(changed, behaviourOf(before))
      expect(JSON.stringify(undone)).toBe(snapshot)
    })

    await it('shows the group for people only', async () => {
      expect(offersBehaviour(walker())).toBe(true)
      expect(offersBehaviour({ components: [], editorData: { template: 'npc' } })).toBe(true)
      expect(offersBehaviour({ components: [{ type: 'collision' }], editorData: { template: 'chest' } })).toBe(false)
    })

    await it('starts every new NPC standing still, with the choice on offer', async () => {
      const npc = ENTITY_TEMPLATES.find((t) => t.id === 'npc')
      if (!npc) throw new Error('no npc template')
      expect(behaviourOf(npc)).toBe('still')
      expect(offersBehaviour({ components: npc.components, editorData: { template: 'npc' } })).toBe(true)
    })
  })
}
