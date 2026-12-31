import { describe, expect, it } from '@gjsify/unit'
import { GROUND_PIECES } from '@pixelrpg/drawing'
import { TERRAIN_PRESETS, TerrainPreset } from '@pixelrpg/engine'

export default async () => {
  await describe('the pieces of a ground', async () => {
    await it('are drawn in the order in which the engine looks for them on a sheet', async () => {
      const preset = TERRAIN_PRESETS.find((spec) => spec.preset === TerrainPreset.Blob47)
      expect(preset?.cells.map(({ mask }) => mask)).toStrictEqual([...GROUND_PIECES])
    })
  })
}
