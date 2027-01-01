/** The widget half of `picture-row.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import type { SpriteSetData } from '@pixelrpg/engine'
import { until, watched } from '@pixelrpg/engine/until'

import { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource.ts'
import { textureOf } from '../cast/drawing-picture.ts'
import { pictureRow } from './picture-row.ts'

export { hasDisplay } from './pixel-probe.ts'

/** What the row says of the set "bell", by whether the page knows its name and whether its picture is there. */
export async function saysOf({ isListed, isThere }: { isListed: boolean; isThere: boolean }): Promise<string> {
  Adw.init()
  const data = {
    id: 'bell',
    name: 'My bell',
    spriteWidth: 4,
    spriteHeight: 4,
    columns: 1,
    rows: 1,
    sprites: [{ id: 0, col: 0, row: 0 }],
  } as unknown as SpriteSetData
  const sheet = GdkSpriteSetResource.fromTexture(
    data,
    textureOf({ data: new Uint8Array(64).fill(90), width: 4, height: 4 }),
  )
  const pictureSheet = watched(async () => (isThere ? sheet : null))
  const { row, show } = pictureRow({
    refOptions: () => ({
      appearances: isListed ? [{ value: 'bell', label: 'Bell' }] : [],
      pictureSheet,
    }),
    setKey: 'spriteSetId',
    fullView: false,
    onPick() {},
  })
  show({ type: 'visual', spriteSetId: 'bell', spriteId: 0 })
  await until(pictureSheet.isAnswered)
  return row.get_subtitle() ?? ''
}
