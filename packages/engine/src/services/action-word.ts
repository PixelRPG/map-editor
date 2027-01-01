import type { Entity } from 'excalibur'
import { CarriableComponent } from '../components/carriable.component.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import { DialogueComponent } from '../components/dialogue.component.ts'
import { EntityStatesComponent } from '../components/entity-states.component.ts'
import { EventActionsComponent } from '../components/event-actions.component.ts'
import { InnComponent } from '../components/inn.component.ts'
import { ItemComponent } from '../components/item.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import { NpcRouteComponent } from '../components/npc-route.component.ts'
import { OutfitComponent } from '../components/outfit.component.ts'
import { ShopComponent } from '../components/shop.component.ts'
import { TeleportComponent } from '../components/teleport.component.ts'
import { ThrowTargetComponent } from '../components/throw-target.component.ts'
import { namesSpeaker, onlyTalks } from '../entity/only-talks.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import type { ComponentData } from '../types/data/EntityDefinition.ts'
import type { LocalizedText, ProjectLanguages } from '../types/data/LocalizedText.ts'
import { dialogueSteps } from './dialogue-steps.ts'

/** What the action button does, in the languages the game's own words exist in (like `paged-ask.ts`). */
export const ACTION_WORDS = {
  shop: { en: 'Shop', de: 'Einkaufen' },
  rest: { en: 'Rest', de: 'Ausruhen' },
  talk: { en: 'Talk', de: 'Reden' },
  read: { en: 'Read', de: 'Lesen' },
  open: { en: 'Open', de: 'Öffnen' },
  press: { en: 'Press', de: 'Drücken' },
  enter: { en: 'Enter', de: 'Betreten' },
  take: { en: 'Take', de: 'Nehmen' },
  look: { en: 'Look', de: 'Ansehen' },
  lift: { en: 'Lift', de: 'Hochheben' },
  throw: { en: 'Throw', de: 'Werfen' },
  putDown: { en: 'Put down', de: 'Abstellen' },
} as const satisfies Record<string, LocalizedText>

/**
 * The word for the action button at `thing`, read off what it is made of
 * right now, so an author writes nothing and a state that swaps the list
 * swaps the word. `null` when a press would do nothing. A list whose purpose
 * cannot be told from its steps is `look`.
 */
export function actionWord(
  thing: Entity,
  languages?: ProjectLanguages,
  locale?: string,
  mapIds?: readonly string[],
): LocalizedText | null {
  if (thing.has(ShopComponent)) return ACTION_WORDS.shop
  if (thing.has(InnComponent)) return ACTION_WORDS.rest
  if (thing.has(ItemComponent)) return ACTION_WORDS.take
  const states = thing.get(EntityStatesComponent)
  // Something that looks different once it was used, and was not used yet.
  const closed = states?.activeStateId === null
  const target = thing.get(TeleportComponent)?.targetMapId
  const leadsOn = Boolean(target) && (mapIds?.includes(target as string) ?? true)
  // A door to a map that is gone still opens; after that there is nothing to enter.
  if (thing.has(TeleportComponent) && (closed || leadsOn)) return closed ? ACTION_WORDS.open : ACTION_WORDS.enter

  const dialogue = thing.get(DialogueComponent)
  const speaks = dialogueSteps(dialogue, languages, locale).length > 0
  const actions = thing.get(EventActionsComponent)?.actions ?? []
  // Last: what the button did before somebody could carry the thing, it does still.
  if (!speaks && actions.length === 0) return thing.has(CarriableComponent) ? ACTION_WORDS.lift : null

  const walks = thing.has(MovementComponent) || thing.has(NpcRouteComponent)
  if (walks || (speaks && dialogue?.speaker)) return ACTION_WORDS.talk
  if (speaks) return ACTION_WORDS.read

  const leads = actions.some(({ type }) => type === 'teleport')
  const gives = actions.some(({ type }) => type === 'give-item')
  // A gate: one of its states stops blocking the way.
  const clears = states?.states.some((s) => s.components.some((c) => c.type === 'collision' && c.blocking === false))
  if (closed && (leads || gives || clears)) return ACTION_WORDS.open
  if (actions.some(namesSpeaker)) return ACTION_WORDS.talk
  if (choosesWords(actions[0])) return ACTION_WORDS.read
  if (leads) return ACTION_WORDS.enter
  // A switch: all it does is to be remembered.
  if (actions.every(({ type }) => type === 'set-flag')) return ACTION_WORDS.press
  return gives ? ACTION_WORDS.take : ACTION_WORDS.look
}

/** Whether `thing` answers over a counter: whoever talks, sells or has rooms, and nothing that only lies there. */
export function answersOverCounter(thing: Entity): boolean {
  const word = actionWord(thing)
  return word === ACTION_WORDS.talk || word === ACTION_WORDS.shop || word === ACTION_WORDS.rest
}

/** The same for a thing nobody plays with yet: whether it can, in the state these parts are of. */
export function canAnswerOverCounter(parts: readonly ComponentData[]): boolean {
  return parts.some(({ type, speaker, actions }) => {
    if (type === 'shop' || type === 'inn' || type === 'movement' || type === 'npc-route') return true
    if (type === 'dialogue') return Boolean(speaker)
    return type === 'actions' && Array.isArray(actions) && (actions as ActionData[]).some(namesSpeaker)
  })
}

/** Whether the button lifts `thing`, and does nothing else there. */
export function isLiftable(thing: Entity): boolean {
  return thing.has(CarriableComponent) && actionWord(thing) === ACTION_WORDS.lift
}

/**
 * Whether the button only reads `thing` out, so that the other button can lift it: a sign, a note.
 * Nobody is lifted, nor what changes anything in the game when it is used.
 */
export function isReadAndLifted(thing: Entity): boolean {
  if (!thing.has(CarriableComponent) || isSomebody(thing)) return false
  const word = actionWord(thing)
  if (word !== ACTION_WORDS.read && word !== ACTION_WORDS.look) return false
  return onlyTalks(thing.get(EventActionsComponent)?.actions ?? [])
}

const isSomebody = (thing: Entity): boolean =>
  thing.has(CompanionComponent) || thing.has(OutfitComponent) || thing.has(ThrowTargetComponent)

/** Whether `thing` is made to say something and has no words yet, so that a press on it does nothing. */
export function lacksWords(thing: Entity): boolean {
  return thing.has(DialogueComponent) && actionWord(thing) === null
}

/** Whether `step` only chooses between words ("Say something else when…"), as a sign can. */
function choosesWords(step: ActionData | undefined): boolean {
  if (step?.type !== 'if' || !step.otherwise) return false
  return [...step.then, ...step.otherwise].every(({ type }) => type === 'show-text')
}
