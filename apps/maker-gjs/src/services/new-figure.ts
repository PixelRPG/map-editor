import { type ComponentData, type EntityDefinition, N_ } from '@pixelrpg/engine'

import { withCastMembership } from './cast-membership.ts'
import { ENTITY_TEMPLATES } from './entity-templates.ts'
import { seedThing, type ThingPicture } from './new-thing.ts'

/**
 * What "New character" offers. None is a kind of its own in the game: a pet is
 * a person without words whose one step is "Comes along".
 */
export type FigureKind = 'hero' | 'person' | 'pet'

/** One of them as a card, its words as msgids. */
export interface FigureKindCard {
  readonly kind: FigureKind
  readonly label: string
  readonly description: string
  readonly icon: string
}

const HERO: FigureKindCard = {
  kind: 'hero',
  label: N_('Hero'),
  description: N_('You play this one.'),
  icon: 'avatar-default-symbolic',
}

const OTHER_HERO: FigureKindCard = {
  ...HERO,
  label: N_('Another hero'),
  description: N_('Somebody else you can play.'),
}

const OTHERS: readonly FigureKindCard[] = [
  {
    kind: 'person',
    label: N_('Person'),
    description: N_('A person who talks to your hero and can walk around.'),
    icon: 'system-users-symbolic',
  },
  {
    kind: 'pet',
    label: N_('Pet'),
    description: N_('Comes along as soon as your hero talks to it.'),
    icon: 'emote-love-symbolic',
  },
]

/** The cards in the order one sees them: a game has one hero, so with one there it is the others that are missing. */
export function figureKinds(hasHero: boolean): readonly FigureKindCard[] {
  return hasHero ? [...OTHERS, OTHER_HERO] : [HERO, ...OTHERS]
}

/** `looks` with the one the hero wears last: a second figure that looks the same is what nobody wants first. */
export function heroLookLast<T extends { readonly id: string }>(looks: readonly T[], heroLook: string | null): T[] {
  return [...looks.filter(({ id }) => id !== heroLook), ...looks.filter(({ id }) => id === heroLook)]
}

/** The animals among the figures that come with the app: what a pet looks like first. */
const ANIMALS: readonly string[] = ['beetle', 'owl']

/**
 * What a new one of `kind` can look like, the most fitting first: a hero one of
 * the `sheets` of the game, the others one of the `figures` that come with the
 * app. The `heroLook` is last: it can be one of the sheets and one that comes with the app.
 */
export function looksFor<T extends { readonly id: string }>(
  kind: FigureKind,
  sheets: readonly T[],
  figures: readonly T[],
  heroLook: string | null,
): T[] {
  const isAnimal = ({ id }: T) => ANIMALS.includes(id)
  const fitting =
    kind === 'pet' ? [...figures.filter(isAnimal), ...figures.filter((figure) => !isAnimal(figure))] : figures
  const order = kind === 'hero' ? [...sheets, ...fitting] : [...fitting, ...sheets]
  // One that is in the game already is there twice.
  const once = order.filter(({ id }, at) => order.findIndex((each) => each.id === id) === at)
  return heroLookLast(once, heroLook)
}

/** A person or a pet called `name` for the characters of the game, who shows the picture it has. */
export function newFigure(kind: 'person' | 'pet', id: string, name: string, picture: ThingPicture): EntityDefinition {
  const template = ENTITY_TEMPLATES.find((each) => each.id === 'npc')
  if (!template) throw new Error('The template of a person is missing')
  const components = kind === 'pet' ? petComponents(template.components) : template.components
  const figure = seedThing(id, { ...template, components }, name, picture)
  // Without this it stands on the picture in the list, which some sheets draw from behind.
  const looking = (component: ComponentData) =>
    component.type === 'visual' ? { ...component, animationId: 'idle-down' } : component
  return withCastMembership({ ...figure, components: figure.components.map(looking) }, true)
}

function petComponents(components: readonly ComponentData[]): ComponentData[] {
  const comesAlong = { id: 'friend-join-1', type: 'friend-join', target: 'this', helps: true }
  return [
    ...components.filter(({ type }) => type !== 'dialogue' && type !== 'trigger'),
    { type: 'actions', actions: [comesAlong] },
    { type: 'trigger', on: 'action-button' },
  ]
}
