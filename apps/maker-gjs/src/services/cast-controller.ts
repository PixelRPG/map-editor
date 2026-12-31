import {
  type CharacterAnimation,
  type MirrorSide,
  mirrorSide,
  type CharacterDefinition,
  characterToEntity,
  type EntityDefinition,
  type GameProjectData,
  mergeCharacterIntoEntity,
  type SpriteSetData,
} from '@pixelrpg/engine'
import {
  GdkSpriteSetResource,
  firstSpriteId,
  type SpriteSetChoice,
  type NewPicture,
  type EditToUndo,
} from '@pixelrpg/gjs'
import type { CastView } from '../widgets/cast-view.ts'
import {
  appendAnimation,
  applyAnimationEdit,
  removeAnimation,
  renumbered,
  replaceAnimation,
  retimeAnimation,
} from './cast-controller-animations.ts'
import { DEFAULT_SPEED_TILES_PER_SEC } from './cast-view-model.ts'
import { drawNewFigure, forgetNewFigure } from './draw-new-figure.ts'
import { figureStep, stepNow, takeStepBack } from './figure-pictures.ts'
import { newFigure } from './new-figure.ts'
import type { ThingPicture } from './new-thing.ts'
import type { NewThingHost } from './objects-controller.ts'
import type { ThingTalk } from './thing-reports.ts'
import { loadStarterPacks } from './starter-pack-catalog.ts'
import { bringPack } from './thing-pictures.ts'
import type { NewFigureAnswers } from '../widgets/cast/new-figure-dialog.ts'
import type { DrawOwnLook } from '../widgets/objects/figure-choice.ts'
import { PreviewCache } from './cast-controller-preview-cache.ts'
import { canCarry, listAssignableSpriteSets, listCharacterViewModels } from './cast-controller-view-model.ts'
import { deleteEntity, type AnimationChange } from './entity-deletion.ts'
import { offerRemovedPart, offerEditBack } from './part-removal.ts'
import { type ProjectStore, uniqueIdFrom } from './project-store.ts'
import { manyActions } from './many-at-once.ts'
import { pictureOptions } from './picture-options.ts'
import { TypedEmitter } from './typed-emitter.ts'
import { renamedFrom } from './same-name.ts'
import { whenCalm } from './when-calm.ts'

/** Typed event map for {@link CastController.on}. */
export interface CastControllerEvents {
  /**
   * Emitted on every {@link CastController.refresh} with the project's
   * appearance (character-kind sprite-sheet) list + the shared
   * preview-resource map, so the unified Sheets view's Appearances
   * section + animation editor stay in sync. The cast controller owns
   * appearance data (sheets, animations); the Sheets view just renders
   * it + routes edits back here.
   */
  'appearances-changed': {
    sheets: SpriteSetChoice[]
    spriteSetsById: Map<string, GdkSpriteSetResource | null>
    /** They are of another project than the ones before. */
    isOther: boolean
  }
}

/**
 * The **Cast lens** — character view-model conversion + appearance
 * concerns over the {@link ProjectStore}'s `entityLibrary`.
 *
 * The view stays presentational; this controller:
 *   - derives the character list (`character`-template entities +
 *     `playerActorId`) from the store and pushes it into the view on
 *     every (re)hydration,
 *   - exposes a single `callbacks` object wired once into the view
 *     via `castView.bindCallbacks(...)`, so the view can request
 *     mutations without knowing about project state,
 *   - routes EVERY mutation through the store — the single
 *     persist + collab-broadcast pipeline (this controller does no
 *     file IO and holds no project/session reference of its own),
 *   - owns the GTK preview-resource cache + the appearance/animation
 *     editing surface (sheet-owned animations, edited from the Sheets
 *     view via the public methods here).
 *
 * Store changes flow back via typed store events: another lens's (or a
 * peer's) entity edit re-hydrates this view automatically.
 */
export class CastController {
  /**
   * Preview resources keyed by sprite-set id, so the cast gallery can
   * preview every character on its own sheet without re-wrapping a set
   * per refresh. Invalidated wholesale on project swap, per-id on set
   * changes.
   */
  private readonly _previews = new PreviewCache<GdkSpriteSetResource>((id) => this._loadSpriteSetPreview(id))
  private readonly _events = new TypedEmitter<CastControllerEvents>()

  constructor(
    private readonly view: CastView,
    private readonly store: ProjectStore,
    private readonly host: {
      readonly things: ThingTalk
      readonly newThings: Pick<NewThingHost, 'reportPictureFailed'>
    },
  ) {
    view.bindCallbacks(this.callbacks)
    view.several.actions = manyActions(store, host.things, 'cast', () => void this.refresh())
    // Raw-entity edits from the cast detail's "all components" disclosure.
    view.connect('character-entity-changed', (_v: CastView, json: string) => {
      try {
        this.upsertCharacterEntity(JSON.parse(json) as EntityDefinition)
      } catch {
        /* malformed payload — ignore */
      }
    })
    // A different project (or a re-open) invalidates every wrapped
    // sprite-set — drop the cache so stale textures can't leak across.
    store.on('project-changed', () => {
      this._previews.clear()
      void this.refresh()
    })
    // Sprite-sets are shared project assets (a character's sheet) —
    // evict the affected preview + re-hydrate on any set change,
    // whether it came from this lens, the Sheets view, or a peer.
    store.on('sprite-sets-changed', ({ spriteSetId }) => {
      if (spriteSetId) this._previews.evict(spriteSetId)
      else this._previews.clear()
      void this.refresh()
    })
    // Drawn on, with the same pictures in the same places.
    const drawn = whenCalm(() => void this.refresh(true))
    store.on('picture-changed', ({ spriteSetId }) => {
      this._previews.evict(spriteSetId)
      drawn()
    })
    // Another lens (Objects) or a peer edited the shared entityLibrary —
    // re-hydrate. Our own edits skip this (the mutation paths below
    // already refresh exactly where the old behaviour did).
    store.on('entity-library-changed', ({ source }) => {
      if (source !== 'cast') void this.refresh(source === 'remote')
    })
    store.onChoicesChanged(() => this.view.refreshRefOptions())
  }

  /** Subscribe to a controller event. Returns an unsubscribe closure. */
  on<K extends keyof CastControllerEvents>(event: K, listener: (payload: CastControllerEvents[K]) => void): () => void {
    return this._events.on(event, listener)
  }

  /**
   * Persist + broadcast a raw entity definition edited through the cast
   * detail's "all components" disclosure (the advanced surface bypasses
   * the view model — it edits `components[]` directly). Refreshes so the
   * friendly fields reflect any appearance / speed change made there.
   */
  upsertCharacterEntity(entity: EntityDefinition): void {
    // Somebody removed it meanwhile: storing would bring it back.
    const before = this.store.findEntity(entity.id)
    if (!before) return
    this.store.upsertEntity(entity, 'cast')
    offerRemovedPart(this.store, this.host.things, 'cast', before, () => void this.refresh())
    void this.refresh()
  }

  /** The full entity definition for a character id (for the disclosure editor). */
  entityForCharacter(id: string): EntityDefinition | null {
    return this.store.findEntity(id)
  }

  /**
   * Push the project's character list + sprite-sheet list + a shared
   * per-sprite-set preview map into the Cast view. Triggered by store
   * events (project swap, entity/sprite-set changes) and after every
   * local mutation that changes a character, a sheet, or the set list.
   *
   * Resolves a GTK preview resource for every sprite-set id referenced by
   * the cast OR exposed as a character sheet (cached by id) so each card
   * previews its OWN sheet and the detail previews follow the active
   * character / sheet. Sheets are pushed BEFORE characters so the
   * character detail's sheet picker has the fresh list when it refreshes.
   */
  async refresh(byPeer = false): Promise<void> {
    const resource = this.store.resource
    if (!resource) {
      this.view.setSheets([])
      this.view.setCharacters([], new Map())
      this._events.emit('appearances-changed', { sheets: [], spriteSetsById: new Map(), isOther: true })
      return
    }

    const characters = listCharacterViewModels(this.store.data)
    const sheets = this._listSpriteSets()
    // Resolve every sprite-set a character references OR that the
    // Sprite-sheets section lists, into one shared map.
    const neededIds = new Set<string>([...characters.map((c) => c.spriteSetId), ...sheets.map((s) => s.id)])
    const spriteSetsById = new Map<string, GdkSpriteSetResource | null>()
    for (const id of neededIds) {
      spriteSetsById.set(id, await this._previews.get(id))
    }
    // Cast gets the appearance choices for its picker; the Sheets view
    // gets the full list + shared preview map (it owns the gallery +
    // animation editor now, sharing the memoised cache).
    this.view.setSheets(sheets)
    // Read again: a name may have changed while the pictures were loading.
    const { data } = this.store
    const isOther = this._shown !== data
    this.view.setCharacters(listCharacterViewModels(data), spriteSetsById, byPeer, isOther)
    this._shown = data
    this._events.emit('appearances-changed', { sheets, spriteSetsById, isOther })
  }

  /** The project whose characters the view shows. */
  private _shown: GameProjectData | null = null

  /** Wire once into `CastView.bindCallbacks`. */
  readonly callbacks = {
    rename: (id: string, name: string) => {
      const previous = this.store.findEntity(id)
      this._mutate(id, (c) => {
        c.name = name
      })
      if (previous) this.host.things.reportRenamed(renamedFrom(this.store, previous))
      void this.refresh()
    },
    setPlayer: (id: string, isPlayer: boolean) => this._setPlayer(id, isPlayer),
    // The "all components" disclosure needs the character's raw entity +
    // the project ref-picker options.
    getCharacterEntity: (id: string) => this.entityForCharacter(id),
    getRefOptions: () => ({
      ...this.store.refOptions(),
      ...pictureOptions(this.store),
      onEditToUndo: (talk: EditToUndo) =>
        offerEditBack(this.store, this.host.things, 'cast', talk, () => void this.refresh()),
    }),
    // The project's EFFECTIVE registry — a component whose game system is
    // off is not offered in the disclosure's Add menu.
    getComponentRegistry: () => this.store.componentRegistry(),
    canCarry: (id: string) => canCarry(this.store.data, id),
    setSpeed: (id: string, tilesPerSec: number) => {
      this._mutate(id, (c) => {
        c.speedTilesPerSec = tilesPerSec
      })
    },
    // Reassign a character to a different sprite sheet (it inherits the
    // sheet's look + animations).
    changeSheet: (id: string, sheetId: string) => {
      this._mutate(id, (c) => {
        c.spriteSetId = sheetId
      })
      void this.refresh()
    },
    deleteCharacter: (id: string) => this._deleteCharacter(id),
    listSpriteSets: () => this._listSpriteSets(),
    createFigure: (answers: NewFigureAnswers) => void this._createFigure(answers),
    drawOwnLook: (...asked: Parameters<DrawOwnLook>) => void drawNewFigure(this.store, ...asked),
    // One namespace with the things: two that are called the same cannot be told apart.
    listNames: () => this.store.entities().map(({ name }) => name),
    loadSpriteSetPreview: (id: string) => this._loadSpriteSetPreview(id),
    // Sheet-owned animation authoring now lives in the Cast detail's
    // Action×Direction matrix (moved from the Sheets view). These delegate
    // to the same public mutators, so persistence + collab are unchanged.
    addAnimation: (...edit: Parameters<CastController['addAnimation']>) => this.addAnimation(...edit),
    editAnimation: (...edit: Parameters<CastController['editAnimation']>) => this.editAnimation(...edit),
    clearAnimation: (sheetId: string, animId: string) => this.clearAnimation(sheetId, animId),
    mirrorSide: (sheetId: string, side: MirrorSide) => this.mirrorSide(sheetId, side),
  }

  /**
   * Set a uniform per-frame duration across one animation on a sheet
   * ("apply to all frames"). Public so both the Cast detail (via
   * `callbacks`) and the animation editor drive the same sheet-owned
   * mutation; per-frame durations are set frame-by-frame in the editor.
   */
  setAnimationDuration(sheetId: string, animId: string, durationMs: number): void {
    this._mutateSheetAnimations(sheetId, (anims) => retimeAnimation(anims, animId, durationMs))
  }

  /** Append a new animation to a sheet, with the `pictures` it shows that are not on it yet. */
  addAnimation(sheetId: string, animation: CharacterAnimation, pictures: readonly NewPicture[] = []): void {
    this._store(sheetId, 'added', animation, pictures, appendAnimation)
  }

  /** Replace `originalId`'s animation on a sheet (treats a lost original as an add). */
  editAnimation(
    sheetId: string,
    originalId: string,
    animation: CharacterAnimation,
    pictures: readonly NewPicture[] = [],
  ): void {
    this._store(sheetId, 'changed', animation, pictures, (anims, next) => replaceAnimation(anims, originalId, next))
  }

  private _store(
    sheetId: string,
    change: AnimationChange,
    animation: CharacterAnimation,
    pictures: readonly NewPicture[],
    edit: (anims: readonly CharacterAnimation[], animation: CharacterAnimation) => CharacterAnimation[] | null,
  ): void {
    if (pictures.length === 0) {
      this._offerUndo(sheetId, change, animation.id, (anims) => edit(anims, animation))
      return
    }
    const before = this._animationsOf(sheetId)
    const put = (draft: SpriteSetData, ids: ReadonlyMap<number, number>) =>
      applyAnimationEdit(draft, (anims) => edit(anims, renumbered(animation, ids)))
    void this.store.sheets.addPictures(sheetId, pictures, put).then((added) => {
      if (added) this._reportChange(sheetId, change, animation.id, before, added)
    })
  }

  /**
   * Empty an animation cell: the entry leaves the sheet (a required role simply
   * reads as unfilled, as on a fresh sheet). No confirmation: the toast has Undo.
   */
  clearAnimation(sheetId: string, animId: string): void {
    this._offerUndo(sheetId, 'cleared', animId, (anims) => removeAnimation(anims, animId))
  }

  /** Make standing and walking to `side` out of the other side, turned round. */
  mirrorSide(sheetId: string, side: MirrorSide): void {
    this._offerUndo(sheetId, 'changed', `walk-${side}`, (anims) => mirrorSide(anims, side))
  }

  /** Change the animations of a sheet and offer the way back, which touches only those that changed. */
  private _offerUndo(
    sheetId: string,
    change: AnimationChange,
    animId: string,
    edit: (anims: readonly CharacterAnimation[]) => CharacterAnimation[] | null,
  ): void {
    const before = this._animationsOf(sheetId)
    if (this._mutateSheetAnimations(sheetId, edit)) this._reportChange(sheetId, change, animId, before)
  }

  private _animationsOf(sheetId: string): readonly CharacterAnimation[] {
    return this.store.resource?.spriteSets.get(sheetId)?.data?.characterAnimations ?? []
  }

  /** `added`: the pictures that came with the change, and go with it again. */
  private _reportChange(
    sheetId: string,
    change: AnimationChange,
    animId: string,
    before: readonly CharacterAnimation[],
    added: readonly number[] = [],
  ): void {
    const step = figureStep(sheetId, before, this._animationsOf(sheetId), added)
    const names = [...step.after, ...step.before].map(({ id }) => id)
    // It may have got a number behind its name.
    this.host.things.reportAnimationChange(change, names.includes(animId) ? animId : (names[0] ?? animId), {
      undo: () => {
        if (takeStepBack(this.store.sheets, step)) this._sheetChanged(sheetId)
      },
      left: () => JSON.stringify(stepNow({ animations: this._animationsOf(sheetId) }, step)),
    })
  }

  /** Every sprite sheet assignable to a character, in picker order. */
  private _listSpriteSets(): SpriteSetChoice[] {
    const resource = this.store.resource
    if (!resource) return []
    return listAssignableSpriteSets(resource.spriteSets, resource.data?.entityLibrary)
  }

  /**
   * Write a character view model back as its `entityLibrary` entry
   * (`characterToEntity`) through the store (persist + broadcast).
   * Single write path for create / rename / speed / sheet-change. Does
   * NOT touch the player flag — that rides `playerActorId` via
   * {@link _setPlayer}.
   */
  private _upsertCharacter(char: CharacterDefinition): void {
    // Merge onto the existing entity so the basic fields (name / sheet /
    // speed) don't drop components the user added via the "all components"
    // disclosure; a brand-new character has no entity yet → build fresh.
    const existing = this.store.findEntity(char.id)
    const entity = existing ? mergeCharacterIntoEntity(existing, char) : characterToEntity(char)
    this.store.upsertEntity(entity, 'cast')
  }

  /**
   * Make the figure the dialog was answered with, bring its look into the
   * project first where that is not there yet, and land on its page.
   */
  private async _createFigure(answers: NewFigureAnswers): Promise<void> {
    const data = this.store.data
    if (!data) return
    const picture = await this._lookOf(answers)
    if (this.store.data !== data) return
    if (!picture) {
      this.host.newThings.reportPictureFailed()
      return
    }
    const id = uniqueIdFrom(answers.name, this.store.takenThingIds(), 'item', this.store.idMark())
    if (answers.kind === 'hero') {
      this._upsertCharacter({
        id,
        name: answers.name,
        kind: 'hero',
        spriteSetId: picture.spriteSetId,
        defaultAnimation: 'idle-down',
        speedTilesPerSec: DEFAULT_SPEED_TILES_PER_SEC,
      })
      if (answers.isPlayer) this.store.setPlayerActor(id, 'cast')
    } else this.store.upsertEntity(newFigure(answers.kind, id, answers.name, picture), 'cast')
    await this.refresh()
    this.view.focusCharacter(id)
  }

  /** The picture a new figure stands on; `null` when it could not be brought. */
  private async _lookOf({ look, name, ownPicture, isDrawn }: NewFigureAnswers): Promise<ThingPicture | null> {
    if (ownPicture) {
      const added = await this.store.importSpriteSet(
        isDrawn ? { ...ownPicture, data: { ...ownPicture.data, name } } : ownPicture,
        { quiet: true },
      )
      if (added && isDrawn) forgetNewFigure(this.store)
      return added && { spriteSetId: added.id, ids: [firstSpriteId(ownPicture.data)] }
    }
    const set = look ? this.store.resource?.spriteSets.get(look) : undefined
    if (look && set) return { spriteSetId: look, ids: [set.data ? firstSpriteId(set.data) : 0] }
    const entry = loadStarterPacks().find(({ pack }) => pack.id === look)
    if (!entry || !(await bringPack(this.store, entry))) return null
    const [ids = [0] as const] = Object.values(entry.pack.pictures)
    return { spriteSetId: entry.pack.id, ids }
  }

  /**
   * Remove a character from the project via the store: it drops the
   * `entityLibrary` entry, persists, and broadcasts a
   * `__project/entity.remove` so peers drop it too (`applyEntityRemove`
   * also clears `playerActorId` if this was the player). The view
   * re-selects the first remaining character on refresh.
   */
  private _deleteCharacter(id: string): void {
    deleteEntity(this.store, this.host.things, 'cast', id, () => void this.refresh())
  }

  /** Wrap a project sprite set as a GTK preview resource. */
  private async _loadSpriteSetPreview(id: string): Promise<GdkSpriteSetResource | null> {
    const engineSet = await this.store.resource?.getSpriteSet(id)
    if (!engineSet) return null
    try {
      return await GdkSpriteSetResource.fromEngineResource(engineSet)
    } catch (err) {
      console.warn('[CastController] Failed to wrap sprite set for preview:', err)
      return null
    }
  }

  /**
   * Set / clear the project player. The one-of-N invariant is structural
   * — `playerActorId` is a single id, so no per-character flag to clear.
   * Refresh moves the "Player" badge. Persists + broadcasts `player.set`
   * via the store.
   */
  private _setPlayer(id: string, isPlayer: boolean): void {
    this.store.setPlayerActor(isPlayer ? id : null, 'cast')
    void this.refresh()
  }

  /**
   * Mutate a character via the given closure: load its view model, apply
   * the change, and write it back as an `entityLibrary` entry (persist +
   * broadcast). Returns silently when the character isn't found.
   */
  private _mutate(id: string, mutator: (c: CharacterDefinition) => void): void {
    const character = listCharacterViewModels(this.store.data).find((c) => c.id === id)
    if (!character) return
    mutator(character)
    this._upsertCharacter(character)
  }

  /**
   * Apply a sheet-owned animation edit (see `cast-controller-animations`)
   * through the store's descriptor pipeline — persist + chunked
   * descriptor broadcast — then evict the preview + refresh. Keyed by
   * `spriteSetId`: animations belong to the sheet, not to a character.
   *
   * `edit` returning `null` is a REJECTION (duplicate id, protected
   * role, unknown animation). Rejecting the store mutation is what stops
   * the persist AND the full-sheet broadcast: a local no-op that still
   * broadcast would overwrite a peer's concurrent edit of the same sheet
   * with our stale copy.
   */
  private _mutateSheetAnimations(
    spriteSetId: string,
    edit: (anims: readonly CharacterAnimation[]) => CharacterAnimation[] | null,
  ): boolean {
    const mutated = this.store.sheets.mutateSpriteSetData(spriteSetId, (draft) => applyAnimationEdit(draft, edit))
    if (mutated) this._sheetChanged(spriteSetId)
    return mutated
  }

  private _sheetChanged(spriteSetId: string): void {
    this._previews.evict(spriteSetId)
    void this.refresh()
  }
}
