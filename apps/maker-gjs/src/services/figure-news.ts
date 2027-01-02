import { gettext as _ } from 'gettext'

import { type FigureStore, type KeptStep, stepNow, takeFromFigure } from './figure-pictures.ts'
import { isPointsStep, type PointsStep, pointsAt, takePointsBack } from './figure-points-step.ts'
import { spriteSetLabel } from './figures.ts'

/** What the window says something with. */
export interface FigureToasts {
  showDeleted(words: string, offer: { undo(): void; left(): string }): void
  showToast(words: string): void
}

/** Tells whoever sits here what an assistant did to a figure, with an Undo. */
export function reportFigureStep(store: FigureStore, toasts: FigureToasts, step: KeptStep | PointsStep): void {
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
