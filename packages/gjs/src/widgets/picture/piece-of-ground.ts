import { joinedPicture, type MovingWay, NEIGHBOURS_OF, type MovingSpeed, type Picture } from '@pixelrpg/drawing'
import { pictureStepAt, pictureSteps, untilNextStep } from '@pixelrpg/engine'

import { type Moment, momentsToChoose } from './picture-moves.ts'

/** A card is looked at for a moment, and steps of many different lengths meet again late. */
const MOST_MOMENTS = 24

/** A small piece of a ground, as its brush lays it: one sees on a card that the whole pond flows. */
export class PieceOfGround {
  /** As it stands still. */
  readonly picture: Picture
  private readonly _tiles: readonly Picture[]
  private readonly _known = new Map<string, readonly Moment[]>()

  constructor(
    tiles: readonly (Picture | null)[],
    private readonly _columns: number,
    private readonly _isOwnGround = false,
  ) {
    const some = tiles.find((tile) => tile !== null)
    if (!some) throw new RangeError('a piece of ground needs a picture')
    const { width, height } = some
    const nothing: Picture = { width, height, data: new Uint8Array(width * height * 4) }
    this._tiles = tiles.map((tile) => tile ?? nothing)
    this.picture = joinedPicture(this._tiles, _columns)
  }

  isKnown(way: MovingWay, speed: MovingSpeed): boolean {
    return this._known.has(`${way} ${speed}`)
  }

  /** All of it each time one of its pictures takes another step, each as the next cell on a map would. */
  moments(way: MovingWay, speed: MovingSpeed): readonly Moment[] {
    const name = `${way} ${speed}`
    const known = this._known.get(name) ?? this._worked(way, speed)
    this._known.set(name, known)
    return known
  }

  private _worked(way: MovingWay, speed: MovingSpeed): readonly Moment[] {
    const worked = new Map(
      [...new Set(this._tiles)].map((tile) => {
        const moments = momentsToChoose(tile, { way, speed }, this._isOwnGround)
        return [
          tile,
          {
            moments,
            steps: pictureSteps(
              moments.map(({ ms: duration }) => ({ duration })),
              NEIGHBOURS_OF[way],
            ),
          },
        ]
      }),
    )
    const moving = [...worked.values()].filter(({ moments }) => moments.length > 0)
    const loopMs = Math.max(0, ...moving.map(({ steps }) => steps.loopMs))
    const all: Moment[] = []
    for (let ms = 0; ms < loopMs && all.length < MOST_MOMENTS; ) {
      const shown = this._tiles.map((tile, at) => {
        const { moments = [], steps } = worked.get(tile) ?? {}
        const cell = { x: at % this._columns, y: Math.floor(at / this._columns) }
        return moments.length > 0 && steps ? moments[pictureStepAt(steps, ms, cell)].picture : tile
      })
      const next = Math.min(loopMs - ms, ...moving.map(({ steps }) => untilNextStep(steps, ms)))
      all.push({ picture: joinedPicture(shown, this._columns), ms: next })
      ms += next
    }
    return all
  }
}
