/**
 * The widget half of `large-picture.probe.spec.ts`, loaded lazily so no other
 * bundle sees `gi://`: a game that holds three drawings with all their pixels,
 * opened in the real window.
 */

import '@gjsify/dom-elements/register'
import '@gjsify/webrtc/register'

import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { EntityDefinition, GameProjectData, SpriteSetData } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import { MapPreview } from '@pixelrpg/gjs'
import { atRest } from '@pixelrpg/gjs/at-rest'

import { CoachMarksService } from '../services/coach-marks.service.ts'
import { CollabIdentityService } from '../services/collab-identity.service.ts'
import { EditorDefaultsService } from '../services/editor-defaults.service.ts'
import { copyFile, writeJsonFile } from '../services/file-io.ts'
import { PlayerOptionsService } from '../services/player-options.service.ts'
import { type LoadedProject, loadProjectAsAtlas } from '../services/project-loader.ts'
import { TEMPLATES_ROOT } from '../services/templates.ts'
import { UiTierService } from '../services/ui-tier.service.ts'
// The barrel: it registers every type the window's template names.
import { ApplicationWindow } from './index.ts'

export { hasDisplay } from './display.probe.ts'

MapPreview.prototype.loadProject = async () => {}

/** As a phone saves it, a snake and a tower. */
const PICTURES = [
  [1080, 1440],
  [3000, 300],
  [300, 3000],
] as const

const PictureApplication = GObject.registerClass(
  {
    GTypeName: 'PixelRpgLargePictureProbeApplication',
    Signals: { 'pixelrpg-intent': { param_types: [GObject.TYPE_STRING, GObject.TYPE_STRING] } },
  },
  class extends Adw.Application {},
)

const readJson = <T>(path: string): T => JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1])) as T

/** A copy of the starter with the three drawings, each worn by a figure and by a thing. */
function gameWithDrawings(): string {
  const from = `${TEMPLATES_ROOT}/blank-starter`
  const folder = GLib.Dir.make_tmp('large-picture-XXXXXX')
  for (const part of ['maps', 'spritesets']) {
    const files = Gio.File.new_for_path(`${from}/${part}`).enumerate_children('standard::name', 0, null)
    for (let info = files.next_file(null); info; info = files.next_file(null)) {
      copyFile(`${from}/${part}/${info.get_name()}`, `${folder}/${part}/${info.get_name()}`)
    }
  }
  const game = readJson<GameProjectData>(`${from}/game-project.json`)
  for (const [width, height] of PICTURES) {
    const id = `drawing-${width}`
    const pixels = new GLib.Bytes(new Uint8Array(width * height * 4).fill(200))
    Gdk.MemoryTexture.new(width, height, Gdk.MemoryFormat.R8G8B8A8, pixels, width * 4).save_to_png(
      `${folder}/spritesets/${id}.png`,
    )
    const roles = ['idle', 'walk'].flatMap((kind) => ['up', 'down', 'left', 'right'].map((to) => `${kind}-${to}`))
    writeJsonFile(`${folder}/spritesets/${id}.json`, {
      version: '1.0.0',
      id,
      name: id,
      kind: 'character',
      image: { id: 'main', path: `${id}.png`, type: 'image' },
      spriteWidth: width,
      spriteHeight: height,
      columns: 1,
      rows: 1,
      sprites: [{ id: 0, col: 0, row: 0 }],
      characterAnimations: roles.map((role) => ({ id: role, frames: [{ spriteId: 0, duration: 200 }] })),
    } as SpriteSetData)
    game.spriteSets.push({ id, path: `./spritesets/${id}.json`, type: 'spriteset', firstGid: 5000 + width })
    const visual = { type: 'visual', spriteSetId: id, spriteId: 0 }
    game.entityLibrary?.push({ id: `thing-${id}`, name: id, components: [visual] }, {
      id: `figure-${id}`,
      name: id,
      components: [visual, { type: 'movement', tilesPerSec: 4 }],
      editorData: { template: 'character' },
    } as EntityDefinition)
  }
  writeJsonFile(`${folder}/game-project.json`, game)
  return folder
}

/** What is on screen and asks for more than `width` px, with nothing around it that scrolls sideways. */
function tooWide(root: Gtk.Widget, width: number): string[] {
  if (!root.get_mapped()) return []
  const [least] = root.measure(Gtk.Orientation.HORIZONTAL, -1)
  const found = least > width ? [`${root.constructor.name} ${root.get_name()}: ${least}`] : []
  const scrolls = root instanceof Gtk.ScrolledWindow && root.get_policy()[0] !== Gtk.PolicyType.NEVER
  if (scrolls) return found
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) found.push(...tooWide(child, width))
  return found
}

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 500 && context.iteration(false); i++);
}

interface Internals {
  _projects: { ctx: { adoptProject(p: LoadedProject): void; setProject(p: LoadedProject | null): void } }
  _library_view: Gtk.Widget
  _winActions: Gio.SimpleActionGroup
}

/** Every page of the Library, and the page of every figure and thing in it, on a window of `width` px. */
export async function libraryTooWide(width: number): Promise<Record<string, string[]>> {
  const application = new PictureApplication({
    applicationId: 'org.pixelrpg.maker.LargePictureProbe',
    flags: Gio.ApplicationFlags.NON_UNIQUE,
  })
  application.register(null)
  const folder = gameWithDrawings()
  const window = new ApplicationWindow(
    application,
    new UiTierService(),
    new EditorDefaultsService(),
    new CollabIdentityService(),
    new CoachMarksService(),
    undefined,
    new PlayerOptionsService(),
  )
  const internals = window as unknown as Internals
  window.set_default_size(width, 640)
  window.present()
  const project = await loadProjectAsAtlas(`${folder}/game-project.json`)
  internals._projects.ctx.setProject(project)
  internals._projects.ctx.adoptProject(project)
  const act = (name: string, value: string) =>
    internals._winActions.activate_action(name, GLib.Variant.new_string(value))
  const seen: Record<string, string[]> = {}
  const look = async (page: string) => {
    await until(() => internals._library_view.get_mapped())
    await atRest(window)
    if (!internals._library_view.get_mapped()) throw new Error(`the Library is not on screen: ${page}`)
    seen[page] = tooWide(internals._library_view, width)
  }
  act('mode', 'library')
  act('library-chip', 'characters')
  await look('figures')
  act('library-chip', 'things')
  await look('things')
  internals._winActions.activate_action('show-full-view', null)
  act('library-chip', 'graphics')
  await look('graphics')
  for (const [size] of PICTURES) {
    act('open-character', `figure-drawing-${size}`)
    await look(`figure ${size}`)
    act('open-object', `thing-drawing-${size}`)
    await look(`thing ${size}`)
    act('open-appearance', `drawing-${size}`)
    await look(`appearance ${size}`)
  }
  window.destroy()
  return seen
}
