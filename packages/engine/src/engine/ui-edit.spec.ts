import { describe, expect, it } from '@gjsify/unit'
import { EventEmitter } from 'excalibur'

import type { ResolvedUiSkin } from '../services/ui-skin.ts'
import type { UiSetPayload } from '../sync/project-operations.ts'
import { parseProjectSnapshot, serializeProjectSnapshot } from '../sync/project-snapshot.ts'
import { captureProjectSnapshot } from '../sync/snapshot-capture.ts'
import { EngineEvent, type EngineEventMap, type GameProjectData } from '../types/index.ts'
import type { Engine } from '../engine.ts'
import { applyUiEdit } from './ui-edit.ts'

function setup() {
  const data = {} as GameProjectData
  const events = new EventEmitter<EngineEventMap>()
  const seen: ResolvedUiSkin[] = []
  events.on(EngineEvent.UI_SKIN_CHANGED, ({ skin }) => seen.push(skin))
  return { data, seen, edit: (payload: UiSetPayload) => applyUiEdit(data, events, payload) }
}

export default async () => {
  await describe('UI_SKIN_CHANGED', async () => {
    await it('fires once per change, with the complete skin', async () => {
      const { data, seen, edit } = setup()
      edit({ section: 'skin', value: { base: 'plain', tint: '#336699' } })
      edit({ section: 'skin', value: { base: 'plain', tint: '#336699' } })
      expect(seen).toHaveLength(1)
      expect(seen[0].tint).toBe('#336699')
      expect(seen[0].insets).toBe(8)
      expect(data.ui).toStrictEqual({ skin: { base: 'plain', tint: '#336699' } })

      edit({ section: 'skin', value: null })
      edit({ section: 'skin', value: null })
      expect(seen).toHaveLength(2)
      expect(seen[1].tint).toBe(null)
    })

    await it('stays silent when the look is the same, the value malformed or the section unknown', async () => {
      const { seen, edit } = setup()
      edit({ section: 'skin', value: { base: 'plain', insets: 8, edges: 'tile' } })
      edit({ section: 'skin', value: { base: 'plain', tint: 'red' } })
      edit({ section: 'hud', value: {} } as unknown as UiSetPayload)
      expect(seen).toHaveLength(0)
    })

    await it('reaches a late joiner through the snapshot', async () => {
      const { data, edit } = setup()
      Object.assign(data, { maps: [], spriteSets: [] })
      edit({ section: 'skin', value: { base: 'plain', tint: '#336699' } })
      const snapshot = await captureProjectSnapshot({ gameProjectResource: { data } } as unknown as Engine)
      if (!snapshot) throw new Error('no snapshot')
      const joined = parseProjectSnapshot(serializeProjectSnapshot(snapshot))
      expect(joined.project.ui).toStrictEqual({ skin: { base: 'plain', tint: '#336699' } })
    })
  })
}
