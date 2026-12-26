import {
  type EntityDefinition,
  type FlagValue,
  findFlagUsages,
  type GameProjectResource,
  LOCAL_PLAYER_ID,
  type MapData,
  resolvePlacementDefinition,
  type SaveSlotId,
  type SlotId,
} from '@pixelrpg/engine'
import { type GameMemoryPage, memoryPlayers, memorySaveSlots, memorySections, type QuestionChoice } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'
import type { LiveState, LiveStateService } from '../../services/live-state.service.ts'
import { questionChoices } from '../../services/question-choices.ts'

/** The part of the Game memory page this fills and listens to. */
export type MemoryPage = Pick<
  GameMemoryPage,
  | 'onWrite'
  | 'onBag'
  | 'onGold'
  | 'onEquip'
  | 'onSave'
  | 'onLoad'
  | 'onProbe'
  | 'setProbe'
  | 'setSections'
  | 'setSaves'
  | 'setPlayers'
>

/** The game as the editor has it open, read anew for each picture of the memory. */
export interface EditedGame {
  resource(): GameProjectResource | null
  map(): MapData | null
  /** The things of the project, as the map uses them. */
  library(): readonly EntityDefinition[]
  /** The state each thing on the map is in now; told before the page is drawn. */
  statesChanged(states: NonNullable<LiveState['placementStates']> | null): void
}

/**
 * The Game memory page during a run: what it shows comes from the live state
 * and the names of the edited game, and what somebody changes there goes to
 * the writer for it.
 */
export class MemoryWriter {
  /** Writes one flag into the running game; the window points it at the engine. */
  flagWriter: ((flag: string, value: FlagValue, thing: string | null) => void) | null = null
  /** The language runs speak (`undefined` = the project default); item names follow it. The window points it at the player's options. */
  playLocale: (() => string | undefined) | null = null
  /** Writes a bag quantity, a purse or a slot into the running game; the window points them at the engine. */
  bagWriter: ((playerId: string, itemId: string, qty: number) => void) | null = null
  goldWriter: ((playerId: string, amount: number) => void) | null = null
  equipWriter: ((playerId: string, slot: SlotId, itemId: string | null) => void) | null = null
  /** Saves the running game into a slot, or goes on from one; the window points them at the engine. */
  saveWriter: ((slotId: SaveSlotId) => void) | null = null
  saveLoader: ((slotId: SaveSlotId) => void) | null = null
  /** Turns the frame-time measurement on or off; returns the file it writes to. */
  probeSwitch: ((on: boolean) => string | null) | null = null
  private _liveState: LiveStateService | null = null
  private _liveOff: (() => void) | null = null

  constructor(
    private readonly _page: MemoryPage,
    private readonly _game: EditedGame,
  ) {}

  /**
   * Listen to the shared live-state service. The Game memory page is
   * redrawn from its snapshot every time it changes — the service fires
   * on flag events only, so there is no timer here and nothing is
   * subscribed outside a run.
   */
  setLiveState(service: LiveStateService): void {
    this._liveOff?.()
    this._liveState = service
    this._page.onWrite = (flag, value, thing) => this.flagWriter?.(flag, value, thing)
    this._page.onBag = (p, item, qty) => this.bagWriter?.(p, item, qty)
    this._page.onGold = (p, amount) => this.goldWriter?.(p, amount)
    this._page.onEquip = (p, slot, item) => this.equipWriter?.(p, slot, item)
    this._page.onSave = (slotId) => this.saveWriter?.(slotId)
    this._page.onLoad = (slotId) => this.saveLoader?.(slotId)
    this._page.onProbe = (on) => {
      this._page.setProbe(on, this.probeSwitch?.(on) ?? null)
    }
    this._liveOff = service.onChanged((live) => {
      this._game.statesChanged(live?.placementStates ?? null)
      this._renderMemory()
    })
  }

  /** Everybody's name, by definition id, from all maps: whom the hero talked to may be on another one. */
  private _peopleNames(): Map<string, string> {
    const maps = [...(this._game.resource()?.maps.values() ?? [])]
    const inline = maps.flatMap(({ mapData }) => mapData?.objectPlacements ?? []).flatMap(({ inline }) => inline ?? [])
    return new Map([...inline, ...this._game.library()].map(({ id, name }) => [id, name]))
  }

  /** What can be asked, on all maps: the hero answers on one and goes on to another. */
  private _questions(): QuestionChoice[] {
    const { data, maps } = this._game.resource() ?? {}
    return questionChoices(
      data ?? undefined,
      [...(maps?.values() ?? [])].flatMap(({ mapData }) => mapData ?? []),
    )
  }

  private _renderMemory(): void {
    const live = this._liveState?.snapshot
    if (!live) return
    const project = this._game.resource()?.data
    const mapData = this._game.map()
    const placements = (mapData?.objectPlacements ?? []).map((p) => ({
      id: p.id,
      defId: p.defId,
      name: resolvePlacementDefinition(p, this._game.library())?.name ?? _('Thing'),
      tileX: p.tileX,
      tileY: p.tileY,
    }))
    const usages = project && mapData ? findFlagUsages(project, [mapData]) : new Map()
    this._page.setSections(memorySections(project?.flags ?? [], placements, usages, live))
    this._page.setSaves(live.saves ? memorySaveSlots(live.saves) : null)
    const language = project?.languages?.default ?? 'en'
    this._page.setPlayers(
      memoryPlayers(
        project?.items ?? [],
        {
          players: live.players ?? {},
          bags: live.bags ?? {},
          gold: live.gold ?? {},
          localPlayerId: live.localPlayerId ?? LOCAL_PLAYER_ID,
        },
        this.playLocale?.() ?? language,
        language,
        this._peopleNames(),
        this._questions(),
      ),
    )
  }
}
