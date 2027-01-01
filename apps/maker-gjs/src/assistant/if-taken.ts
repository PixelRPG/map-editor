import { changesByTile, type Picture, type PixelChange, scaledUp, sideBySide } from '@pixelrpg/drawing'
import { bytesToBase64 } from '@pixelrpg/engine'

import { tilesOf } from '../services/picture-edits.ts'
import { changeOf, forCopy, picturesOf, type Proposal } from '../services/proposals.ts'
import { editedPictures } from '../services/sheet-file.ts'
import type { Asked } from './asked.ts'
import { areaAround, nearWords, tileAsked } from './tile-on-map.ts'
import { type Answer, Refusal } from './tool.ts'
import type { Workbench } from './workbench.ts'

/** Both pictures together are at most so wide. */
const WIDEST = { small: 640, full: 1280 } as const
const GAP = 8

/** A part of a map as it is and as if the person had taken the proposal `name`, side by side. Nothing is changed. */
export async function ifTaken(bench: Workbench, name: string, asked: Asked): Promise<Answer> {
  const proposal = forCopy(bench.proposals.find(name), bench.proposals.answerTo(name).place)
  if (proposal.clothes) {
    throw new Refusal(
      `"${name}" is for clothes, which nobody wears on a map before a game runs. Look at the paper on its figure.`,
    )
  }
  const tile = tileAsked(asked)
  const sheet = sheetWith(bench, proposal)
  return bench.onStage(async (stage) => {
    await stage.begin({ map: tile.map })
    const area = areaAround(stage, tile)
    const look = (): Picture => {
      const { pixels: data, width, height } = stage.look(area)
      return { data, width, height }
    }
    const before = look()
    if (sheet) await stage.putPicture(proposal.place.spriteSetId, sheet)
    const after = look()
    const near = nearWords(stage, area, tile)
    if (before.data.every((value, at) => value === after.data[at])) {
      return {
        text: `${near} Nothing would look different there with "${name}": its picture is not seen, or it has all of it.`,
      }
    }
    const { pictures } = bench
    const text = `${near} ${pictures === 'none' ? `It would look different there with "${name}".` : `Left as it is, right as if "${name}" was taken.`}`
    if (pictures === 'none') return { text }
    const scale = Math.max(1, Math.floor((WIDEST[pictures] - GAP) / 2 / before.width))
    const both = [before, after].map((picture) => scaledUp(picture, scale))
    return { text, pictures: [sideBySide(both, 2 * both[0].width + 2 * GAP, GAP)] }
  })
}

/** The whole sheet with the proposal in it, as an address; `null` where it has all of it already. */
function sheetWith({ store }: Workbench, proposal: Proposal): string | null {
  const now = store.pictures.readSheet(proposal.place.spriteSetId)
  if (!now) throw new Refusal(`The picture of "${proposal.called}" is not in the game any more, or cannot be read.`)
  const { spriteWidth: width, spriteHeight: height } = now.data
  const changes = new Map<number, PixelChange>()
  for (const { place, change: packed } of picturesOf(proposal)) {
    const change = changeOf(packed, proposal)
    const tiles = change ? changesByTile(change, 'columns' in place ? place.columns : 1, { width, height }) : []
    for (const [at, cells] of tiles) changes.set(tilesOf(place)[at], cells)
  }
  const image = editedPictures(now.image, now.data, [...changes.keys()], (_picture, id) => changes.get(id) ?? NOTHING)
  return image && `data:image/png;base64,${bytesToBase64(image)}`
}

const NOTHING: PixelChange = { cells: [] }
