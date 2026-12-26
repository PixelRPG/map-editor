import type { ActionData, EntityDefinition, RoutineDefinition } from '@pixelrpg/engine'
import { type ActionMapAsk, type ActionPlace, type AskingPlace, type MapAnswer, withMapAnswer } from '@pixelrpg/gjs'
// The way that a spec can take too.
import { readDoorTeleport, withDoorTarget, withDoorTargetComponents } from '@pixelrpg/gjs/door-target'

import type { ArrivalAsker } from './arrival-flow.ts'
import type { ItemForm } from './items-edit.ts'
import type { UndoOffer } from './undo-toasts.ts'

/** Whose list an action that asks for a map is in. */
export type ActionHome =
  | { readonly kind: 'placement'; readonly mapId: string; readonly placementId: string }
  /** A thing or a character of the Library. */
  | { readonly kind: 'entity'; readonly id: string }
  | { readonly kind: 'routine'; readonly id: string }
  /** An item's form, which is saved by its button only. */
  | ({ readonly kind: 'item' } & ItemForm)

/** What a view with action lists calls when one of their actions wants to be shown something on a map. */
export type AskOnMap = (home: ActionHome, ask: ActionMapAsk) => void

/** The window's side of such an action: the stores it is written to, and the way back to it. */
export interface ActionAskerContext {
  entity(id: string): EntityDefinition | null
  /** With `from`, change only what differs between the two; see `ProjectStore.upsertEntity`. */
  storeEntity(entity: EntityDefinition, from?: EntityDefinition): void
  routine(id: string): RoutineDefinition | null
  storeRoutine(routine: RoutineDefinition, from?: RoutineDefinition): void
  /** Store the answer in the list of a thing on the open map; one undo step of that map. */
  answerPlacement(placementId: string, place: AskingPlace, answer: MapAnswer): boolean
  /** The list in the open item form, or `null` when none is open. */
  itemActions(): readonly ActionData[] | null
  setItemActions(actions: readonly ActionData[]): void
  /** Show what asked at `place` open, on the page or in the dialog `home` names. */
  show(home: ActionHome, place: AskingPlace, then: () => void): void
  /** The person left before answering: nothing they typed into the item form may be lost. */
  keepItemForm(home: Extract<ActionHome, { kind: 'item' }>, place: ActionPlace): void
  reportCancelled(): void
  /** `offer` takes the answer back; `null` when that is the newest step of the open map. */
  reportSet(answer: MapAnswer, offer: UndoOffer | null, moved: boolean): void
  reportFailed(): void
}

/** `definition` with `answer` in the action at `place` of its list, or in the way it is itself; `null` when that is gone. */
export function withEntityMapAnswer(
  definition: EntityDefinition,
  place: AskingPlace,
  answer: MapAnswer,
): EntityDefinition | null {
  if (!place) return withOwnWay(definition, answer)
  const index = definition.components.findIndex(({ type }) => type === 'actions')
  const component = definition.components[index]
  const actions = component && withMapAnswer((component.actions ?? []) as ActionData[], place, answer)
  if (!actions) return null
  return { ...definition, components: definition.components.with(index, { ...component, actions }) }
}

function withOwnWay(definition: EntityDefinition, answer: MapAnswer): EntityDefinition | null {
  const way = readDoorTeleport(definition.components)
  if (!way || answer.kind !== 'arrival') return null
  const target = withDoorTarget(way, answer.mapId, answer.tile)
  return { ...definition, components: withDoorTargetComponents(definition.components, target) }
}

/** What `ask` names, as the one the flow over the map asks for. */
export function actionAsker(home: ActionHome, ask: ActionMapAsk, ctx: ActionAskerContext): ArrivalAsker {
  const { place, question } = ask
  let shown = home
  let offer: UndoOffer | null = null

  const store = (answer: MapAnswer): boolean => {
    switch (home.kind) {
      case 'placement':
        return ctx.answerPlacement(home.placementId, place, answer)
      case 'entity': {
        const before = ctx.entity(home.id)
        const after = before && withEntityMapAnswer(before, place, answer)
        if (!after) return false
        ctx.storeEntity(after)
        offer = { undo: () => ctx.storeEntity(before, after), left: () => JSON.stringify(ctx.entity(home.id)) }
        return true
      }
      case 'routine': {
        const before = ctx.routine(home.id)
        const actions = before && place && withMapAnswer(before.actions, place, answer)
        if (!actions) return false
        const after = { ...before, actions }
        ctx.storeRoutine(after)
        offer = { undo: () => ctx.storeRoutine(before, after), left: () => JSON.stringify(ctx.routine(home.id)) }
        return true
      }
      case 'item': {
        const before = home.draft.useActions
        const useActions = place && withMapAnswer(before, place, answer)
        if (!useActions) return false
        shown = { ...home, draft: { ...home.draft, useActions } }
        offer = { undo: () => ctx.setItemActions(before), left: () => JSON.stringify(ctx.itemActions()) }
        return true
      }
    }
  }

  return {
    home,
    mapId: home.kind === 'placement' ? home.mapId : null,
    question,
    leave: () => ask.leave(),
    answer: store,
    comeBack: (then) => ctx.show(shown, place, then),
    reportCancelled: () => ctx.reportCancelled(),
    reportSet: (answer, moved) => ctx.reportSet(answer, offer, moved),
    reportFailed: () => ctx.reportFailed(),
    abandoned: () => {
      if (shown.kind === 'item' && place) ctx.keepItemForm(shown, place)
    },
  }
}
