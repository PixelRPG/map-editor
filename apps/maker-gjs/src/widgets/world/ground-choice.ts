import type Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import { DEFAULT_LAYER_PLANE, fillOf, isSpriteRefSolid, type MapData } from '@pixelrpg/engine'
import { type PickerChoice, presentChoices, TerrainThumbnail } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { groundProblem, type GroundProblem, groundsOfSheet, showsGround } from '../../services/map-ground.ts'
import type { ProjectStore } from '../../services/project-store.ts'
import type { PictureRef } from '../../services/sheet-users.ts'
import { choiceOfSheet, type TilesetChoice } from './tileset-choice.ts'

const PICTURE_PX = 72
const PATCH_TILES = 9

/** What the list over a map offers. */
export interface GroundList {
  readonly grounds: readonly (PickerChoice & { readonly ref: PictureRef; readonly picture: Gdk.Paintable })[]
  /** The one the map has; `''` where none of the list is it. */
  readonly now: string
}

const problemText = (problem: GroundProblem): string =>
  problem.kind === 'holes'
    ? _('There are holes in the ground of this map. Fill them first.')
    : // Translators: %s is the name of a layer of the map, such as "Background".
      _('The layer “%s” is locked or hidden. Change that first.').replace('%s', () => problem.layer)

/** The grounds a map can have, those of its own sheets first, or why it can have no other. `null`: it is gone. */
export async function groundsFor(
  store: Pick<ProjectStore, 'resource' | 'mapDatas'>,
  mapId: string,
): Promise<GroundList | { readonly problem: string } | null> {
  const { resource } = store
  const map = resource?.maps.get(mapId)
  if (!resource || !map) return null
  map.syncShadowToMapData()
  const problem = groundProblem(map.mapData)
  if (problem) return { problem: problemText(problem) }
  const own = new Set(map.mapData.spriteSets?.map(({ id }) => id))
  const ids = [...resource.spriteSets.keys()].sort((a, b) => Number(own.has(b)) - Number(own.has(a)))
  const sheets = await Promise.all(ids.map((id) => choiceOfSheet(resource, id)))
  return listOf(
    map.mapData,
    sheets.filter((sheet) => sheet !== null),
    resource.spriteSets,
  )
}

function listOf(map: MapData, sheets: readonly TilesetChoice[], read: Parameters<typeof showsGround>[1]): GroundList {
  const tiles = map.layers.flatMap(({ plane = DEFAULT_LAYER_PLANE, sprites = [] }) =>
    plane === 'ground' ? sprites : [],
  )
  const old = fillOf(map)?.sprite
  let now = ''
  const offered = sheets.map(({ id, name: heading, floors }) => {
    const data = read.get(id)?.data
    const can = new Set(data && groundsOfSheet(data).map(({ spriteId }) => spriteId))
    return floors.flatMap(({ spriteId, name, paintable: picture }) => {
      if (!name || !can.has(spriteId)) return []
      const ref = { spriteSetId: id, spriteId }
      const value = `${id}#${spriteId}`
      const shows = showsGround(ref, read)
      const isNow = old !== undefined && shows(old)
      if (isNow) now = value
      // From then on a path of it is ground like all the rest, for a tile is all that a map knows.
      const isThere = !isNow && tiles.some(shows)
      const detail = [
        isSpriteRefSolid(data?.sprites.find((sprite) => sprite.id === spriteId)) ? _('Nobody can walk on it.') : [],
        isThere ? _('Is on this map already. You cannot tell the two apart then.') : [],
      ]
        .flat()
        .join('\n')
      return [{ value, label: name, heading, detail, ref, picture }]
    })
  })
  const groups = offered.filter((grounds) => grounds.length > 0)
  // One sheet needs no name.
  const grounds = groups.length > 1 ? groups.flat() : groups.flat().map((ground) => ({ ...ground, heading: '' }))
  return { grounds, now }
}

/** The list of grounds, each as it lies: a tap lays it. */
export function presentGrounds(parent: Gtk.Widget, { grounds, now }: GroundList, onChoose: (ref: PictureRef) => void) {
  const of = (value: string) => grounds.find((ground) => ground.value === value)
  presentChoices(
    parent,
    {
      title: _('Ground of the map'),
      choices: () => grounds,
      emptyText: _('This game has no tiles that can be ground yet.'),
      choicePicture: (value) => patchOf(of(value)?.picture ?? null),
    },
    now,
    (value) => {
      const ground = of(value)
      if (ground && value !== now) onChoose(ground.ref)
    },
  )
}

function patchOf(picture: Gdk.Paintable | null): Gtk.Widget {
  const patch = new TerrainThumbnail({ box: PICTURE_PX, tilePx: PICTURE_PX / 3 })
  patch.setTiles(Array.from({ length: PATCH_TILES }, () => picture))
  patch.valign = Gtk.Align.CENTER
  patch.marginTop = patch.marginBottom = 6
  return patch
}
