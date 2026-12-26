import { describe, expect, it } from '@gjsify/unit'
import { BUILT_IN_COMPONENT_SPECS, type EntityDefinition, NPC_BEHAVIORS } from '@pixelrpg/engine'

import {
  asBehaviour,
  BEHAVIOUR_CHOICES,
  behaviourOf,
  choicesFor,
  ENEMY_CHOICES,
  levelsFor,
  offersBehaviour,
  withBehaviour,
  withChoice,
  withLevel,
} from './behaviour-choice.ts'
import { ENTITY_TEMPLATES } from './entity-templates.ts'

const walker = (extra: Record<string, unknown> = {}): EntityDefinition => ({
  id: 'anna',
  name: 'Anna',
  components: [
    { type: 'visual', spriteSetId: 's', spriteId: 1 },
    { type: 'npc-route', behavior: 'route', waypoints: [{ tileX: 1, tileY: 2 }], facing: 'left', ...extra },
  ],
})

const plum = (): EntityDefinition => ({
  id: 'plum',
  name: 'Plum',
  components: [
    { type: 'visual', spriteSetId: 's', spriteId: 1 },
    { type: 'hostile', behaviour: 'chase', aggroTiles: 4 },
  ],
})

export default async () => {
  await describe('behaviour choice — what a new enemy does', async () => {
    await it('offers an enemy its own choices, a person theirs and a chest none', async () => {
      expect(choicesFor(plum())).toStrictEqual({
        choices: ENEMY_CHOICES,
        picked: 'chase',
        note: 'Touching it hurts.',
      })
      const npc = ENTITY_TEMPLATES.find((t) => t.id === 'npc')
      const chest = ENTITY_TEMPLATES.find((t) => t.id === 'chest')
      if (!npc || !chest) throw new Error('template gone')
      expect(choicesFor(npc)?.choices).toBe(BEHAVIOUR_CHOICES)
      expect(choicesFor(chest)).toBe(null)
    })

    await it('makes an enemy as strong as the word says, and nobody else', async () => {
      const enemy = { components: [{ type: 'movement', tilesPerSec: 2 }, { type: 'hostile' }, { type: 'stats' }] }
      expect(levelsFor(enemy)?.picked).toBe('normal')
      const strong = withLevel(enemy, 'hard')
      expect([levelsFor(strong)?.picked, levelsFor(strong)?.note]).toStrictEqual(['hard', undefined])
      const own = { components: [{ type: 'hostile', attackEveryMs: 700 }] }
      expect(levelsFor(own)?.picked).toBe('')
      expect(levelsFor(own)?.note).toBe('This enemy has numbers of its own. Pick one to change them.')
      expect(withLevel(enemy, 'no word')).toBe(enemy)
      expect(levelsFor({ components: [{ type: 'dialogue' }] })).toBe(null)
    })

    await it('says that touching an enemy hurts, unless this one is set not to', async () => {
      const noteOf = (contactDamage?: number) =>
        choicesFor({ id: 'enemy', components: [{ type: 'hostile', behaviour: 'stationary', contactDamage }] })?.note
      expect([noteOf(), noteOf(2), noteOf(0)]).toStrictEqual(['Touching it hurts.', 'Touching it hurts.', undefined])
      for (const damage of [undefined, 2, 0]) {
        const [built] = [
          BUILT_IN_COMPONENT_SPECS.hostile.build({ type: 'hostile', contactDamage: damage }, {} as never),
        ].flat()
        expect((built as unknown as { contactDamage: number }).contactDamage > 0).toBe(noteOf(damage) !== undefined)
      }
      const npc = ENTITY_TEMPLATES.find((t) => t.id === 'npc')
      expect(npc && choicesFor(npc)?.note).toBe(undefined)
    })

    await it('offers an enemy everything the engine knows it to do, its round last', async () => {
      const field = BUILT_IN_COMPONENT_SPECS.hostile.fields.find((f) => f.key === 'behaviour')
      const known = field && 'options' in field ? (field.options ?? []).map((option) => option.value) : []
      expect(ENEMY_CHOICES.map((c) => c.value).sort()).toStrictEqual([...known].sort())
      expect(ENEMY_CHOICES.at(-1)?.title).toBe('Walks its round')
      expect(withChoice(plum(), 'patrol').components[1].behaviour).toBe('patrol')
    })

    await it('reads an enemy without a known behaviour as the engine does: it chases', async () => {
      const odd = { ...plum(), components: [{ type: 'hostile' }] }
      expect(choicesFor(odd)?.picked).toBe('chase')
    })

    await it('writes the pick into the enemy and leaves the rest alone', async () => {
      const next = withChoice(plum(), 'stationary')
      expect(next.components[1]).toStrictEqual({ type: 'hostile', behaviour: 'stationary', aggroTiles: 4 })
      expect(next.components.length).toBe(2)
      expect(withChoice(plum(), 'dance')).toStrictEqual(plum())
    })

    await it('still writes a person their own way', async () => {
      expect(behaviourOf(withChoice(walker(), 'wander'))).toBe('wander')
    })
  })

  await describe('behaviour choice — plain words over npc-route.behavior', async () => {
    await it('offers exactly the four engine behaviours, in the engine order', async () => {
      expect(BEHAVIOUR_CHOICES.map((c) => c.value)).toStrictEqual([...NPC_BEHAVIORS])
      expect(BEHAVIOUR_CHOICES.map((c) => c.title)).toStrictEqual([
        'Stands still',
        'Walks around',
        'Walks its round',
        'Follows the hero',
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

  await describe('what a switch does', async () => {
    const template = ENTITY_TEMPLATES.find(({ id }) => id === 'switch')
    const lever = JSON.parse(
      JSON.stringify({ ...template, name: 'Lever', editorData: { template: 'switch' } }).replaceAll(
        '"flag":""',
        '"flag":"lever"',
      ),
    ) as EntityDefinition
    const picked = (thing: EntityDefinition) => choicesFor({ ...thing, id: 'switch' })?.picked ?? null

    await it('stays on, or goes off when it is pressed again', async () => {
      const again = withChoice(lever, 'again')
      expect([picked(lever), picked(again), picked(withChoice(again, 'once'))]).toStrictEqual(['once', 'again', 'once'])
      expect(withChoice(again, 'once')).toStrictEqual(lever)
      expect(again.states?.[0].components?.find(({ type }) => type === 'actions')?.actions).toStrictEqual([
        { id: 'a-press', type: 'set-flag', flag: 'lever', value: false },
      ])
      expect(again.components).toStrictEqual(lever.components)
    })

    await it('is not asked once somebody changed what it does then', async () => {
      const say = [{ type: 'actions', actions: [{ id: 's', type: 'show-text', text: 'Click!' }] }]
      const own = { ...lever, states: [{ id: 'on', when: { flag: 'lever' }, components: say }] } as EntityDefinition
      expect([picked(own), withChoice(own, 'again') === own]).toStrictEqual([null, true])
    })
  })
}
