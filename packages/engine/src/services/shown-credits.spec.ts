/** Who the player reads about: the makers of what is in the game, and the child for a drawing of their own. */
import { describe, expect, it } from '@gjsify/unit'
import blankStarter from '../../../../games/blank-starter/game-project.json' with { type: 'json' }
import starterPacks from '../../../../games/starter-packs.json' with { type: 'json' }
import type { CreditEntry } from '../types/data/CreditEntry.ts'
import type { MapData } from '../types/data/MapData.ts'
import { type CreditedProject, type LoadedPictures, shownCredits } from './shown-credits.ts'

const { packs } = starterPacks
const cc0 = (id: string): CreditEntry => ({ id, role: 'art', name: id, license: 'CC0' })
const wears = (id: string, spriteSetId: string) => ({ id, name: id, components: [{ type: 'visual', spriteSetId }] })
const painted = (id: string, spriteSetId: string) =>
  ({ id, layers: [{ id: 'l', sprites: [{ x: 0, y: 0, spriteSetId, spriteId: 1 }] }] }) as unknown as MapData

const shown = (project: object, loaded: Partial<LoadedPictures> = {}) =>
  shownCredits({ spriteSets: [], maps: [], ...project } as unknown as CreditedProject, {
    maps: [],
    sheet: () => ({}),
    ...loaded,
  }).map(({ id, name }) => (id === 'own-pictures' ? `own: ${name}` : id))

const SHEETS = ['meadow', 'plum', 'granny'].map((id) => ({ id, category: 'theirs' }))

export default async () => {
  await describe('the credits the player reads', async () => {
    const credits = [cc0('meadow-pack'), cc0('plum-figure'), cc0('granny-figure'), { ...cc0('song'), role: 'music' }]
    const project = { credits, spriteSets: SHEETS, entityLibrary: [wears('enemy', 'plum')], maps: [{ id: 'm' }] }

    await it('name who drew what the game draws with, and nobody it does not', async () => {
      expect(shown(project, { maps: [painted('m', 'meadow')] })).toStrictEqual(['meadow-pack', 'plum-figure', 'song'])
    })

    await it('name who drew a picture that only a scene shows', async () => {
      const sign = { id: 's', type: 'show-sign', target: 'this', sign: 'own', spriteSetId: 'granny', spriteId: 0 }
      const withScene = { ...project, routines: [{ id: 'hello', name: 'Hello', actions: [sign] }] }
      expect(shown(withScene, { maps: [painted('m', 'meadow')] })).toContain('granny-figure')
    })

    await it('name who drew the ground of a map that is not loaded yet', async () => {
      const sheet = (id: string) => ({ kind: id === 'meadow' ? ('tileset' as const) : ('character' as const) })
      expect(shown(project, { sheet })).toStrictEqual(['meadow-pack', 'plum-figure', 'song'])
    })

    await it('name everybody whose licence asks for it, and who wrote none down', async () => {
      const asks = { ...cc0('granny-figure'), license: 'CC BY 4.0' }
      const silent = { ...cc0('plum-figure'), license: undefined }
      expect(shown({ credits: [asks, silent], spriteSets: SHEETS })).toStrictEqual(['granny-figure', 'plum-figure'])
    })

    await it('name the author for a drawing of their own, once, and only where the game has a name', async () => {
      const own = { credits: [cc0('x')], spriteSets: [{ id: 'dragon' }], entityLibrary: [wears('enemy', 'dragon')] }
      expect(shown({ ...own, properties: { author: ' Mia ' } })).toStrictEqual(['own: Mia', 'x'])
      expect(shown({ ...own, properties: { author: '' } })).toStrictEqual(['x'])
      expect(shown({ ...own, entityLibrary: [], properties: { author: 'Mia' } })).toStrictEqual(['x'])
      const named = { ...cc0('me'), name: 'Pictures by Mia' }
      expect(shown({ ...own, credits: [named], properties: { author: 'Mia' } })).toStrictEqual(['me'])
      const bought = { sheet: () => ({ properties: { author: 'Somebody' } }) }
      expect(shown({ ...own, properties: { author: 'Mia' } }, bought)).toStrictEqual(['x'])
    })

    await it('know the sheet of every picture that comes with the app', async () => {
      const refs = packs.map(({ id }) => ({ id, category: 'theirs' }))
      expect(shown({ credits: packs.map(({ credit }) => credit as CreditEntry), spriteSets: refs })).toStrictEqual([])
      const art = blankStarter.credits.filter(({ role }) => role === 'art')
      expect(shown({ credits: art, spriteSets: blankStarter.spriteSets })).toStrictEqual([])
    })
  })
}
