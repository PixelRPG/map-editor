import { type Engine, resolvePlayerCharacter } from '@pixelrpg/engine'
import type { Sprite } from 'excalibur'

/** The sides of the picture in pixels, enough for a tab on a sharp screen. */
const SIDE = 64

export type PicturedEngine = Pick<Engine, 'gameProjectResource'>

/** The hero as they stand, facing the player; `null` for a game without one, or without their sheet. */
export function heroSprite({ gameProjectResource: project }: PicturedEngine): Sprite | null {
  const hero = resolvePlayerCharacter(project?.data)
  const sheet = hero && project?.spriteSets.get(hero.spriteSetId)
  if (!sheet) return null
  const standing = sheet.data?.characterAnimations?.find(({ id }) => id === hero.defaultAnimation)
  return sheet.sprites[standing?.frames[0]?.spriteId ?? 0] ?? null
}

/** Where a picture of that size lies in the middle of the square, as large as whole pixels let it be. */
export function fitInTab(width: number, height: number): { x: number; y: number; width: number; height: number } {
  const most = SIDE / Math.max(width, height)
  const scale = most >= 1 ? Math.floor(most) : most
  const [w, h] = [width * scale, height * scale]
  return { x: (SIDE - w) / 2, y: (SIDE - h) / 2, width: w, height: h }
}

/** Draw the hero once for the tab and the bookmark. Without one the page keeps its own picture. */
export function showHeroInTab(engine: PicturedEngine, page: Document): void {
  const sprite = heroSprite(engine)
  const link = page.querySelector<HTMLLinkElement>('link[rel="icon"]')
  const canvas = page.createElement('canvas')
  canvas.width = canvas.height = SIDE
  const pen = canvas.getContext('2d')
  if (!sprite || !link || !pen) return
  const { x, y, width, height } = sprite.sourceView
  const at = fitInTab(width, height)
  pen.imageSmoothingEnabled = false
  pen.drawImage(sprite.image.image, x, y, width, height, at.x, at.y, at.width, at.height)
  try {
    // The browser refuses this for a picture of another address. A game without its picture in the tab is still a game.
    link.href = canvas.toDataURL()
    link.type = 'image/png'
  } catch (error) {
    console.warn('[game-browser] no picture for the tab:', error)
  }
}
