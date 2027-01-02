import type { CharacterDefinition } from '@pixelrpg/engine'
import {
  CharacterPreview,
  type GalleryCardItem,
  type GdkSpriteSetResource,
  SheetThumbnail,
  type SpriteSetChoice,
} from '@pixelrpg/gjs'
import { gettext as _, ngettext } from 'gettext'

import { coverOfDrawn } from '../../services/drawn-cover.ts'
import { isOwnPieces } from '../../services/drawn-sheets.ts'
import { isBuiltInSpriteSet } from '../../services/tiles-view-model.ts'

/**
 * Card models + preview widgets for the Sheets galleries. Split from the
 * view so the widget class only decides WHICH card to show, not how one
 * reads.
 */

/** So wide that two cards stand side by side on a phone of 360 px. */
const SHEET_PREVIEW = { width: 130, height: 104 }
/** A figure is known at this size; twice as many of them are in sight. */
const FIGURE_PREVIEW_PX = 104

/** What a tileset card states about its sprite-set. */
export interface TilesetCardFacts {
  id: string
  name: string
  spriteCount: number
  /** For what somebody drew: how many drawings that are, in place of tiles. */
  drawings?: number
  spriteWidth: number
  spriteHeight: number
  mapUsers: number
}

export function tileCountLabel(count: number): string {
  return ngettext('%d tile', '%d tiles', count).replace('%d', String(count))
}

function drawingCountLabel(count: number): string {
  return ngettext('%d picture', '%d pictures', count).replace('%d', String(count))
}

export function animationCountLabel(count: number): string {
  return ngettext('%d animation', '%d animations', count).replace('%d', String(count))
}

/** The card's usage line — the sort key of the "Usage" order, so it stays on the card. */
export function mapUsageLabel(mapUsers: number): string {
  if (mapUsers === 0) return _('Not used by any map')
  return ngettext('Used by %d map', 'Used by %d maps', mapUsers).replace('%d', String(mapUsers))
}

/**
 * Card model for one tileset: sprite count and tile size on the
 * subtitle line, map usage on a line of its own (the three together
 * outgrow a card's width and got cut off), and edit affordances only
 * for project sets — built-ins have no files and can be neither renamed
 * nor removed. No badge: the tile size is already on the subtitle.
 */
export function buildTilesetCard(facts: TilesetCardFacts): GalleryCardItem {
  const { drawings } = facts
  const parts = [drawings === undefined ? tileCountLabel(facts.spriteCount) : drawingCountLabel(drawings)]
  // The drawings are of more than one size.
  if (drawings === undefined && facts.spriteWidth && facts.spriteHeight)
    parts.push(`${facts.spriteWidth}×${facts.spriteHeight}`)
  const editable = !isBuiltInSpriteSet(facts.id)
  return {
    id: facts.id,
    title: facts.name,
    subtitle: parts.join(' · '),
    detail: mapUsageLabel(facts.mapUsers),
    fallbackIcon: 'view-grid-symbolic',
    deletable: editable,
    // Translators: in the menu of the card with all the pictures somebody drew.
    ...(drawings !== undefined && { deleteLabel: _('Delete all pictures') }),
    // The large drawings have no name of their own here.
    renamable: editable && !isOwnPieces(facts.id),
  }
}

/**
 * The tileset's own sheet, whole and scaled to fit the card (§ 4.4) —
 * the recognisable mosaic, where a single tile is often an empty eraser
 * cell and a cropped corner said nothing about the rest of the file.
 * Of what somebody drew it is the last picture: the sheet is mostly empty.
 * `null` when there is no image to show, so the card falls back to its
 * symbolic icon instead of a blank square.
 */
export function buildTilesetPreview(id: string, spriteSet: GdkSpriteSetResource | null): SheetThumbnail | null {
  const texture = spriteSet?.imageTexture?.texture
  if (!texture) return null
  const thumb = new SheetThumbnail(SHEET_PREVIEW)
  thumb.setSheet(texture, coverOfDrawn(id, spriteSet.data))
  return thumb
}

/** Card model for one appearance sheet: animation count as subtitle. */
export function buildAppearanceCard(sheet: SpriteSetChoice, animationCount: number): GalleryCardItem {
  return {
    id: sheet.id,
    title: sheet.name,
    subtitle: animationCountLabel(animationCount),
    fallbackIcon: 'image-x-generic-symbolic',
    deletable: true,
  }
}

/** Showcase preview for an appearance card (a synthetic character bound to the sheet). */
export function buildAppearancePreview(
  character: CharacterDefinition | null,
  spriteSet: GdkSpriteSetResource | null,
): CharacterPreview | null {
  if (!character) return null
  const preview = new CharacterPreview()
  preview.showControls = false
  preview.autoCycle = true
  preview.frameSize = FIGURE_PREVIEW_PX
  preview.highlighted = false
  preview.setCharacter(character, spriteSet)
  return preview
}
