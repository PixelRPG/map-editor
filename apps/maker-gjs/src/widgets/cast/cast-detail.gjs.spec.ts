/** GJS only, so it runs from `test.display.mts`: the words come through gettext. */

import { describe, expect, it, on } from '@gjsify/unit'

import { characterRole, characterSubtitle } from './cast-detail.ts'

const npc = { kind: 'npc' as const }
const figure = (...components: { type: string }[]) => ({ components, editorData: { template: 'character' } })

export default async () => {
  await on('Gjs', async () => {
    await describe('what the page of a figure says it is', async () => {
      await it('calls an enemy an enemy, and says what it does', async () => {
        const enemy = figure({ type: 'hostile' })
        expect(characterRole(npc, enemy)).toBe('Enemy')
        expect(characterSubtitle(npc, enemy)).toBe('Enemy · Chases your hero')
        const waiting = figure({ type: 'hostile', behaviour: 'stationary' } as { type: string })
        expect(characterSubtitle(npc, waiting)).toBe('Enemy · Stands still')
      })

      await it('says of a person who walks that they walk', async () => {
        const walker = figure({ type: 'npc-route', behavior: 'wander' } as { type: string })
        expect(characterRole(npc, walker)).toBe('Person')
        expect(characterSubtitle(npc, walker)).toBe('Person · Walks around')
        expect(characterSubtitle(npc, figure())).toBe('Person · stands where you put them')
        expect(characterRole({ kind: 'hero' }, figure())).toBe('Hero')
      })
    })
  })
}
