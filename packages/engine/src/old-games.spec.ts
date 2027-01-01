/**
 * Every pull request may change a format; a game that somebody made before
 * must still open, play and keep what is in it. Red here means that an old
 * game breaks: mend it where the format is read (`format/migrate-*.ts`).
 */

import { describe, expect, it } from '@gjsify/unit'
import { DOM_AVAILABLE, openProject } from './engine/played-project.ts'
import { GameProjectFormat } from './format/GameProjectFormat.ts'
import { MapFormat } from './format/MapFormat.ts'
import { parseSaveFile, type SaveFile } from './format/save-file.ts'
import { SpriteSetFormat } from './format/SpriteSetFormat.ts'
import { unreadEntriesOf } from './format/unread-entries.ts'
import { changedPaths, type GameFiles, OLD_GAMES, withFiles } from './old-games.test-data.ts'
import { GameProjectResource } from './resource/GameProjectResource.ts'
import type { MapData } from './types/data/index.ts'

const PROJECT = 'game-project.json'

async function open(files: GameFiles): Promise<GameProjectResource> {
  const resource = new GameProjectResource(`/game/${PROJECT}`, { headless: true, preloadAllMaps: true })
  await withFiles(files, () => resource.load())
  return resource
}

/** The files as they are after everything was opened and written again. */
function written(resource: GameProjectResource): GameFiles {
  const files: GameFiles = { [PROJECT]: JSON.parse(GameProjectFormat.serialize(resource.data)) }
  for (const [id, map] of resource.maps) files[`maps/${id}.json`] = JSON.parse(MapFormat.serialize(map.mapData))
  for (const [id, sheet] of resource.spriteSets) {
    files[`spritesets/${id}.json`] = JSON.parse(SpriteSetFormat.serialize(sheet.data))
  }
  return files
}

/** Pictures are left out here, see {@link withoutPictures}. */
const ABOUT_PICTURES =
  /spritesheet|SpriteSet has no image|any sprites|Animation .* (references missing sprite|has no valid frames)/

/** What was said while `run` ran. */
async function heard(run: () => Promise<unknown>): Promise<string[]> {
  const said: string[] = []
  const { warn, error } = console
  console.warn = console.error = (...args: unknown[]) => void said.push(args.join(' '))
  try {
    await run()
  } finally {
    Object.assign(console, { warn, error })
  }
  return said.filter((text) => !ABOUT_PICTURES.test(text))
}

/** Node has no pictures, and what a sheet says about its own is not what changes. */
function withoutPictures(files: GameFiles): GameFiles {
  const entries = Object.entries(files).map(([path, file]) => {
    const { image: _image, ...rest } = file as { image?: unknown }
    return [path, rest]
  })
  return Object.fromEntries(entries)
}

function saveOf(files: GameFiles): SaveFile | null {
  if (!files['save.json']) return null
  const { id } = files[PROJECT] as { id: string }
  const parsed = parseSaveFile(JSON.stringify(files['save.json']), id)
  if ('damaged' in parsed) throw new Error(parsed.damaged)
  return parsed.file
}

export default async () => {
  for (const { day, files: all, moved } of OLD_GAMES) {
    const files = withoutPictures(all)
    const { 'save.json': _save, ...game } = files

    await describe(`a game of ${day}`, async () => {
      await it('opens whole, and says nothing', async () => {
        let resource: GameProjectResource | undefined
        const said = await heard(async () => {
          resource = await open(files)
        })
        expect(said).toStrictEqual([])
        expect(unreadEntriesOf(resource?.data)).toStrictEqual([])
        expect([resource?.missingMaps(), resource?.missingPictures()]).toStrictEqual([[], []])
      })

      await it('is written with all that was in it', async () => {
        const now = written(await open(files))
        expect(changedPaths(game, now)).toStrictEqual([...moved].sort())
        // What is written is of today: the next save changes nothing.
        expect(written(await open(now))).toStrictEqual(now)
      })

      if (!DOM_AVAILABLE) return

      await it('is played from its start, or on from its save', async () => {
        const { data, maps: read } = await open(files)
        // The sheets are read above; here nothing is drawn.
        const maps: Record<string, MapData> = {}
        for (const [id, { mapData }] of read) maps[id] = { ...mapData, spriteSets: [] }
        const played = await openProject({ ...data, spriteSets: [] }, maps, { startMapMayFail: false })
        const save = saveOf(files)
        if (save) expect(await played.engine.loadSave(save)).toBe(null)
        else played.engine.setRuntimeMode(true)
        played.frame(5)
        const now = played.engine.getRuntimeSnapshot()
        const start = maps['blank-scene'].objectPlacements?.find(({ defId }) => defId === 'start')
        const { players, world } = save?.record ?? {}
        const { local } = players ?? {}
        expect(now?.playerTile).toStrictEqual({ x: local?.tileX ?? start?.tileX, y: local?.tileY ?? start?.tileY })
        expect(played.engine.currentMapId).toBe(local?.mapId ?? 'blank-scene')
        if (!local || !world) return
        const mine = now?.players?.local
        expect(changedPaths({ player: local, flags: world.flags }, { player: mine, flags: now?.flags })).toStrictEqual(
          [],
        )
      })
    })
  }
}
