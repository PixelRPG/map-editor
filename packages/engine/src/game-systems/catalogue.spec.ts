/**
 * Every string a game system or component spec shows a person is in the
 * translation catalogue. A literal without `N_()` is extracted by nothing,
 * and `check:i18n` cannot miss what it never saw — so this reads the specs
 * themselves and looks each text up.
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'

import { BUILT_IN_COMPONENT_SPECS } from '../entity/registry.ts'
import { BUILT_IN_GAME_SYSTEMS } from './registry.ts'

/** The suites run in the folder of their package. */
const CATALOGUE = '../translations/org.pixelrpg.maker.pot'

/** The msgids of the template; it is written unwrapped, one per line. */
function msgids(): Set<string> {
  const lines = readFileSync(CATALOGUE, 'utf8').matchAll(/^msgid (".*")$/gm)
  return new Set(Array.from(lines, ([, quoted]) => JSON.parse(quoted) as string))
}

/** Every text of every spec, with where it is declared. */
function shownTexts(): [where: string, text: string][] {
  const texts: [string, string][] = []
  for (const system of Object.values(BUILT_IN_GAME_SYSTEMS)) {
    texts.push([`${system.id}.label`, system.editor.label], [`${system.id}.kidLabel`, system.editor.kidLabel])
    for (const template of system.templates ?? []) {
      const where = `${system.id}.templates.${template.id}`
      texts.push([`${where}.label`, template.label], [`${where}.description`, template.description])
      for (const flag of template.flags ?? []) texts.push([`${where}.flags.${flag.id}`, flag.name])
    }
  }
  for (const spec of Object.values(BUILT_IN_COMPONENT_SPECS)) {
    texts.push([`${spec.type}.label`, spec.editor.label])
    for (const field of spec.fields) {
      texts.push([`${spec.type}.${field.key}`, field.label])
      for (const option of field.options ?? []) texts.push([`${spec.type}.${field.key}.${option.value}`, option.label])
    }
  }
  return texts
}

export default async () => {
  await describe('game system and component texts', async () => {
    await it('are all in the translation catalogue (mark them with N_)', async () => {
      const known = msgids()
      const missing = shownTexts()
        .filter(([, text]) => !known.has(text))
        .map(([where, text]) => `${where}: ${text}`)
      expect(missing).toStrictEqual([])
    })
  })
}
