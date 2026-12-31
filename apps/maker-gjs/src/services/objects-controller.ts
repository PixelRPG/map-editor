import type Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'
import {
  type EntityDefinition,
  type GameProjectData,
  isCharacterEntity,
  renamedThing,
  resolvePlayerCharacter,
} from '@pixelrpg/engine'
import {
  cellOfSprite,
  type ComponentRefOptions,
  firstSpriteId,
  type Picture,
  pictureForName,
  pictureWords,
  readSheetAlpha,
  type SheetAlpha,
  sheetGridOf,
  type SpriteSetImportResult,
} from '@pixelrpg/gjs'
import { type AskForLock, presentLockDialog } from '../widgets/objects/lock-dialog.ts'
import type { NewThingAnswers } from '../widgets/objects/new-thing-dialog.ts'
import type { ObjectsView } from '../widgets/objects-view.ts'
import { withCastMembership } from './cast-membership.ts'
import { deleteEntity, type EntityDeleteHost } from './entity-deletion.ts'
import {
  GATE_OPEN_FLAG,
  LOCK_TEMPLATE_ID,
  type OfferedTemplate,
  offeredTemplates,
  SWITCH_TEMPLATE_ID,
} from './entity-templates.ts'
import type { FightingHost } from './hero-kit.ts'
import { hasSameLook, itemLikeThing, withChosenItemPicture } from './item-picture.ts'
import {
  createThing,
  freeKey,
  gateActions,
  KEY_PICTURE,
  makeKey,
  makesKey,
  makesSwitch,
  makeSwitch,
  type NewThingChoices,
  type ThingPicture,
  thingPicture,
  openFlag,
  switchActions,
  switchToPlace,
  thingToHide,
} from './new-thing.ts'
import { offerRemovedPart, offerEditBack, type PartRemovalHost } from './part-removal.ts'
import { bringPack, type BroughtPack, packToBring, withoutBlankPictures } from './thing-pictures.ts'
import { NEW_SWITCH, switchesIn, switchFlagOf, switchValue } from './openers.ts'
import { pictureOptions } from './picture-options.ts'
import { type ManyChangedHost, manyActions } from './many-at-once.ts'
import type { ProjectStore } from './project-store.ts'
import { itemChoices } from './project-store-entities.ts'
import { searchedPicture, searchedPictures } from './starter-names.ts'
import { loadStarterPacks, type StarterPackEntry } from './starter-pack-catalog.ts'
import type { StarterPack } from './starter-packs.ts'
import type { UndoOffer } from './undo-toasts.ts'
import { renamedFrom, type RenameHost } from './same-name.ts'
import { sheetNow } from './sheet-now.ts'
import { whenCalm } from './when-calm.ts'

/** What opens a new gate. */
export interface GateKey {
  readonly name: string
  /** It was made along with the gate. */
  readonly isNew: boolean
  /** It is no key but a switch, which stands somewhere. */
  readonly isSwitch: boolean
  /** The thing that gives it and wants a place on a map too, if there is one. */
  readonly thingId: string | null
}

/** Says what creating a thing changed besides the library. */
export interface NewThingHost {
  /** The thing is in the library: go on with it where it was asked for, before anything else is said about it. */
  showNewThing(id: string): void
  /** A game system was switched on for the new thing; `undo` takes both back. */
  reportSystemTurnedOn(label: string, offer: UndoOffer): void
  /** A gate was made, and perhaps its key; `undo` takes back what was made. */
  reportGateMade(gateId: string, key: GateKey, offer: UndoOffer): void
  /** A door in the library now asks for an item; what gives it may still have to be put somewhere. */
  reportDoorLocked(doorId: string, key: GateKey): void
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
    private readonly host: EntityDeleteHost &
      ManyChangedHost &
      RenameHost &
      PartRemovalHost & { readonly newThings: NewThingHost & FightingHost },
  ) {
    view.connect('object-changed', (_v: ObjectsView, json: string) => this._onObjectChanged(json))
    view.connect('object-create-requested', (_v: ObjectsView, templateId: string, answers: NewThingAnswers | null) =>
      this.createFromTemplate(templateId, answers ?? undefined),
    )
    view.connect('object-delete-requested', (_v: ObjectsView, id: string) => this._deleteObject(id))
    view.connect('object-rename-requested', (_v: ObjectsView, id: string, name: string) => this._renameObject(id, name))
    view.connect('object-cast-toggle-requested', (_v: ObjectsView, id: string, isCast: boolean) =>
      this._setCastMember(id, isCast),
    )
    view.pictureForName = (name) => this._pictureForName(name)
    view.heroLook = () => resolvePlayerCharacter(this.store.data)?.spriteSetId ?? null
    view.several.actions = manyActions(store, host, 'objects', () => this.refresh())
    store.on('project-changed', () => this.refresh())
    store.on('languages-changed', () => this.refresh())
    store.on('items-changed', () => this.refresh())
    store.on('game-systems-changed', () => this.refresh())
    store.on(
      'picture-changed',
      whenCalm(() => this.refresh(true)),
    )
    store.on('sprite-sets-changed', () => {
      if (!store.data) return
      this.view.setTemplates(this._templates(store.data))
    })
    // The other lens (Cast) or a peer edited the shared entityLibrary —
    // re-hydrate. Our own edits skip this (the mutation paths below
    // refresh inline exactly where the old behaviour did).
    store.on('entity-library-changed', ({ source }) => {
      // Our own edit needs no refill.
      if (source !== 'objects') this.refresh(source === 'remote')
    })
    store.onChoicesChanged(() => {
      if (store.data) this.view.setRefOptions(this._refOptions())
    })
  }

  /** The picture of this game that fits an item called `name`. */
  private _pictureForName(name: string): Picture | null {
    const sets = [...(this.store.resource?.spriteSets ?? [])]
    return pictureForName(
      sets.map(([id, set]) => ({ id, data: searchedPictures(set) })),
      name,
      pictureWords,
    )
  }

  private _refOptions(): ComponentRefOptions {
    return {
      ...this.store.refOptions(),
      ...pictureOptions(this.store),
      onEditToUndo: (talk) => offerEditBack(this.store, this.host, 'objects', talk, () => this.refresh()),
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
    const { items = [], languages, entityLibrary } = this.store.data
    this.view.setItems({
      items: itemChoices({ items, languages, entityLibrary }),
      switches: switchesIn(this.store.entities(), this.store.flags()),
      freeKey: freeKey(this.store.data, this.store.mapDatas(), this._packs()),
    })
    this.view.setObjects(this._objects(), byPeer, this._shown !== this.store.data)
    this._shown = this.store.data
  }

  /** The project whose things the view shows. */
  private _shown: GameProjectData | null = null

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
    const context = project && { project, packs: this._packs() }
    const stored = context ? withChosenItemPicture(before, entity, context) : entity
    this.store.upsertEntity(stored, 'objects')
    const item = context && itemLikeThing(before, stored, this.store.entities(), context)
    if (item) this.store.upsertItem(item)
    offerRemovedPart(this.store, this.host, 'objects', before, () => this.refresh())
    // The page still shows the picture it sent, and the list the one from before.
    if (stored !== entity || !hasSameLook(before, stored)) this.refresh()
  }

  /**
   * Create a new object from a template id; the host goes on with it: on
   * a map it is in the hand, elsewhere its detail opens with "Place on
   * map" focused (§ 6.6). Public — driven by the view's "New thing"
   * dialog, the empty state's tiles AND the `win.new-object` action.
   *
   * `answers` is what the dialog's second page settled on. It stays
   * optional: the one-tap paths (empty-state tile, action, MCP) never
   * ask, and then the thing is called after its template as it always was.
   *
   * In a project without the sheet its picture is on, that comes along first.
   */
  createFromTemplate(templateId: string, answers?: NewThingAnswers): void {
    const data = this.store.data
    // A second tap while the sheet is copied is the same tap.
    if (!data || this._bringing) return
    this._bringing = true
    void this._createWithPictures(data, templateId, answers).finally(() => {
      this._bringing = false
    })
  }

  private _bringing = false

  private async _createWithPictures(
    data: GameProjectData,
    templateId: string,
    { ownPicture, ...answers }: NewThingAnswers = {},
  ): Promise<void> {
    const entries = this._drawnPacks()
    const isOffered = offeredTemplates(data).some(({ id }) => id === templateId)
    const brought: BroughtPack[] = []
    const own = isOffered && ownPicture ? await this._bringOwn(ownPicture) : null
    if (own) brought.push(own)
    const choices: NewThingChoices = {
      ...answers,
      ...(own ? { picture: own.picture } : {}),
    }
    const wanted = [
      ...(isOffered && !choices.picture ? [templateId] : []),
      ...(isOffered && makesKey(templateId, answers) ? [KEY_PICTURE] : []),
      ...(isOffered && makesSwitch(templateId, answers) ? [SWITCH_TEMPLATE_ID] : []),
    ]
    for (const kind of wanted) {
      if (this.store.data !== data) return
      const entry = packToBring(entries, data, kind, choices.figure)
      const pack = entry && (await bringPack(this.store, entry))
      if (pack) brought.push(pack)
      else if (entry && this.store.data === data) this.host.newThings.reportPictureFailed()
    }
    if (this.store.data !== data) return
    const packs = entries.map(({ pack }) => pack)
    this._create(templateId, choices, packs, brought)
  }

  /** Put the picture somebody chose for a new thing into the project; without it the thing gets a usual one. */
  private async _bringOwn(chosen: SpriteSetImportResult): Promise<(BroughtPack & { picture: ThingPicture }) | null> {
    const data = this.store.data
    const added = await this.store.importSpriteSet(chosen, { quiet: true })
    if (!added) {
      if (this.store.data === data) this.host.newThings.reportPictureFailed()
      return null
    }
    return {
      isOwn: true,
      name: added.name,
      picture: { spriteSetId: added.id, ids: [firstSpriteId(chosen.data)] },
      undo: () => this.store.deleteSpriteSet(added.id, { isUndo: true }) !== null,
    }
  }

  /** The packs with only the pictures there are, also in this project's copy of a sheet. */
  private _drawnPacks(): StarterPackEntry[] {
    const alphas = new Map<string, SheetAlpha>()
    for (const { pack } of loadStarterPacks()) {
      const set = this.store.resource?.spriteSets.get(pack.id)
      const texture = sheetNow(this.store, pack.id)?.imageTexture?.texture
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
    const created = createThing(this.store, packs, templateId, _, {
      ...choices,
      tagsOf: (picture) => searchedPicture(this.store.resource, picture)?.tags ?? [],
    })
    if (!created) return
    this.refresh()
    this.host.newThings.showNewThing(created.id)
    const offer: UndoOffer = {
      undo: () => {
        created.undo()
        for (const pack of brought) if (!pack.undo()) this.host.newThings.reportPictureStays(pack.name)
        this.refresh()
      },
      // Taking back a thing that stands on a map would leave one there that the library does not know.
      left: () => !this._isPlaced(created.id) && created.left(),
    }
    const { itemId, switchFlag } = (templateId === LOCK_TEMPLATE_ID && choices) || {}
    const gateKey = this._gateKey(created.keyThingId, switchFlag === undefined ? itemId : switchValue(switchFlag))
    if (gateKey) this.host.newThings.reportGateMade(created.id, gateKey, offer)
    if (created.fighting) this.host.newThings.reportFighting(created.fighting, _('New enemy'), offer)
    else if (created.turnedOn) this.host.newThings.reportSystemTurnedOn(_(created.turnedOn.editor.label), offer)
    else if (brought[0] && !brought[0].isOwn && !gateKey) {
      this.host.newThings.reportPictureBrought(brought[0].name, offer)
    }
  }

  /** Ask what opens the door or gate `doorId`. `onChosen` gets what a gate for it does; a new key is made at once. */
  askForLock(parent: Gtk.Widget, ...[doorId, onChosen, ask]: Parameters<AskForLock>): void {
    const { data } = this.store
    if (!data) return
    const question = {
      items: itemChoices(data),
      switches: ask.keysOnly ? null : switchesIn(this.store.entities(), this.store.flags()),
      isGate: ask.isGate,
      freeKey: freeKey(data, this.store.mapDatas(), this._packs()),
      pictureSheet: this._refOptions().pictureSheet,
    }
    presentLockDialog(parent, question, (chosen) => {
      if (this.store.data !== data) return
      const made = this._madeOpener(data, chosen)
      const opener = made?.value ?? chosen
      if (opener === '' || opener === NEW_SWITCH) return
      if (made) this.refresh()
      const flag = switchFlagOf(opener)
      const remembers = () =>
        ask.isGate ? openFlag(this.store, _, GATE_OPEN_FLAG) : ask.remembers && openFlag(this.store, _)
      onChosen(flag === null ? gateActions(data, opener, remembers() || undefined) : switchActions(flag))
      const key = this._gateKey(made?.thingId ?? null, opener)
      if (key) this.host.newThings.reportDoorLocked(doorId, key)
    })
  }

  /** The key or the switch that is made because `chosen` stands for a new one; `null` for one there is. */
  private _madeOpener(data: GameProjectData, chosen: string): { value: string; thingId: string } | null {
    if (chosen === NEW_SWITCH) {
      const made = makeSwitch(this.store, data, this._packs(), _)
      return made && { value: switchValue(made.flag.id), thingId: made.thing.id }
    }
    const made = chosen === '' ? makeKey(this.store, data, this._packs(), _) : null
    return made && { value: made.item.id, thingId: made.thing.id }
  }

  /** The key or the switch that was made with a gate, or what was `chosen` for it. */
  private _gateKey(madeThingId: string | null, chosen: string | undefined): GateKey | null {
    const { data } = this.store
    const flag = chosen === undefined ? null : switchFlagOf(chosen)
    const isSwitch = flag !== null
    if (madeThingId) {
      return { name: this.store.findEntity(madeThingId)?.name ?? '', isNew: true, isSwitch, thingId: madeThingId }
    }
    if (!data || !chosen) return null
    if (flag !== null) {
      const own = switchesIn(this.store.entities(), this.store.flags()).find((one) => one.flag === flag)
      const thingId = switchToPlace(data, this.store.mapDatas(), flag)
      return own ? { name: own.name, isNew: false, isSwitch, thingId } : null
    }
    const item = itemChoices(data).find(({ value }) => value === chosen)
    if (!item) return null
    return { name: item.label, isNew: false, isSwitch, thingId: thingToHide(data, this.store.mapDatas(), item.value) }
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
    this.store.upsertEntity(renamedThing(existing, name), 'objects')
    this.refresh()
    this.host.reportRenamed(renamedFrom(this.store, existing))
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

  private _deleteObject(id: string): void {
    deleteEntity(this.store, this.host, 'objects', id, () => this.refresh())
  }
}
