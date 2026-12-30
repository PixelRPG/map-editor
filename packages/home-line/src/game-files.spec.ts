import Gio from '@girs/gio-2.0'
import type GLib from '@girs/glib-2.0'
import { describe, expect, it } from '@gjsify/unit'
import type { ProjectSnapshot } from '@pixelrpg/engine'

import { gameFiles } from './game-files.ts'

/** What a browser makes of it. */
function unpacked(bytes: GLib.Bytes): string {
  const from = Gio.ConverterInputStream.new(
    Gio.MemoryInputStream.new_from_bytes(bytes),
    Gio.ZlibDecompressor.new(Gio.ZlibCompressorFormat.GZIP),
  )
  return new TextDecoder().decode(from.read_bytes(65536, null).toArray())
}

const MAP = {
  version: '1.0.0',
  id: 'a',
  name: 'A',
  columns: 1,
  rows: 1,
  tileWidth: 16,
  tileHeight: 16,
  layers: [{ id: 'ground', name: 'Ground', type: 'tile', plane: 'ground', data: [] }],
  spriteSets: [],
}

const SHEET = {
  version: '1.0.0',
  id: 's',
  name: 'S',
  image: { id: 'i', path: './s.png' },
  spriteWidth: 1,
  spriteHeight: 1,
  columns: 1,
  rows: 1,
  sprites: [],
}

/** The least a game is made of: a map, a sheet and its picture. */
const GAME = {
  version: 11,
  projectFilename: 'game-project.json',
  project: {
    version: '1.0.0',
    id: 'garden',
    name: 'Garden',
    startup: { initialMapId: 'a' },
    maps: [{ id: 'a', name: 'A', path: 'maps/a.json', type: 'map' }],
    spriteSets: [{ id: 's', name: 'S', path: 'sheets/s.json', type: 'spriteset' }],
  },
  maps: [{ path: 'maps/a.json', data: MAP }],
  spriteSets: [
    {
      path: 'sheets/s.json',
      data: SHEET,
      images: [{ path: './s.png', base64: PNG() }],
    },
  ],
} as unknown as ProjectSnapshot

function PNG(): string {
  return 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
}

export default async () => {
  await describe('a game for a page', async () => {
    await it('is every file under the name a browser asks for, and nothing else', async () => {
      const later = [
        { path: 'sounds/a.ogg', read: () => new Uint8Array([1, 2]) },
        { path: 'sounds/gone.ogg', read: () => null },
      ]
      const { projectFile, files } = await gameFiles(GAME, later)
      expect(projectFile).toBe('game-project.json')
      const names = ['game-project.json', 'maps/a.json', 'sheets/s.json', 'sheets/s.png', 'sounds/a.ogg']
      expect([...files.keys()].sort().join()).toBe(names.join())
      expect(files.get('sheets/s.png')?.type).toBe('image/png')
    })

    await it('has its words packed, and says so', async () => {
      const { files } = await gameFiles(GAME, [])
      const map = files.get('maps/a.json')
      expect(map?.isGzip).toBe(true)
      expect(map?.type).toBe('application/json')
      expect(map && JSON.parse(unpacked(map.bytes)).name).toBe('A')
    })
  })
}
