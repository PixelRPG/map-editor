import { gettext as _ } from 'gettext'
import { type EntityDefinition, type GameProjectData, isCharacterEntity } from '@pixelrpg/engine'
import {
  cellOfSprite,
  type ComponentRefOptions,
  loadPictureSheet,
  readSheetAlpha,
  type SheetAlpha,
  sheetGridOf,
} from '@pixelrpg/gjs'
import type { ObjectsView } from '../widgets/objects-view.ts'
import { withCastMembership } from './cast-membership.ts'
import {
  captureEntityDeletion,
  deletedEntityLabel,
  type EntityDeleteHost,
  entityDeletionOffer,
} from './entity-deletion.ts'
import { type OfferedTemplate, offeredTemplates } from './entity-templates.ts'
import type { FightingHost } from './hero-kit.ts'
import { withChosenItemPicture } from './item-picture.ts'
import { createThing, KEY_PICTURE, makesKey, type NewThingChoices, thingPicture } from './new-thing.ts'
import { bringPack, type BroughtPack, packToBring, withoutBlankPictures } from './thing-pictures.ts'
import type { ProjectStore } from './project-store.ts'
import { itemChoices } from './project-store-entities.ts'
import { loadStarterPacks, type StarterPackEntry } from './starter-pack-catalog.ts'
import type { StarterPack } from './starter-packs.ts'
import type { UndoOffer } from './undo-toasts.ts'

/** Says what creating a thing changed besides the library. */
export interface NewThingHost {
  /** A game system was switched on for the new thing; `undo` takes both back. */
  reportSystemTurnedOn(label: string, offer: UndoOffer): void
  /** A gate was made with a key of its own, which wants a place on the map too; `undo` takes both back. */
  reportGateMade(gateId: string, keyThingId: string, offer: UndoOffer): void
  /** The sheet called `name` came along with a new thing; `undo` takes both back. */
  reportPictureBrought(name: string, offer: UndoOffer): void
  /** The thing is there, but the sheet its picture is on could not be copied. */
  reportPictureFailed(): void
  /** An Undo left the sheet called `name` in the project, because something else is drawn with it. */
  reportPictureStays(name: string): void
}

/**
 * The **Objects lens** — the GENERAL view over the {@link ProjectStore}'s
 * `entityLibrary`: it lists EVERY entity definition (world objects AND
 * `character`-template cast members), edited raw through the generated
 * component inspector. The Cast view is a specialised friendly lens over
 * the character subset of the same library.
 *
 * Every mutation routes through the store — the single persist +
 * collab-broadcast pipeline; this controller holds no project/session
 * reference of its own. Store changes (the Cast lens's edits, inbound
 * peer ops) flow back via the typed `entity-library-changed` event, so
 * this view re-hydrates automatically.
 */
export class ObjectsController {
  constructor(
    public readonly view: ObjectsView,
    private readonly store: ProjectStore,
    private readonly host: EntityDeleteHost & NewThingHost & FightingHost,
  ) {
    view.connect('object-changed', (_v: ObjectsView, json: string) => this._onObjectChanged(json))
    view.connect(
      'object-create-requested',
      (_v: ObjectsView, templateId: string, name: string, behaviour: string, itemId: string, figure: string) =>
        this.createFromTemplate(templateId, {
          name: name || undefined,
          behaviour: behaviour || undefined,
          itemId: itemId || undefined,
          figure: figure || undefined,
        }),
    )
    view.connect('object-delete-requested', (_v: ObjectsView, id: string) => this._deleteObject(id))
    view.connect('object-rename-requested', (_v: ObjectsView, id: string, name: string) => this._renameObject(id, name))
    view.connect('object-cast-toggle-requested', (_v: ObjectsView, id: string, isCast: boolean) =>
      this._setCastMember(id, isCast),
    )
    store.on('project-changed', () => this.refresh())
    store.on('languages-changed', () => this.refresh())
    store.on('flags-changed', () => this.refresh())
    store.on('items-changed', () => this.refresh())
    store.on('routines-changed', () => this.refresh())
    store.on('game-systems-changed', () => this.refresh())
    store.on('sprite-sets-changed', () => {
      if (!store.data) return
      this.view.setRefOptions(this._refOptions())
      this.view.setTemplates(this._templates(store.data))
    })
    // The other lens (Cast) or a peer edited the shared entityLibrary —
    // re-hydrate. Our own edits skip this (the mutation paths below
    // refresh inline exactly where the old behaviour did).
    store.on('entity-library-changed', ({ source }) => {
      // Our own edit needs no refill, but it may have renamed a thing an open card shows.
      if (source !== 'objects') this.refresh(source === 'remote')
      else this.view.setRefOptions(this._refOptions())
    })
  }

  private _refOptions(): ComponentRefOptions {
    return {
      ...this.store.refOptions(),
      pictureSheet: (id) => loadPictureSheet(this.store.resource?.spriteSets.get(id)),
    }
  }

  /** Every entity definition in the project library (the general lens). */
  private _objects(): EntityDefinition[] {
    return this.store.entities()
  }

  /** Push the current object list + project-scoped ref options into the view. */
  refresh(byPeer = false): void {
    if (!this.store.data) {
      this.view.setObjects([])
      return
    }
    this.view.setRefOptions(this._refOptions())
    // The project's EFFECTIVE registry: a component whose game system is
    // off must not be offered in the Add menu even though the spec exists.
    this.view.setComponentRegistry(this.store.componentRegistry())
    this.view.setTemplates(this._templates(this.store.data))
    const { items = [], languages } = this.store.data
    this.view.setItems(
      itemChoices({ items, languages }),
      itemChoices({ items: items.filter((item) => item.kind === 'key'), languages }),
    )
    this.view.setObjects(this._objects(), byPeer)
  }

  /** A `data-changed` JSON payload from the components editor → upsert. */
  private _onObjectChanged(json: string): void {
    let entity: EntityDefinition
    try {
      entity = JSON.parse(json) as EntityDefinition
    } catch {
      return
    }
    const before = this.store.findEntity(entity.id)
    const project = this.store.data
    // Somebody removed it meanwhile: storing would bring it back.
    if (!before) return
    const stored = project ? withChosenItemPicture(before, entity, { project, packs: this._packs() }) : entity
    this.store.upsertEntity(stored, 'objects')
    // The page still shows the picture it sent.
    if (stored !== entity) this.refresh()
  }

  /**
   * Create a new object from a template id and land on its detail with
   * "Place on map" focused (§ 6.6). Public — driven by the view's "New
   * thing" dialog, the empty state's tiles AND the `win.new-object`
   * action.
   *
   * `choices` is what the dialog's second page settled on. It stays
   * optional: the one-tap paths (empty-state tile, action, MCP) never
   * ask, and then the thing is called after its template as it always was.
   *
   * In a project without the sheet its picture is on, that comes along first.
   */
  createFromTemplate(templateId: string, choices?: NewThingChoices): void {
    const data = this.store.data
    // A second tap while the sheet is copied is the same tap.
    if (!data || this._bringing) return
    this._bringing = true
    void this._createWithPictures(data, templateId, choices).finally(() => {
      this._bringing = false
    })
  }

  private _bringing = false

  private async _createWithPictures(
    data: GameProjectData,
    templateId: string,
    choices: NewThingChoices | undefined,
  ): Promise<void> {
    const entries = await this._drawnPacks()
    const isOffered = offeredTemplates(data).some(({ id }) => id === templateId)
    const wanted = !isOffered ? [] : makesKey(templateId, choices) ? [templateId, KEY_PICTURE] : [templateId]
    const brought: BroughtPack[] = []
    for (const kind of wanted) {
      if (this.store.data !== data) return
      const entry = packToBring(entries, data, kind, choices?.figure)
      const pack = entry && (await bringPack(this.store, entry))
      if (pack) brought.push(pack)
      else if (entry && this.store.data === data) this.host.reportPictureFailed()
    }
    if (this.store.data !== data) return
    const packs = entries.map(({ pack }) => pack)
    this._create(templateId, choices, packs, brought)
  }

  /** The packs with only the pictures there are, also in this project's copy of a sheet. */
  private async _drawnPacks(): Promise<StarterPackEntry[]> {
    const alphas = new Map<string, SheetAlpha>()
    for (const { pack } of loadStarterPacks()) {
      const set = this.store.resource?.spriteSets.get(pack.id)
      const texture = (await loadPictureSheet(set))?.imageTexture?.texture
      const alpha =
        set && texture && readSheetAlpha(texture, sheetGridOf(set.data, texture.get_width(), texture.get_height()))
      if (alpha) alphas.set(pack.id, alpha)
    }
    const cellOf = (packId: string, spriteId: number) => {
      const set = this.store.resource?.spriteSets.get(packId)
      return set ? cellOfSprite(set.data, spriteId) : null
    }
    return withoutBlankPictures(loadStarterPacks(), (packId, spriteId) => {
      const alpha = alphas.get(packId)
      const cell = cellOf(packId, spriteId)
      return alpha !== undefined && (cell === null || alpha.isBlank(cell))
    })
  }

  private _create(
    templateId: string,
    choices: NewThingChoices | undefined,
    packs: readonly StarterPack[],
    brought: readonly BroughtPack[],
  ): void {
    const created = createThing(this.store, packs, templateId, _, choices)
    if (!created) return
    this.refresh()
    this.view.focusNewObject(created.id)
    const offer: UndoOffer = {
      undo: () => {
        created.undo()
        for (const pack of brought) if (!pack.undo()) this.host.reportPictureStays(pack.name)
        this.refresh()
      },
      // Taking back a thing that stands on a map would leave one there that the library does not know.
      left: () => !this._isPlaced(created.id) && created.left(),
    }
    if (created.keyThingId) this.host.reportGateMade(created.id, created.keyThingId, offer)
    if (created.fighting) this.host.reportFighting(created.fighting, _('New enemy'), offer)
    else if (created.turnedOn) this.host.reportSystemTurnedOn(_(created.turnedOn.editor.label), offer)
    else if (brought[0] && !created.keyThingId) this.host.reportPictureBrought(brought[0].name, offer)
  }

  private _isPlaced(id: string): boolean {
    return this.store.mapDatas().some((map) => map.objectPlacements?.some(({ defId }) => defId === id))
  }

  private _packs(): StarterPack[] {
    return loadStarterPacks().map((entry) => entry.pack)
  }

  /** The chooser's templates, each with the picture a new thing would get. */
  private _templates(data: GameProjectData): OfferedTemplate[] {
    const packs = this._packs()
    return offeredTemplates(data).map((template) => {
      const picture = thingPicture(packs, data, template.id)
      return picture
        ? { ...template, picture: { spriteSetId: picture.spriteSetId, spriteId: picture.ids[0] } }
        : template
    })
  }

  private _renameObject(id: string, name: string): void {
    const existing = this._objects().find((e) => e.id === id)
    if (!existing) return
    this.store.upsertEntity({ ...existing, name }, 'objects')
    this.refresh()
  }

  /**
   * Flip an entity's Cast membership (public — driven by the
   * `win.toggle-object-cast` action / MCP; the in-view path is the
   * "Cast member" switch). No-op on an unknown id.
   */
  toggleCastMember(id: string): void {
    const existing = this._objects().find((e) => e.id === id)
    if (!existing) return
    this._setCastMember(id, !isCharacterEntity(existing))
  }

  /**
   * Promote / demote an entity into the friendly Cast roster by flipping
   * its `editorData.template` ↔ `'character'`. Promoting a world object
   * (e.g. an NPC made here) makes it show in the Cast view's character
   * inspector; demoting puts back what it was. Components are untouched —
   * only the editor classification changes, see {@link withCastMembership}. The store's
   * `entity-library-changed` event refreshes the Cast view.
   */
  private _setCastMember(id: string, isCast: boolean): void {
    const existing = this._objects().find((e) => e.id === id)
    if (!existing) return
    // Asked twice for the same must not overwrite what is remembered.
    if (isCharacterEntity(existing) === isCast) return
    this.store.upsertEntity(withCastMembership(existing, isCast), 'objects')
    this.refresh()
  }

  /**
   * Drop a library entry. Unconfirmed on purpose — the snapshot taken
   * first turns the toast's Undo into the way back (REDESIGN.md § 4.4).
   */
  private _deleteObject(id: string): void {
    const deletion = captureEntityDeletion(this.store.entities(), id, this.store.data?.playerActorId)
    if (!this.store.removeEntity(id, 'objects')) return
    this.refresh()
    if (!deletion) return
    this.host.reportEntityDeleted(
      deletedEntityLabel(deletion),
      entityDeletionOffer(this.store, 'objects', deletion, () => this.refresh()),
    )
  }
}
