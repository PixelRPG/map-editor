/** A copy of the harvest in a folder of its own, for a spec that draws for it. GJS only. */
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import type { Engine } from '@pixelrpg/engine'

import { AssistantInApp } from '../services/assistant-in-app.ts'
import { type BusNames, GameHolds, openNameOf } from '../services/game-holds.ts'
import { loadProjectAsAtlas } from '../services/project-loader.ts'
import { MapPersistenceController } from '../services/map-persistence-controller.ts'
import { DEFAULT_PROJECT_STORE_IO } from '../services/project-store-persistence.ts'
import { ProjectStore } from '../services/project-store.ts'
import { Pieces } from './building/pieces.ts'
import { type askOpenApp, FigureDoor, writtenDeed } from '../services/figure-door.ts'
import { GameOnDisk } from './game-on-disk.ts'
import { KeptPictures } from './keep-for-figure.ts'
import { Moments } from './moments.ts'
import { Papers } from './papers.ts'
import { KeptProposals } from './propose.ts'
import type { Pictures } from './tool.ts'
import { Workbench } from './workbench.ts'

export const harvestCopy = (): string => templateCopy('harvest')

/** A game of `games/` for a spec to change. */
export function templateCopy(name: string): string {
  const folder = GLib.dir_make_tmp('pixelrpg-assistant-XXXXXX')
  copyInto(GLib.canonicalize_filename(`../../games/${name}`, null), folder)
  return folder
}

/** Opens the game anew, so what it shows was read from the disk. */
export async function benchAt(
  folder: string,
  pictures: Pictures = 'none',
  names: BusNames = fakeBus()(),
  askApp: typeof askOpenApp = async () => null,
): Promise<Workbench> {
  const game = new GameOnDisk(`${folder}/game-project.json`, new GameHolds(() => names), askApp)
  await game.refresh()
  const [papers, moments] = [new Papers(() => `${folder}/papers`), new Moments(() => `${folder}/moments`)]
  const [pieces, kept] = [new Pieces(() => `${folder}/pieces`), new KeptPictures(() => `${folder}/kept`)]
  const proposals = new KeptProposals(() => `${folder}/proposals`)
  return new Workbench(game, papers, moments, pieces, kept, proposals, pictures)
}

/** What the app says to the person: the words, and the Undo and the way there beside them. */
export type Said = { readonly words: string; readonly undo?: () => void; readonly show?: () => void }

interface OpenApp {
  /** Asked each time: the person may press it between two calls of the assistant. */
  isPaused?: boolean
  /** The disk takes nothing the app writes. */
  isDiskFull?: boolean
  engine?: () => Engine | null
  /** Which of `games/` it is, the harvest if nothing is said. */
  game?: string
}

/** The game open in the app, and an assistant who gets to it only through the door. What is in `app` can change meanwhile. */
export async function besideOpenApp(app: OpenApp = {}) {
  const folder = templateCopy(app.game ?? 'harvest')
  const path = `${folder}/game-project.json`
  const store = new ProjectStore()
  const project = await loadProjectAsAtlas(path)
  store.setProject(project)
  store.liveEngine = () => app.engine?.() ?? null
  const said: Said[] = []
  const opened: string[] = []
  const files = new MapPersistenceController(
    {
      getMapResource: (id) => project.resource.maps.get(id) ?? null,
      collectPaintedTiles: (id) => void store.mapNow(id),
      projectPath: () => path,
      isStroking: () => false,
      showSaveFailed: () => {},
      sendMapEditorDataChange: () => {},
    },
    { ...DEFAULT_PROJECT_STORE_IO, writeText: (...to) => !app.isDiskFull && DEFAULT_PROJECT_STORE_IO.writeText(...to) },
  )
  store.on('closed-map-edited', ({ mapId }) => files.markEdited(mapId))
  const assistant = new AssistantInApp({
    store,
    toasts: {
      showDeleted: (words, { undo }) => void said.push({ words, undo }),
      showToast: (words) => void said.push({ words }),
      showBuilt: (words, { undo }, show) => void said.push({ words, undo, show }),
    },
    engine: () => app.engine?.() ?? null,
    saveMaps: () => files.flushed(),
    openMap: (mapId, ready) => {
      opened.push(mapId)
      ready()
    },
    openPage: ({ target }) => void opened.push(String(target)),
  })
  const door = new FigureDoor({
    projectPath: () => path,
    isAssistantPaused: () => app.isPaused === true,
    do: (deed) => assistant.do(deed),
  })
  const names = { own: () => true, release: () => {}, isTakenByOther: (name: string) => name.endsWith('.Open') }
  const bench = await benchAt(folder, 'none', names, (_path, deed) => door.answer(writtenDeed(deed), openNameOf(path)))
  return { bench, store, door, path, folder, said, opened, assistant, project, files }
}

/** A bus without a bus: each call of the answer is another program on it. */
export function fakeBus(): () => BusNames & { crash(): void } {
  const line = new Map<string, symbol[]>()
  const of = (name: string) => line.get(name) ?? []
  return () => {
    const me = Symbol('program')
    const leave = (name: string) =>
      line.set(
        name,
        of(name).filter((one) => one !== me),
      )
    return {
      own(name, isPatient = false) {
        if (!of(name).includes(me) && (isPatient || of(name).length === 0)) line.set(name, [...of(name), me])
        return of(name)[0] === me
      },
      release: leave,
      isTakenByOther: (name) => of(name).length > 0 && of(name)[0] !== me,
      crash: () => [...line.keys()].forEach(leave),
    }
  }
}

function copyInto(from: string, to: string): void {
  GLib.mkdir_with_parents(to, 0o755)
  const files = Gio.File.new_for_path(from).enumerate_children('standard::name,standard::type', 0, null)
  for (let info = files.next_file(null); info; info = files.next_file(null)) {
    const [source, target] = [`${from}/${info.get_name()}`, `${to}/${info.get_name()}`]
    if (info.get_file_type() === Gio.FileType.DIRECTORY) {
      if (info.get_name() !== 'node_modules') copyInto(source, target)
    } else Gio.File.new_for_path(source).copy(Gio.File.new_for_path(target), Gio.FileCopyFlags.NONE, null, null)
  }
}
