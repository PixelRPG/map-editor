import { Component } from 'excalibur'
import type { DepthMode } from '../services/depth-sort.ts'

/**
 * Visual representation reference for an object entity — the
 * `spriteSetId` / `spriteId` / `animationId` triple the `visual`
 * component config carried, attached at spawn by `visualSpec.build`.
 *
 * Storing only the reference keeps the component data-only (no GPU
 * handles tied to the component lifetime).
 *
 * Known gap: `depth` is read by `applyActorDepth`, and the sprite fields only to
 * find what a figure walks with (`services/figure-picture.ts`). The graphic a
 * placement starts with is built from the DEFINITION, not from this
 * component: `spawn-placement.ts` calls `buildPlacementGraphic(def, …)`,
 * which finds the `visual` entry in `def.components` itself. So a
 * runtime sprite swap (writing this component and expecting the actor to
 * follow) does nothing; a state overlay rebuilds the graphic from the
 * effective definition instead (`entity/state-overlay.ts`). Closing the gap means routing the
 * graphic build through the component; tracked in TODO.md, "Engine /
 * runtime".
 */
export class SpriteRefComponent extends Component {
  constructor(
    public spriteSetId: string,
    public spriteId: number,
    public animationId?: string,
    /** Where the thing is drawn in the hero band; read by `applyActorDepth`. */
    public depth: DepthMode = 'sorted',
  ) {
    super()
  }
}
