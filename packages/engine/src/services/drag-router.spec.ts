import { describe, expect, it } from '@gjsify/unit'

import type { EditorTool } from '../components/active-tool.component.ts'
import { type DragIntentQuery, isBrushTool, resolveDragIntent } from './drag-router.ts'

const base: DragIntentQuery = {
  editing: true,
  tool: 'pencil',
  blocked: false,
  source: 'mouse',
  framing: false,
  zones: false,
  onThing: false,
  onHouse: false,
  onEdge: false,
  onCorner: false,
  building: false,
  piece: false,
}

export default async () => {
  await describe('resolveDragIntent', async () => {
    await it('strokes with the two continuous tools', async () => {
      expect(resolveDragIntent({ ...base, tool: 'pencil' })).toBe('stroke')
      expect(resolveDragIntent({ ...base, tool: 'eraser' })).toBe('stroke')
    })

    await it('pans with the select tool', async () => {
      // The one the spec names explicitly (TERRAIN.md §6.3): select is
      // how you move the map while a brush is armed.
      expect(resolveDragIntent({ ...base, tool: 'select' })).toBe('pan')
    })

    await it('moves a thing with the select tool and the mouse, and nothing else does', async () => {
      const onThing = { ...base, tool: 'select', onThing: true } as const
      expect(resolveDragIntent(onThing)).toBe('move')
      expect(resolveDragIntent({ ...onThing, zones: true, blocked: true })).toBe('move')
      for (const source of ['finger', 'middle', 'right'] as const) {
        expect(resolveDragIntent({ ...onThing, source })).toBe('pan')
      }
      expect(resolveDragIntent({ ...onThing, tool: 'pencil' })).toBe('stroke')
      expect(resolveDragIntent({ ...onThing, editing: false })).toBe('pan')
    })

    await it('moves a marked house with the select tool, with the mouse, a finger or after a hold', async () => {
      const onHouse = { ...base, tool: 'select', onHouse: true } as const
      for (const source of ['mouse', 'finger', 'held'] as const) {
        expect(resolveDragIntent({ ...onHouse, source })).toBe('move')
      }
      expect(resolveDragIntent({ ...onHouse, source: 'middle' })).toBe('pan')
      expect(resolveDragIntent({ ...onHouse, tool: 'pencil' })).toBe('stroke')
      expect(resolveDragIntent({ ...onHouse, editing: false })).toBe('pan')
    })

    await it('takes an edge of the map with every tool, with the mouse or a finger', async () => {
      const onEdge = { ...base, tool: 'select', onEdge: true } as const
      expect(resolveDragIntent(onEdge)).toBe('edge')
      expect(resolveDragIntent({ ...onEdge, source: 'finger' })).toBe('edge')
      expect(resolveDragIntent({ ...onEdge, onThing: true })).toBe('move')
      expect(resolveDragIntent({ ...onEdge, source: 'middle' })).toBe('pan')
      for (const tool of ['pencil', 'eraser', 'fill', 'eyedropper', 'object'] as const) {
        expect(resolveDragIntent({ ...onEdge, tool })).toBe('edge')
      }
    })

    await it('pans with the point tools', async () => {
      // A dragged bucket would flood-fill once per crossed cell, a
      // dragged object brush would scatter a placement per cell.
      expect(resolveDragIntent({ ...base, tool: 'fill' })).toBe('pan')
      expect(resolveDragIntent({ ...base, tool: 'object' })).toBe('pan')
    })

    await it('frames a piece of the map with Pick and the mouse, or a finger that was held', async () => {
      expect(resolveDragIntent({ ...base, tool: 'eyedropper' })).toBe('frame')
      expect(resolveDragIntent({ ...base, tool: 'eyedropper', source: 'finger' })).toBe('pan')
      expect(resolveDragIntent({ ...base, tool: 'eyedropper', zones: true })).toBe('pan')
      for (const tool of ['select', 'pencil', 'eyedropper'] as const) {
        expect(resolveDragIntent({ ...base, tool, source: 'held', framing: true })).toBe('frame')
      }
    })

    await it('carries a piece in the hand, whatever layer is chosen', async () => {
      expect(resolveDragIntent({ ...base, piece: true })).toBe('carry')
      expect(resolveDragIntent({ ...base, piece: true, source: 'finger', blocked: true })).toBe('carry')
      expect(resolveDragIntent({ ...base, piece: true, zones: true })).toBe('stroke')
    })

    await it('pans with the middle and the right button, whatever is in the hand', async () => {
      expect(resolveDragIntent({ ...base, source: 'middle' })).toBe('pan')
      expect(resolveDragIntent({ ...base, source: 'right' })).toBe('pan')
      expect(resolveDragIntent({ ...base, source: 'middle', piece: true })).toBe('pan')
      expect(resolveDragIntent({ ...base, source: 'middle', tool: 'eyedropper' })).toBe('pan')
    })

    await it('pans while the editor is not live', async () => {
      // A Test run: the tools are armed in the chrome but inert, and
      // the drag has to stay the camera pan a run has always had.
      expect(resolveDragIntent({ ...base, editing: false })).toBe('pan')
    })

    await it('pans over a locked layer rather than doing nothing', async () => {
      // Refusing the edit is right (§7.3); refusing the gesture too
      // would leave a map whose active layer is padlocked unscrollable.
      expect(resolveDragIntent({ ...base, blocked: true })).toBe('pan')
    })
  })

  await describe('isBrushTool', async () => {
    await it('admits exactly the pencil and the eraser', async () => {
      const tools: EditorTool[] = ['select', 'pencil', 'eraser', 'fill', 'eyedropper', 'object']
      expect(tools.filter(isBrushTool).join(' ')).toBe('pencil eraser')
    })
  })
}
