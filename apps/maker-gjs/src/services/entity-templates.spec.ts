import { describe, expect, it } from '@gjsify/unit'
import {
  BUILT_IN_COMPONENT_SPECS,
  effectiveComponents,
  hiddenSettingsCount,
  initialSaveRecord,
  isSimpleViewComponent,
  type LocalizedText,
  matchState,
  conditionStateFor,
  EMPTY_HELD,
  textLanguages,
  validateEntityDefinitionDetailed,
  withLocaleText,
} from '@pixelrpg/engine'

import { ENTITY_TEMPLATES, GATE_BY_SWITCH, templatesForView } from './entity-templates.ts'

export default async () => {
  await describe('entity templates — Simple view can build every one', async () => {
    await it('seeds only Simple-view components, with nothing hidden, on every Simple-view template', async () => {
      // A template that opened with "Show N more settings" would put the
      // wall on a child's very first object — the failure mode the tier
      // design exists against.
      for (const template of templatesForView(ENTITY_TEMPLATES, false)) {
        for (const component of template.components) {
          const spec = BUILT_IN_COMPONENT_SPECS[component.type]
          expect(spec !== undefined).toBe(true)
          if (spec) expect(isSimpleViewComponent(spec)).toBe(true)
        }
        expect(hiddenSettingsCount({ components: [...template.components] }, BUILT_IN_COMPONENT_SPECS)).toBe(0)
      }
    })

    await it('offers every template in Full view and all but the Full-only ones in Simple view', async () => {
      const all = templatesForView(ENTITY_TEMPLATES, true).map((t) => t.id)
      const simple = templatesForView(ENTITY_TEMPLATES, false).map((t) => t.id)
      expect(all).toStrictEqual(ENTITY_TEMPLATES.map((t) => t.id))
      // Blank ("add components yourself") is the expert's front door.
      expect(simple.includes('custom')).toBe(false)
      expect(all.length - simple.length).toBe(1)
    })

    await it('has no two cards that make the same thing', async () => {
      const onContact = ENTITY_TEMPLATES.filter(({ components }) => {
        const said = components.filter(
          ({ type, ...rest }) => type !== 'actions' || JSON.stringify(rest) !== '{"actions":[]}',
        )
        return JSON.stringify(said) === '[{"type":"trigger","on":"walk-onto"}]'
      })
      expect(onContact.map(({ id }) => id)).toStrictEqual(['trigger'])
    })

    await it('writes no language nobody has written: a German game keeps its line in German only', async () => {
      const german = { default: 'de', others: ['en'] }
      for (const { components } of ENTITY_TEMPLATES) {
        const [line] = (components.find(({ type }) => type === 'dialogue')?.lines ?? ['']) as LocalizedText[]
        expect(withLocaleText(line, 'de', 'Hallo!', textLanguages({ languages: german }))).toBe('Hallo!')
        const swapped = textLanguages({ languages: german, plainTextLanguage: 'en' })
        expect(withLocaleText(line, 'de', 'Hallo!', swapped)).toStrictEqual({ de: 'Hallo!' })
      }
    })
  })

  await describe('entity templates — chest, door and gate states', async () => {
    const template = (id: string) => {
      const found = ENTITY_TEMPLATES.find((t) => t.id === id)
      if (!found) throw new Error(`no template ${id}`)
      return found
    }
    const defOf = (id: string) => {
      const t = template(id)
      return { id, name: id, components: t.components, states: t.states ?? [] }
    }

    await it('seed thing-scoped flags that their actions and states name', async () => {
      for (const id of ['chest', 'door', 'lock']) {
        const t = template(id)
        const flag = t.flags?.[0]
        expect(flag?.scope).toBe('thing')
        expect(t.states?.[0]?.id).toBe('open')
        expect(JSON.stringify(t.states)).toContain(flag?.id ?? 'missing')
        expect(JSON.stringify(t.components)).toContain(flag?.id ?? 'missing')
        const checked = validateEntityDefinitionDetailed(defOf(id), { registry: BUILT_IN_COMPONENT_SPECS })
        expect(checked.errors.length).toBe(0)
        expect(checked.warnings.length).toBe(0)
      }
    })

    await it('a chest opens per placement, gives nothing twice, and a restart forgets', async () => {
      const def = defOf('chest')
      const flags = template('chest').flags ?? []
      const record = initialSaveRecord(flags)
      const view = (id: string) => conditionStateFor(record.world, id, EMPTY_HELD)
      expect(matchState(def.states, view('a'))).toBe(null)
      record.world.things.a = { 'chest-open': true }
      expect(matchState(def.states, view('a'))?.id).toBe('open')
      expect(matchState(def.states, view('b'))).toBe(null)
      const open = effectiveComponents(def.components, def.states, 'open')
      const body = open.find((c) => c.type === 'actions')
      expect(JSON.stringify(body)).not.toContain('give-item')
      // A map change carries the same record: still open. A restart builds a new one.
      expect(matchState(def.states, view('a'))?.id).toBe('open')
      const fresh = initialSaveRecord(flags)
      expect(matchState(def.states, conditionStateFor(fresh.world, 'a', EMPTY_HELD))).toBe(null)
    })

    await it('a switch and its gate are made of what there is, with a flag still to be named', async () => {
      const lever = template('switch')
      const named = (parts: object) => JSON.parse(JSON.stringify(parts).replaceAll('"flag":""', '"flag":"lever"'))
      for (const { components, states } of [lever, GATE_BY_SWITCH]) {
        const def = named({ id: 'x', name: 'x', components, states })
        const checked = validateEntityDefinitionDetailed(def, { registry: BUILT_IN_COMPONENT_SPECS })
        expect([checked.errors, checked.warnings]).toStrictEqual([[], []])
      }
      expect(lever.flags).toBe(undefined)
    })

    await it('a door that is open stops blocking and keeps its way through', async () => {
      const def = defOf('door')
      const shut = effectiveComponents(def.components, def.states, null)
      expect(shut.find((c) => c.type === 'collision')?.blocking).toBe(undefined)
      const open = effectiveComponents(def.components, def.states, 'open')
      expect(open.find((c) => c.type === 'collision')?.blocking).toBe(false)
      expect(JSON.stringify(open)).toContain('teleport')
    })
  })
}
