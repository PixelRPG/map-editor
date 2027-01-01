import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { isCharacterEntity, itemPicture, type SpriteRef } from '@pixelrpg/engine'
import { GdkSpriteSetResource, itemPictureImage, loadPictureSheet, MapPreview, SheetThumbnail } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import {
  DELETED_PAGES,
  type DeletedPage,
  deletedOn,
  deletedPartName,
  isDeletedPage,
} from '../services/deleted-pages.ts'
import { thingIcon } from '../services/entity-visuals.ts'
import { type DeletedMap, type DeletedPart, type DeletedSheet, partId } from '../services/deleted-parts.ts'
import { isWhole } from '../services/map-comes-back.ts'
import { bringPartBack, isAllBack } from '../services/part-comes-back.ts'
import type { ProjectStore } from '../services/project-store.ts'
import { bringItsSheetsBack } from '../services/sheet-comes-back.ts'
import { notMendedWords, notReturnedWords, presentDeleted, tellWhatIsMissing } from './deleted-parts-dialog.ts'
import { DELETED_TITLES } from './deleted-row.ts'
import { pictureOf } from './objects/object-gallery.ts'

const MAP_PX = 64
const PICTURE_PX = 48

/** The window's side: what the pages of the app do with it. */
export interface DeletedPagesHost {
  /** Show the row on `pages`, and on no other. */
  showDeleted(pages: ReadonlySet<DeletedPage>): void
  say(text: string): void
  showMap(id: string): void
  showEntity(id: string): void
  showSheet(id: string): void
}

/** What was deleted from the open game: the row on each page, its dialog and the way back. */
export class DeletedPages {
  constructor(
    private readonly window: Gtk.Widget,
    private readonly store: ProjectStore,
    private readonly host: DeletedPagesHost,
  ) {}

  refresh(): void {
    this.host.showDeleted(new Set(DELETED_PAGES.filter((page) => deletedOn(this.store, page).length > 0)))
  }

  /** `win.deleted`. */
  present(page: string): void {
    if (!isDeletedPage(page)) return
    const entries = deletedOn(this.store, page).map((part) => ({
      name: deletedPartName(part, this.store),
      deletedAt: part.deletedAt,
      picture: this._pictureOf(part),
      bringBack: () => void this._bringBack(part),
    }))
    if (entries.length > 0) presentDeleted(this.window, DELETED_TITLES[page](), entries)
  }

  private async _bringBack(part: DeletedPart): Promise<void> {
    if (part.kind === 'sheet') return this._bringSheetBack(part)
    // First, or the tiles and pictures of it could not come along.
    if (!(await bringItsSheetsBack(this.store, part))) return
    if (part.kind === 'map') this._bringMapBack(part)
    else this._bringEntryBack(part)
  }

  private async _bringSheetBack(part: DeletedSheet): Promise<void> {
    const { resource } = this.store
    const id = await this.store.comingSheets.bringBack(part.sheet.id)
    if (id === null || this.store.resource !== resource) return
    this.host.showSheet(id)
    this._tell(deletedPartName(part, this.store), [])
  }

  private _bringMapBack(map: DeletedMap): void {
    const { id } = map.reference
    const missing = this.store.maps.bringMapBack(id)
    if (!missing) return
    this.host.showMap(id)
    this._tell(deletedPartName(map, this.store), isWhole(missing) ? [] : notMendedWords(missing))
  }

  private _bringEntryBack(part: Exclude<DeletedPart, DeletedMap | DeletedSheet>): void {
    const name = deletedPartName(part, this.store)
    const back = bringPartBack(this.store, part.kind, partId(part))
    if (!back) return
    if (part.kind === 'entity') this.host.showEntity(back.id)
    this._tell(name, isAllBack(back.missing) ? [] : notReturnedWords(back.missing))
  }

  private _tell(name: string, missing: readonly string[]): void {
    if (missing.length === 0) this.host.say(_('“%s” is back').replace('%s', () => name))
    else tellWhatIsMissing(this.window, name, missing)
  }

  private _pictureOf(part: DeletedPart): Gtk.Widget | null {
    if (part.kind === 'map') return this._mapPicture(part)
    if (part.kind === 'sheet') return this._sheetPicture(part)
    if (part.kind === 'item') {
      const picture = itemPicture(part.item, this.store.entities())
      return picture ? this._spritePicture(picture) : null
    }
    if (part.kind !== 'entity') return null
    const picture = pictureOf(part.entity)
    if (picture) return this._spritePicture(picture)
    const icon = isCharacterEntity(part.entity) ? 'avatar-default-symbolic' : thingIcon(part.entity)
    return new Gtk.Image({
      iconName: icon,
      pixelSize: PICTURE_PX / 2,
      widthRequest: PICTURE_PX,
    })
  }

  private _spritePicture(
    picture: SpriteRef,
    sheet = (id: string) => loadPictureSheet(this.store.resource?.spriteSets.get(id)),
  ): Gtk.Image {
    const image = itemPictureImage(picture, sheet)
    image.set_pixel_size(PICTURE_PX)
    image.set_margin_top(6)
    image.set_margin_bottom(6)
    return image
  }

  /** A figure stands as in the Library; the strip with all its steps would be a thin line here. */
  private _sheetPicture({ sheet }: DeletedSheet): Gtk.Widget | null {
    const picture = this.store.deletedSheets.pictureOf(sheet.id)
    if (!picture) return null
    try {
      const texture = Gdk.Texture.new_from_bytes(new GLib.Bytes(picture))
      if (sheet.kind === 'character') {
        const animations = sheet.characterAnimations
        const standing = animations?.find(({ id }) => id === 'idle-down') ?? animations?.[0]
        const figure = { spriteSetId: sheet.id, spriteId: standing?.frames[0]?.spriteId ?? 0 }
        const image = this._spritePicture(figure, async () => GdkSpriteSetResource.fromTexture(sheet, texture))
        image.set_size_request(MAP_PX, -1)
        return image
      }
      const thumbnail = new SheetThumbnail({ width: MAP_PX, height: PICTURE_PX })
      thumbnail.set_margin_top(6)
      thumbnail.set_margin_bottom(6)
      thumbnail.setSheet(texture)
      return thumbnail
    } catch (error) {
      console.warn('[DeletedPages] Could not show a deleted sheet:', error)
      return null
    }
  }

  private _mapPicture({ mapData }: DeletedMap): Gtk.Widget | null {
    const project = this.store.resource
    if (!project) return null
    const preview = new MapPreview()
    void preview.setFromMap(project, mapData)
    return new Adw.Bin({
      widthRequest: MAP_PX,
      heightRequest: MAP_PX,
      valign: Gtk.Align.CENTER,
      marginTop: 6,
      marginBottom: 6,
      child: preview,
    })
  }
}
