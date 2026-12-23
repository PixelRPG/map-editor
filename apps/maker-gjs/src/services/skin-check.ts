import {
  type GameProjectResource,
  loadSkinPicture,
  paintBaseSkin,
  type ResolvedUiSkin,
  resolveUiSkin,
  type SkinPicture,
  textContrast,
  type UiSkin,
} from '@pixelrpg/engine'

import type { ProjectStore } from './project-store.ts'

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

/**
 * Measures the project's text colours on the picture its windows are drawn
 * from. A project's own picture has to be loaded for that: until then nothing
 * is said, and `onLoaded` is called when there is an answer. One that cannot be
 * used is not drawn either, so the base picture counts.
 */
export class SkinCheck {
  private own: { path: string; picture: SkinPicture | 'loading' | 'unusable' } | null = null

  constructor(private readonly onLoaded: () => void) {}

  hardToRead(resource: Pick<GameProjectResource, 'data' | 'resolvePath'>): boolean {
    const skin = resource.data.ui?.skin
    if (!skin?.palette) return false
    const picture = this.drawn(resolveUiSkin(skin), (path) => resource.resolvePath(path))
    return picture !== null && hardToReadOn(picture, skin)
  }

  /** Load the project's own picture again next time: its file may have changed. */
  forget(): void {
    this.own = null
  }

  private drawn(skin: ResolvedUiSkin, resolvePath: (path: string) => string): SkinPicture | null {
    if (!skin.image) return paintBaseSkin(skin)
    const path = resolvePath(skin.image.path)
    if (this.own?.path !== path) void this.load(path)
    const picture = this.own?.picture
    if (picture === 'unusable') return paintBaseSkin(skin)
    return picture && picture !== 'loading' ? picture : null
  }

  private async load(path: string): Promise<void> {
    const own: SkinCheck['own'] = { path, picture: 'loading' }
    this.own = own
    own.picture = await loadSkinPicture(path).catch(() => 'unusable' as const)
    if (this.own === own) this.onLoaded()
  }
}

/** Drop the project's own text colours; Undo writes the skin back as it was. */
export function useDefaultColours(
  store: Pick<ProjectStore, 'data' | 'setUi'>,
  host: { reportDefaultColours(undo: () => void): void },
): void {
  const before = store.data?.ui?.skin
  if (!before) return
  const { palette: _palette, ...skin } = before
  if (!store.setUi({ section: 'skin', value: skin })) return
  host.reportDefaultColours(() => {
    store.setUi({ section: 'skin', value: before })
  })
}
