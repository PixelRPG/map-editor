import { shippedPictureName } from '@pixelrpg/gjs/shipped-picture-names'
import { uiLocale } from '@pixelrpg/gjs/ui-locale'
import { gettext as _ } from 'gettext'

import type { AssistantStep } from './figure-door.ts'
import { type FigureStore, stepNow, takeFromFigure } from './figure-pictures.ts'
import { isPointsStep, pointsAt, takePointsBack } from './figure-points-step.ts'
import { spriteSetLabel } from './figures.ts'
import type { MovesStore } from './moves-in-game.ts'
import { nameOfPicture } from './picture-name.ts'
import { isStepsStep, movementAt, type StepsStep, takeStepsBack } from './steps-step.ts'

/** What the window says something with. */
export interface FigureToasts {
  showDeleted(words: string, offer: { undo(): void; left(): string }): void
  showToast(words: string): void
}

/** Tells whoever sits here what an assistant did to a figure or a picture, with an Undo. */
export function reportFigureStep(store: FigureStore & MovesStore, toasts: FigureToasts, step: AssistantStep): void {
  if (isStepsStep(step)) {
    reportSteps(store, toasts, step)
    return
  }
  const sheet = () => store.resource?.spriteSets.get(step.spriteSetId)?.data
  const say = (words: string, offer: { undo(): void; left(): string }) =>
    toasts.showDeleted(
      words.replace('%s', () => spriteSetLabel(step.spriteSetId, sheet())),
      offer,
    )
  if (isPointsStep(step)) {
    say(_('An assistant changed “Hand and head” of “%s”'), {
      undo: () => {
        if (takePointsBack(store, step)?.kind === 'changed')
          toasts.showToast(_('Hand or head was moved since, so it stays.'))
      },
      left: () => JSON.stringify(pointsAt(sheet()?.points, step.points.after)),
    })
    return
  }
  say(_('An assistant drew new pictures for “%s”'), {
    undo: () => {
      const problem = takeFromFigure(store, step)
      if (problem?.kind === 'used') toasts.showToast(_('The new pictures are still needed, so they stay.'))
      if (problem?.kind === 'changed') toasts.showToast(_('The new pictures were changed since, so they stay.'))
    },
    left: () => JSON.stringify(stepNow({ animations: sheet()?.characterAnimations ?? [] }, step)),
  })
}

/** The picture is called as on its drawing page. */
function reportSteps(store: FigureStore & MovesStore, toasts: FigureToasts, step: StepsStep): void {
  const { place } = step
  const name =
    nameOfPicture(store, place, uiLocale(), shippedPictureName) ??
    spriteSetLabel(place.spriteSetId, store.resource?.spriteSets.get(place.spriteSetId)?.data)
  toasts.showDeleted(
    _('An assistant drew steps for “%s”').replace('%s', () => name),
    {
      undo: () => {
        if (takeStepsBack(store, step)?.kind === 'changed')
          toasts.showToast(_('The steps were changed since, so they stay.'))
      },
      left: () => JSON.stringify(movementAt(store, place) ?? null),
    },
  )
}
