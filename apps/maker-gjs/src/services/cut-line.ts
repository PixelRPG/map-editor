import type { PictureInGame, PixelChange } from '@pixelrpg/drawing'
import type { PaperStart } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

/** Says once for a figure, each time it is opened, that a step has no room for the uppermost row. */
export class CutLine {
  private isSaid = false
  private isDue = false

  /** `isCut`: whether a stroke, which is not in the picture yet, loses something in a step. */
  watched(game: PictureInGame, isCut: (change: PixelChange) => boolean): Pick<PaperStart, 'inGame' | 'remark'> {
    const change: PictureInGame['change'] = (cells) => {
      const isNow = !this.isSaid && isCut(cells)
      const isDone = game.change(cells)
      this.isDue = isNow && isDone
      return isDone
    }
    return {
      inGame: Object.create(game, { change: { value: change } }) as PictureInGame,
      remark: () => {
        if (!this.isDue) return null
        this.isDue = false
        this.isSaid = true
        return _('The steps have no room up there.')
      },
    }
  }
}
