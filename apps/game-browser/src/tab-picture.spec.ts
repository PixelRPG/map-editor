import { describe, expect, it } from '@gjsify/unit'
import { fitInTab, heroSprite, type PicturedEngine } from './tab-picture.ts'

const SPRITES = ['up', 'down']
const HERO = { id: 'mia', name: 'Mia', components: [{ type: 'visual', spriteSetId: 'people', spriteId: 0 }] }

function game(data: object, characterAnimations?: object[]) {
  const people = { sprites: SPRITES, data: { characterAnimations } }
  return {
    gameProjectResource: { data, spriteSets: new Map([['people', people]]) },
  } as unknown as PicturedEngine
}

export default async () => {
  await describe('the picture in the tab', async () => {
    const project = { playerActorId: 'mia', entityLibrary: [HERO] }

    await it('is the hero standing, facing the player', async () => {
      const idle = [{ id: 'idle-down', frames: [{ spriteId: 1, duration: 200 }] }]
      expect(heroSprite(game(project, idle)) as unknown).toBe('down')
    })

    await it('is their first picture where the sheet has only pictures', async () => {
      expect(heroSprite(game(project)) as unknown).toBe('up')
    })

    await it('stays the one of the page without a hero or their sheet', async () => {
      const lost = { ...HERO, components: [{ type: 'visual', spriteSetId: 'gone' }] }
      expect(heroSprite(game({ entityLibrary: [HERO] }))).toBe(null)
      expect(heroSprite(game({ ...project, entityLibrary: [lost] }))).toBe(null)
      expect(heroSprite({ gameProjectResource: null })).toBe(null)
    })

    await it('is in the middle, in whole pixels where it is small', async () => {
      expect(fitInTab(16, 24)).toStrictEqual({ x: 16, y: 8, width: 32, height: 48 })
      expect(fitInTab(128, 64)).toStrictEqual({ x: 0, y: 16, width: 64, height: 32 })
    })
  })
}
