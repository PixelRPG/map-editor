import type Gtk from '@girs/gtk-4.0'
import type { Picture, Size } from '@pixelrpg/drawing'
import { type ComponentRefOptions, type GameAround, presentPictureDialog, type ProposalSource } from '@pixelrpg/gjs'

import { drawingAround } from './drawing-around.ts'
import { type DrawingPlace, keepDrawing } from './own-drawings.ts'
import type { ProjectStore } from './project-store.ts'
import { sheetNow } from './sheet-now.ts'
import { UnfinishedDrawing } from './unfinished-drawing.ts'

type OnDrawn = Parameters<NonNullable<ComponentRefOptions['drawPicture']>>[1]

/** For who asks for a certain picture. */
export interface DrawingWish {
  /** As large as a tile of the game without it. */
  readonly size?: Size
  /** Whose picture it will be; it stands above the page. */
  readonly name?: string
  /** What stands above the page in place of `name`, which is also where an unfinished drawing is found. */
  readonly title?: string
  /** What the assistant proposes for it. */
  readonly proposal?: ProposalSource
  /** Whether it is to be ground: then it is seen as it lies, side by side with itself. */
  readonly isGround?: boolean
  /**
   * Puts the pictures somewhere else than on the sheet of the drawings, `null` for each that is as it was
   * at the beginning. Answers where the first one is; `null` when it failed, and the page stays.
   */
  keep?(pictures: ReadonlyArray<Picture | null>, around: GameAround): Promise<DrawingPlace | null>
}

/** One of several pictures somebody draws together, all of them of the size of the wish. */
export interface WishedPicture {
  /** What it shows, in the language of the person: "Front". */
  readonly name: string
  /** Lies faintly below, to draw along it. Never part of what is kept. */
  readonly below?: Picture
  /** To go on with; empty without it. */
  readonly start?: Picture
}

/** For who asks for pictures that belong together, a figure from the front, the side and the back. */
export interface DrawingsWish extends DrawingWish {
  keep: NonNullable<DrawingWish['keep']>
  readonly pictures: readonly WishedPicture[]
  /**
   * The id of what they are drawn for. What was not finished comes back only
   * there: the hat of a child does not turn up among its boots.
   */
  readonly id?: string
}

/** Let the person draw a picture, or several, and put them into the game when they are done. Nothing happens where nothing changed. */
export async function drawPicture(
  store: ProjectStore,
  parent: Gtk.Widget,
  onDrawn: OnDrawn,
  wish: DrawingWish | DrawingsWish = {},
): Promise<void> {
  const resource = store.resource
  if (!resource) return
  const { ramps, around } = await drawingAround(store)
  // Meanwhile another game was opened, or the place that asked is gone.
  if (store.resource !== resource || !parent.get_root()) return
  const size = wish.size ?? around.tile
  const papers = papersOf(wish, resource.path)
  presentPictureDialog(parent, {
    size,
    name: wish.title ?? wish.name,
    proposal: wish.proposal,
    papers: papers.map(({ draft, ...paper }) => ({ ...paper, unfinished: draft.read(size) })),
    ramps,
    around: wish.isGround ? { ...around, isGround: true } : around,
    onDrawn: (at, picture) => papers[at].draft.write(picture),
    async onDone(pictures) {
      const forget = () => {
        for (const { draft } of papers) draft.forget()
      }
      if (pictures.every((picture) => !picture)) {
        forget()
        return true
      }
      // It stays kept beside its own game, and the page begins with it there.
      if (store.resource !== resource) return true
      const place = await keep(store, wish, pictures, around)
      if (!place) return false
      forget()
      const sheet = store.resource === resource && sheetNow(store, place.spriteSetId)
      if (sheet) onDrawn(place, sheet)
      return true
    },
  })
}

interface WishedPaper extends Partial<WishedPicture> {
  readonly draft: UnfinishedDrawing
}

function papersOf(wish: DrawingWish | DrawingsWish, projectPath: string): WishedPaper[] {
  if (!('pictures' in wish)) return [{ draft: new UnfinishedDrawing(projectPath) }]
  const { id = '', name = '' } = wish
  return wish.pictures.map((picture) => ({
    ...picture,
    draft: new UnfinishedDrawing(projectPath, [id, name, picture.name]),
  }))
}

async function keep(
  store: ProjectStore,
  wish: DrawingWish,
  pictures: ReadonlyArray<Picture | null>,
  around: GameAround,
): Promise<DrawingPlace | null> {
  if (wish.keep) return wish.keep(pictures, around)
  return pictures[0] && keepDrawing(store, pictures[0])
}
