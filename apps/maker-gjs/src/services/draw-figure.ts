import type Gtk from '@girs/gtk-4.0'
import { changeAlong, type PictureInGame } from '@pixelrpg/drawing'
import { type PaperStart, presentPictureDialog, type ReadWalk } from '@pixelrpg/gjs'
import { gettext as _, pgettext } from 'gettext'

import { listCharacterViewModels } from './cast-controller-view-model.ts'
import { following, inGame } from './draw-on-picture.ts'
import { drawingAround } from './drawing-around.ts'
import { canDrawFigure, type FigureFrame, figureWays } from './figure-ways.ts'
import type { FigurePlace } from './picture-edits.ts'
import { seenOn } from './picture-use-words.ts'
import type { ProjectStore } from './project-store.ts'
import { nameOfSide } from './side-names.ts'

/**
 * Let somebody draw on a figure the game has, from every side and in its steps.
 * Each stroke is in the game at once, and what is drawn on the figure that
 * stands goes along into its steps. Everybody who looks like that changes.
 */
export async function drawFigure(
  store: ProjectStore,
  parent: Gtk.Widget,
  { spriteSetId, name }: { readonly spriteSetId: string; readonly name: string },
): Promise<void> {
  const { resource, pictures } = store
  const { ramps, around } = await drawingAround(store)
  const data = resource?.spriteSets.get(spriteSetId)?.data
  if (!data || !canDrawFigure(data) || store.resource !== resource || !parent.get_root()) return
  const ways = figureWays(data.characterAnimations ?? [], (spriteId) => pictures.read({ spriteSetId, spriteId }))
  const cut = new CutLine(store)
  const papers = ways.flatMap(({ side, pictures: all, walk: frames }): PaperStart[] => {
    const walk = frames.length > 0 ? walkOf(store, spriteSetId, frames) : undefined
    return all.map(({ spriteId, along }, at) => {
      const place: FigurePlace = { spriteSetId, spriteId, along }
      return {
        name: nameOfSide(side),
        step: stepName(at),
        start: pictures.read(place),
        walk,
        ...cut.watched(place, inGame(store, place)),
      }
    })
  })
  const [first] = papers
  if (!first?.start) return
  const looks = listCharacterViewModels(store.data)
  const names = looks.filter((one) => one.spriteSetId === spriteSetId).map((one) => one.name)
  const isHero = looks.some((one) => one.isPlayer && one.spriteSetId === spriteSetId)
  presentPictureDialog(parent, {
    size: first.start,
    name,
    note: seenOn(names),
    papers,
    ramps,
    // The hero would stand beside themselves.
    around: isHero ? { ...around, hero: null } : around,
    follow: following(store, spriteSetId),
    onDone: async () => true,
  })
}

/** The walk as it is drawn now; the sheet is read once for all of its pictures. */
function walkOf({ pictures }: ProjectStore, spriteSetId: string, frames: readonly FigureFrame[]): ReadWalk {
  const spriteIds = [...new Set(frames.map(({ spriteId }) => spriteId))]
  return () => {
    const now = pictures.readTiles({ spriteSetId, spriteIds, columns: spriteIds.length }) ?? []
    return frames.flatMap(({ spriteId, mirrored, duration }) => {
      const picture = now[spriteIds.indexOf(spriteId)]
      return picture ? [{ picture, ms: duration, isMirrored: mirrored }] : []
    })
  }
}

function stepName(at: number): string {
  // Translators: a picture of somebody who stands still, on a small button beside "Step 1" and "Step 2".
  if (at === 0) return pgettext('picture of a figure', 'Stand')
  // Translators: a picture of somebody who walks, on a small button. %d is 1 for one foot, 2 for the other.
  return pgettext('picture of a figure', 'Step %d').replace('%d', String(at))
}

/** Says once for a figure, each time it is opened, that a step has no room for the uppermost row. */
class CutLine {
  private isSaid = false
  private isDue = false

  constructor(private readonly store: ProjectStore) {}

  watched(place: FigurePlace, game: PictureInGame): Pick<PaperStart, 'inGame' | 'remark'> {
    const { pictures } = this.store
    const isCut = (change: Parameters<PictureInGame['change']>[0]): boolean => {
      const standing = pictures.read(place)
      return place.along.some(({ spriteId, how }) => {
        const other = pictures.read({ ...place, spriteId })
        return !!standing && !!other && changeAlong(change, how, standing, other).isCut
      })
    }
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
