import {
  type Actor,
  Color,
  type Graphic,
  GraphicsGroup,
  type GraphicsGrouping,
  Polygon,
  Rectangle,
  vec,
} from 'excalibur'
import type { MapResource } from '../resource/MapResource.ts'
import { figureAnchorY } from '../services/actor-tile.ts'
import { MovingSprite } from '../services/moving-sprite.ts'
import { renewFigure, standingPicture } from '../services/figure-picture.ts'
import { RimmedRectangle } from '../services/rimmed-rectangle.ts'
import type { ComponentData, EntityDefinition, Facing } from '../types/data/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import type { ComponentSpecRegistry } from './component-spec.ts'
import { presenceCondition } from './presence-condition.ts'
import { BUILT_IN_COMPONENT_SPECS } from './registry.ts'
import { buildVisualGraphic } from './visual-graphic.ts'

/**
 * Tile-like placement visuals — the single source for how an object
 * placement looks on the map: a tile-sized frame (the object accent
 * colour, same hue as the object hover border) holding either the
 * definition's appearance sprite, fitted into the cell where it is no larger
 * than one and else as large as it is in the game, or — for a
 * sprite-less definition — a flag where the hero begins, else a diamond marker in the dominant marker
 * component's colour ("a sign for the object type").
 *
 * Used by both the spawn pipeline (`spawn-placement.ts`) and the
 * object-tool hover ghost (`services/object-preview.ts`), so the
 * preview is pixel-identical to the placed result.
 */

/** Outline colour for a sprite-less placement carrying no marker component. */
const FALLBACK_MARKER_COLOR = '#ff9966'
/** What stands for a picture that is not there. */
const STAND_IN_COLOR = '#9a9996'
const FLAG_POLE_COLOR = '#3d3846'

/**
 * Priority order for a sprite-less placement that carries several
 * marker components — the first match's `editor.markerColor` wins.
 * Preserves the pre-refactor per-kind colours (teleport/item/spawn-point
 * /npc/event), now derived from the components instead of a `kind`.
 */
const MARKER_PRIORITY = ['teleport', 'item', 'spawn-point', 'npc-route', 'dialogue', 'trigger'] as const

/** Resolve the marker colour for a component set (see {@link MARKER_PRIORITY}). */
export function markerColorFor(
  components: readonly ComponentData[],
  registry: ComponentSpecRegistry = BUILT_IN_COMPONENT_SPECS,
): string {
  const types = new Set(components.map((c) => c.type))
  for (const t of MARKER_PRIORITY) {
    const color = types.has(t) ? registry[t]?.editor.markerColor : undefined
    if (color) return color
  }
  return FALLBACK_MARKER_COLOR
}

/**
 * Contain-fit scale factor: the largest factor that fits `width × height`
 * inside `maxWidth × maxHeight` preserving aspect. May scale up (a tiny
 * item icon grows to cell size) as well as down (an NPC sheet cell
 * shrinks into the tile grid). Returns 1 for degenerate inputs.
 */
export function fitContainScale(width: number, height: number, maxWidth: number, maxHeight: number): number {
  if (width <= 0 || height <= 0 || maxWidth <= 0 || maxHeight <= 0) return 1
  return Math.min(maxWidth / width, maxHeight / height)
}

/**
 * Inset between the cell frame and the sprite, so the sprite reads as
 * "slightly smaller than a tile, inside a frame". 1px on 16px tiles,
 * scales with the tile size.
 */
export function frameInset(tileWidth: number, tileHeight: number): number {
  return Math.max(1, Math.round(Math.min(tileWidth, tileHeight) * 0.07))
}

/** The picture of a thing: its `visual`, or for somebody with an initial facing how they stand that way. */
function pictureOf(components: readonly ComponentData[], mapResource: MapResource): Graphic | null {
  const visual = components.find((c) => c.type === 'visual')
  if (!visual) return null
  const { spriteSetId, spriteId, animationId } = visual
  const facing = components.find((c) => c.type === 'npc-route')?.facing as Facing | undefined
  const standing =
    facing && typeof spriteSetId === 'string'
      ? standingPicture(
          {
            spriteSetId,
            spriteId: typeof spriteId === 'number' ? spriteId : 0,
            animationId: typeof animationId === 'string' ? animationId : undefined,
          },
          facing,
          mapResource,
        )
      : null
  return standing ?? buildVisualGraphic(visual, mapResource)
}

/** Whether it is to be seen in a run. Its picture may still be on the way from whoever leads, or its file be gone. */
function hasLook(components: readonly ComponentData[]): boolean {
  return Boolean(components.find(({ type }) => type === 'visual')?.spriteSetId)
}

/** Somebody rather than something: they can walk, or wear a sheet with the pictures for it. A tall door or tree is neither. */
function isFigure(components: readonly ComponentData[], mapResource: MapResource): boolean {
  if (components.some(({ type }) => type === 'movement')) return true
  const spriteSetId = components.find(({ type }) => type === 'visual')?.spriteSetId
  if (typeof spriteSetId !== 'string') return false
  return (mapResource.getSpriteSetResource(spriteSetId)?.data?.characterAnimations?.length ?? 0) > 0
}

/** One flat piece of a marker, its corners on a 16 × 16 cell. */
export interface MarkerShape {
  readonly color: string
  readonly points: readonly (readonly [x: number, y: number])[]
}

/**
 * The sign for a thing without a picture, for whoever draws it: the map here,
 * the palette in GTK. A flag where the hero begins, because a diamond says
 * nothing to somebody who did not put it there; a diamond for the rest.
 */
export function markerShapes(
  components: readonly ComponentData[],
  registry: ComponentSpecRegistry = BUILT_IN_COMPONENT_SPECS,
): MarkerShape[] {
  const color = markerColorFor(components, registry)
  const isStart = components.some(({ type, spawnId = 'player' }) => type === 'spawn-point' && spawnId === 'player')
  if (!isStart)
    return [
      {
        color,
        points: [
          [8, 4],
          [12, 8],
          [8, 12],
          [4, 8],
        ],
      },
    ]
  return [
    {
      color: FLAG_POLE_COLOR,
      points: [
        [4, 2],
        [6, 2],
        [6, 14],
        [4, 14],
      ],
    },
    {
      color,
      points: [
        [6, 2],
        [13, 5.5],
        [6, 9],
      ],
    },
  ]
}

/** {@link markerShapes} in the middle of a tile. */
function markerGraphics(shapes: readonly MarkerShape[], tileWidth: number, tileHeight: number): GraphicsGrouping[] {
  const unit = Math.min(tileWidth, tileHeight) / 16
  return shapes.map(({ color, points }) => {
    const left = Math.min(...points.map(([x]) => x))
    const top = Math.min(...points.map(([, y]) => y))
    return {
      offset: vec(tileWidth / 2 + (left - 8) * unit, tileHeight / 2 + (top - 8) * unit),
      graphic: new Polygon({
        points: points.map(([x, y]) => vec((x - left) * unit, (y - top) * unit)),
        color: Color.fromHex(color),
      }),
    }
  })
}

const frames = new WeakMap<MapResource, Rectangle>()
const dashedFrames = new WeakMap<MapResource, Rectangle>()

/** How much of its picture shows in the editor for a thing that is not always there. */
const SOMETIMES_THERE_OPACITY = 0.5

/**
 * The editor's frame around a thing. All of a map share one: each is a canvas of
 * its own, and drawing two thousand of them was a quarter of the time it took to
 * open a large map. `isDashed` for a thing that is not always there.
 */
function cellFrame(mapResource: MapResource, width: number, height: number, isDashed: boolean): Rectangle {
  const shared = isDashed ? dashedFrames : frames
  const known = shared.get(mapResource)
  if (known?.width === width && known.height === height) return known
  const frame = new Rectangle({
    width,
    height,
    color: Color.Transparent,
    strokeColor: Color.fromHex(EDITOR_CONSTANTS.HOVER_OBJECT_BORDER_COLOR),
    lineWidth: 1,
    lineDash: isDashed ? [2, 2] : [],
  })
  shared.set(mapResource, frame)
  return frame
}

/** Whether nobody sees the thing in the game, whatever happens there: a hidden spot, a hidden door, the start. */
export function isUnseenInPlay({ components, states = [] }: EntityDefinition): boolean {
  const lists = [components, ...states.map((state) => state.components ?? [])]
  return !lists.some((list) => list.some(({ type, spriteSetId }) => type === 'visual' && Boolean(spriteSetId)))
}

/** Options for {@link buildPlacementGraphic}. */
export interface PlacementGraphicOptions {
  /**
   * Runtime (playtest) mode: drop the editor-only cell frame, and render
   * *nothing* for a sprite-less placement (spawn-point / teleport /
   * trigger markers are editor chrome — the player must not see the
   * diamonds), and a plain block for one whose picture is missing. In editor mode (default) the frame + marker/sprite show.
   */
  runtime?: boolean
  /** Without the frame of the editor: something else is drawn around it. */
  isBare?: boolean
  /** Half see-through, for one that is not there. Without an answer it is so for whatever is only there at times. */
  isFaint?: boolean
}

/**
 * Build the tile-like graphic for one resolved placement definition:
 * a `GraphicsGroup` of [cell frame, content]. Content is the `visual`
 * component's sprite/animation, fitted into the framed cell or larger than it, or
 * the type-coloured diamond marker when no sprite resolves.
 *
 * In `runtime` mode the editor cell frame is dropped and a marker-only
 * placement renders as an empty group (invisible) — so a playtest shows
 * just the actual sprites, not the editor's frames + logic markers.
 *
 * The group's local bounds are exactly `tileWidth × tileHeight`, so an
 * anchor of (0.5, 0.5) centres it on a tile-centre actor and (0, 0)
 * pins it to a tile origin (the hover ghost).
 */
export function buildPlacementGraphic(
  def: EntityDefinition,
  mapResource: MapResource,
  tileWidth: number,
  tileHeight: number,
  registry: ComponentSpecRegistry = BUILT_IN_COMPONENT_SPECS,
  options: PlacementGraphicOptions = {},
): GraphicsGroup {
  const members: GraphicsGrouping[] = []
  // Editor-only cell frame — omitted in runtime so the player sees no
  // outline around placed objects.
  // One that is only there at times looks like it: in the game it may not be where it stands here.
  const isFaint = !options.runtime && (options.isFaint ?? presenceCondition(def.components) !== undefined)
  const hasFrame = !options.runtime && !options.isBare
  if (hasFrame) {
    members.push({ offset: vec(0, 0), graphic: cellFrame(mapResource, tileWidth, tileHeight, isFaint) })
  }

  const sprite = pictureOf(def.components, mapResource)
  if (sprite && options.runtime) {
    // In play the sprite keeps its sheet pixels (scale 1), exactly like the
    // player actor: a contain-fit into the tile would draw a 16×32 cell at
    // 14/32 and make its pixels finer than the map's. The group is the
    // sprite's own size; `applyPlacementGraphic` says where it is held.
    members.push({ offset: vec(0, 0), graphic: sprite })
  } else if (sprite && (sprite.width > tileWidth || sprite.height > tileHeight)) {
    // As large as in the game, and held at the same point. Not part of the bounds: the tile
    // below it stays what the group is placed by.
    const stands = isFigure(def.components, mapResource)
    const heldAt = stands ? figureAnchorY(sprite.height, tileHeight) : 0.5
    const offset = vec((tileWidth - sprite.width) / 2, tileHeight / 2 - sprite.height * heldAt)
    members.push({ offset, graphic: sprite, useBounds: false })
  } else if (sprite) {
    const inset = frameInset(tileWidth, tileHeight)
    const scale = fitContainScale(sprite.width, sprite.height, tileWidth - 2 * inset, tileHeight - 2 * inset)
    sprite.scale = vec(scale, scale)
    // sprite.width / .height include the scale from here on.
    members.push({
      offset: vec((tileWidth - sprite.width) / 2, (tileHeight - sprite.height) / 2),
      graphic: sprite,
    })
  } else if (options.runtime) {
    // Better a plain block than somebody nobody sees and everybody bumps into.
    if (hasLook(def.components)) {
      // With a rim, or it would be lost on paving of the same grey.
      const block = { width: tileWidth, height: tileHeight, color: Color.fromHex(STAND_IN_COLOR), lineWidth: 0 }
      members.push({ offset: vec(0, 0), graphic: new RimmedRectangle(block) })
    }
  } else {
    // Sprite-less placement: the editor marker. Skipped in
    // runtime — spawn-point / teleport / trigger placements are
    // invisible logic in-game, so the group renders empty.
    members.push(...markerGraphics(markerShapes(def.components, registry), tileWidth, tileHeight))
  }
  if (isFaint) for (const { graphic } of members.slice(hasFrame ? 1 : 0)) graphic.opacity = SOMETIMES_THERE_OPACITY

  return new GraphicsGroup({ members })
}

/**
 * (Re)apply a placement actor's tile-like graphic for the given mode.
 * Shared by `buildPlacementEntity` (spawn, and both ends of a run), a late
 * picture (`MapScene.refreshPlacementGraphicsForMode`) and the state-overlay
 * rebuild. In runtime a placement has no editor chrome (frame + logic markers).
 */
export function applyPlacementGraphic(
  actor: Actor,
  def: EntityDefinition,
  mapResource: MapResource,
  registry: ComponentSpecRegistry = BUILT_IN_COMPONENT_SPECS,
  options: PlacementGraphicOptions = {},
): void {
  const mapData = mapResource.mapData
  const tileWidth = mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
  const tileHeight = mapData?.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
  const picture = buildPlacementGraphic(def, mapResource, tileWidth, tileHeight, registry, options)
  const stands = options.runtime && isFigure(def.components, mapResource)
  const cell = { x: Math.floor(actor.pos.x / tileWidth), y: Math.floor(actor.pos.y / tileHeight) }
  for (const member of picture.members) {
    const graphic = 'graphic' in member ? member.graphic : member
    if (graphic instanceof MovingSprite) graphic.cell = cell
  }
  actor.graphics.use(picture)
  actor.graphics.anchor = vec(0.5, stands ? figureAnchorY(picture.height, tileHeight) : 0.5)
  renewFigure(actor, mapResource)
}
