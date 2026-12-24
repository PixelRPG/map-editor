import type { ActionData, EntityDefinition, RoutineDefinition } from '@pixelrpg/engine'
import { type ActionArrivalAsk, type ActionPlace, type Tile, withActionTarget } from '@pixelrpg/gjs'

import type { ArrivalAsker } from './arrival-flow.ts'
import type { ItemDraft } from './items-edit.ts'
import type { UndoOffer } from './undo-toasts.ts'

/** Whose list a teleport action is in. */
export type ActionHome =
  | { readonly kind: 'placement'; readonly mapId: string; readonly placementId: string }
  /** A thing or a character of the Library. */
  | { readonly kind: 'entity'; readonly id: string }
  | { readonly kind: 'routine'; readonly id: string }
  /** An item's form, which is saved by its button only: `draft` is what it holds, `id` is `null` for a new item. */
  | { readonly kind: 'item'; readonly id: string | null; readonly draft: ItemDraft }

/** What a view with action lists calls when one of their teleports wants to know where it goes. */
export type AskActionArrival = (home: ActionHome, ask: ActionArrivalAsk) => void

/** The window's side of a teleport action: the stores it is written to, and the way back to it. */
export interface ActionAskerContext {
  entity(id: string): EntityDefinition | null
  /** With `from`, change only what differs between the two; see `ProjectStore.upsertEntity`. */
  storeEntity(entity: EntityDefinition, from?: EntityDefinition): void
  routine(id: string): RoutineDefinition | null
  storeRoutine(routine: RoutineDefinition, from?: RoutineDefinition): void
  /** Point the teleport of a thing on the open map; one undo step of that map. */
  pointPlacement(placementId: string, place: ActionPlace, mapId: string, tile: Tile): boolean
  /** The list in the open item form, or `null` when none is open. */
  itemActions(): readonly ActionData[] | null
  setItemActions(actions: readonly ActionData[]): void
  /** Show the action at `place` open, on the page or in the dialog `home` names. */
  show(home: ActionHome, place: ActionPlace, then: () => void): void
  /** The person left before answering: nothing they typed into the item form may be lost. */
  keepItemForm(home: Extract<ActionHome, { kind: 'item' }>, place: ActionPlace): void
  reportCancelled(): void
  /** `offer` takes the answer back; `null` when that is the newest step of the open map. */
  reportTargetSet(targetMapId: string, offer: UndoOffer | null): void
  reportFailed(): void
}

/** `definition` with the teleport at `place` of its action list going to `tile` of `mapId`; `null` when it is gone. */
export function withEntityActionTarget(
  definition: EntityDefinition,
  place: ActionPlace,
  mapId: string,
  tile: Tile,
): EntityDefinition | null {
  const index = definition.components.findIndex(({ type }) => type === 'actions')
  const component = definition.components[index]
  const actions = component && withActionTarget((component.actions ?? []) as ActionData[], place, mapId, tile)
  if (!actions) return null
  return { ...definition, components: definition.components.with(index, { ...component, actions }) }
}

/** The teleport action `ask` names, as the one the "Goes to" flow asks for. */
export function actionAsker(home: ActionHome, ask: ActionArrivalAsk, ctx: ActionAskerContext): ArrivalAsker {
  const { place } = ask
  let shown = home
  let offer: UndoOffer | null = null

  const point = (mapId: string, tile: Tile): boolean => {
    switch (home.kind) {
      case 'placement':
        return ctx.pointPlacement(home.placementId, place, mapId, tile)
      case 'entity': {
        const before = ctx.entity(home.id)
        const after = before && withEntityActionTarget(before, place, mapId, tile)
        if (!after) return false
        ctx.storeEntity(after)
        offer = { undo: () => ctx.storeEntity(before, after), left: () => JSON.stringify(ctx.entity(home.id)) }
        return true
      }
      case 'routine': {
        const before = ctx.routine(home.id)
        const actions = before && withActionTarget(before.actions, place, mapId, tile)
        if (!actions) return false
        const after = { ...before, actions }
        ctx.storeRoutine(after)
        offer = { undo: () => ctx.storeRoutine(before, after), left: () => JSON.stringify(ctx.routine(home.id)) }
        return true
      }
      case 'item': {
        const before = home.draft.useActions
        const useActions = withActionTarget(before, place, mapId, tile)
        if (!useActions) return false
        shown = { ...home, draft: { ...home.draft, useActions } }
        offer = { undo: () => ctx.setItemActions(before), left: () => JSON.stringify(ctx.itemActions()) }
        return true
      }
    }
  }

  return {
    mapId: home.kind === 'placement' ? home.mapId : null,
    targetMapId: ask.targetMapId,
    leave: () => ask.leave(),
    point,
    comeBack: (then) => ctx.show(shown, place, then),
    reportCancelled: () => ctx.reportCancelled(),
    reportTargetSet: (targetMapId) => ctx.reportTargetSet(targetMapId, offer),
    reportFailed: () => ctx.reportFailed(),
    abandoned: () => {
      if (home.kind === 'item') ctx.keepItemForm(home, place)
    },
  }
}
