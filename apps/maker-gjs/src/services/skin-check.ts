import {
  type DrawnSkin,
  type GameProjectResource,
  loadSkinPicture,
  paintBaseSkin,
  type ResolvedUiSkin,
  resolveUiSkin,
  type SkinPicture,
  type SkinPiece,
  textContrast,
  type UiPalette,
  type UiSkin,
} from '@pixelrpg/engine'

import { LETTERS, type Letters } from './look-page.model.ts'

/** Below this contrast text is hard to read (WCAG, level AA). */
const MIN_CONTRAST = 4.5
const CHECKED = ['text', 'dim', 'accent'] as const

/**
 * Whether a colour the project itself chose is too close to the centre of the
 * window that `picture` draws. A colour it left alone is not its mistake, and
 * the fix could not change it.
 */
export function hardToReadOn(picture: SkinPicture, skin: UiSkin | undefined): boolean {
  const resolved = resolveUiSkin(skin)
  return CHECKED.some(
    (key) =>
      skin?.palette?.[key] === resolved.palette[key] &&
      textContrast(picture, 'window', resolved.insets, resolved.palette[key]) < MIN_CONTRAST,
  )
}

/** What is written, or marked, in which colour on which piece. */
const WRITTEN: readonly [SkinPiece, keyof UiPalette][] = [
  ['window', 'text'],
  ['window', 'dim'],
  ['window', 'accent'],
  ['plate', 'text'],
  ['tab', 'shadow'],
  ['cursor', 'shadow'],
]

const readable = (picture: SkinPicture, insets: number, palette: UiPalette) =>
  WRITTEN.every(([piece, key]) => textContrast(picture, piece, insets, palette[key]) >= MIN_CONTRAST)

/**
 * Whether the letters can be read on everything `drawn` puts under them. If
 * not, `offer` is the set that can be, or `null` when neither can.
 */
export function lettersOn({ skin, picture }: DrawnSkin): { hard: boolean; offer: Letters | null } {
  if (readable(picture, skin.insets, skin.palette)) return { hard: false, offer: null }
  const offer = (['dark', 'light'] as const).find((letters) => readable(picture, skin.insets, LETTERS[letters]))
  return { hard: true, offer: offer ?? null }
}

/**
 * The skin a project's windows are drawn from, and whether its text reads on
 * it. A picture of the project's own has to be loaded for that: until then, and
 * when it cannot be used, the base picture is drawn, as in a run. `onLoaded` is
 * called when there is an answer.
 */
export class SkinCheck {
  private own: { path: string; picture: SkinPicture | 'loading' | 'unusable' } | null = null
  private last: { key: string; own: SkinPicture | null; drawn: DrawnSkin } | null = null

  constructor(private readonly onLoaded: () => void) {}

  hardToRead(resource: Pick<GameProjectResource, 'data' | 'resolvePath'>): boolean {
    const skin = resource.data.ui?.skin
    if (!skin?.palette) return false
    const { picture } = this.drawnSkin(resource)
    return !this.loading && hardToReadOn(picture, skin)
  }

  /** The same object for as long as the look is the same. */
  drawnSkin(resource: Pick<GameProjectResource, 'data' | 'resolvePath'>): DrawnSkin {
    const skin = resolveUiSkin(resource.data.ui?.skin)
    const own = this.ownPicture(skin, (path) => resource.resolvePath(path))
    const key = JSON.stringify(skin)
    if (this.last?.key !== key || this.last.own !== own) {
      this.last = { key, own, drawn: { skin, picture: own ?? paintBaseSkin(skin) } }
    }
    return this.last.drawn
  }

  /** Load the project's own picture again next time: its file may have changed. */
  forget(): void {
    this.own = null
  }

  private get loading(): boolean {
    return this.own?.picture === 'loading'
  }

  private ownPicture(skin: ResolvedUiSkin, resolvePath: (path: string) => string): SkinPicture | null {
    if (!skin.image) {
      this.own = null
      return null
    }
    const path = resolvePath(skin.image.path)
    if (this.own?.path !== path) void this.load(path)
    const picture = this.own?.picture
    return typeof picture === 'object' ? picture : null
  }

  private async load(path: string): Promise<void> {
    const own: SkinCheck['own'] = { path, picture: 'loading' }
    this.own = own
    own.picture = await loadSkinPicture(path).catch(() => 'unusable' as const)
    if (this.own === own) this.onLoaded()
  }
}

/** The answer of {@link SkinCheck.hardToRead} for whoever can wait for a picture of the project's own. */
export async function isHardToRead(resource: Pick<GameProjectResource, 'data' | 'resolvePath'>): Promise<boolean> {
  const skin = resource.data.ui?.skin
  if (!skin?.palette) return false
  const resolved = resolveUiSkin(skin)
  const own = resolved.image && (await loadSkinPicture(resource.resolvePath(resolved.image.path)).catch(() => null))
  return hardToReadOn(own || paintBaseSkin(resolved), skin)
}
