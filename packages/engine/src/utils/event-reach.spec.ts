import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'
import { EngineEvent } from '../types/index.ts'
import { reachOf } from './event-reach.ts'

/** Whoever listens to an event of a map from outside of every map, and what for. */
interface Outside {
  readonly does: string
  readonly hears: readonly EngineEvent[]
}

const {
  ANSWER_PICKED,
  BAG_ROW_PICKED,
  DIALOGUE_CLOSED,
  MAP_LOADED,
  MENU_CLOSED,
  MENU_OPENED,
  MENU_ROW_PICKED,
  PLACEMENT_GRIP_CHANGED,
  PLAYER_ACTION_PRESSED,
  SAVE_SLOTS_READ,
  SKIP_REQUESTED,
  TELEPORT_REQUESTED,
  TEXT_READ,
} = EngineEvent

/**
 * They all hear the map on the screen and nothing of any other. What concerns
 * the run they hear anyway, so it does not stand here. Whoever takes
 * `hearAll` is told which map it was, and picks (`isSaidOn`).
 */
const OUTSIDE: Record<string, Outside> = {
  'packages/engine/src/engine.ts': {
    does: 'loads the map behind a door. Doors of a map beside the screen are heard there, by `ProjectLoader`',
    hears: [TELEPORT_REQUESTED],
  },
  'packages/engine/src/engine/command-history.ts': {
    does: 'shows the undo steps of the map that is open',
    hears: [MAP_LOADED],
  },
  'packages/engine/src/engine/scene-binding.ts': { does: 'follows to the map on the screen', hears: [MAP_LOADED] },
  'packages/engine/src/sync/remote-cursor-renderer.ts': {
    does: 'draws the pointers of friends on the map on the screen',
    hears: [MAP_LOADED],
  },
  'packages/engine/src/play-line/onlooker.ts': {
    does: 'tells the leader what is said to the text and the question on this screen, what is picked in the bag, and a press on Skip; and shows the next of the texts they have missed',
    hears: [TEXT_READ, ANSWER_PICKED, BAG_ROW_PICKED, SKIP_REQUESTED, DIALOGUE_CLOSED],
  },
  'packages/engine/src/play-line/own-load.ts': {
    does: 'shows at once what the player here lifts and throws. It listens on the map it was made for and not on the bus',
    hears: [PLAYER_ACTION_PRESSED],
  },
  'packages/engine/src/services/end-scene.ts': {
    does: 'takes the door of a scene in the save record. It listens on the map that is held and not on the bus',
    hears: [TELEPORT_REQUESTED],
  },
  'packages/engine/src/services/save-offer.ts': {
    does: 'works the rows it has put onto the title page',
    hears: [MENU_ROW_PICKED, SAVE_SLOTS_READ],
  },
  'packages/gjs/src/widgets/engine/engine.ts': {
    does: 'gives the pointer its shape over the open map',
    hears: [PLACEMENT_GRIP_CHANGED],
  },
  'apps/maker-gjs/src/services/collab-session.ts': {
    does: 'takes the pointer of this person off the map before',
    hears: [MAP_LOADED],
  },
  'apps/game-browser/src/font-credit.ts': {
    does: 'stands beside the title page',
    hears: [MENU_OPENED, MENU_CLOSED],
  },
}

/** It says everything on to the window of the maker, whose services listen there: they hear what it hears. */
const RELAY = 'packages/gjs/src/widgets/engine/engine-events.ts'
const HEARS_THE_RELAY = 'apps/maker-gjs/src/services/engine-controller.ts'
/** They hear every map, and pick the one they tell of. */
const HEAR_ALL = ['packages/engine/src/play-line/open-moments.ts', 'packages/engine/src/play-line/run-leader.ts']

const ROOT = '../..'
const SOURCES = ['packages/engine/src', 'packages/gjs/src', 'apps/maker-gjs/src', 'apps/game-browser/src']
/** The systems of a map listen on its own view; the rest is for tests. */
const NOT_OUTSIDE =
  /\/systems\/|\.(spec|fixture|probe|story|test-data)\.ts$|-rig\.ts$|played-project\.ts$|\/engine-bus\.ts$/

function filesIn(folder: string): string[] {
  return readdirSync(`${ROOT}/${folder}`).flatMap((name) => {
    const path = `${folder}/${name}`
    if (!name.includes('.')) return filesIn(path)
    return path.endsWith('.ts') && !NOT_OUTSIDE.test(path) ? [path] : []
  })
}

/** The events of a map each file listens to on a bus, and whether it hears everything. */
function listeners() {
  const found: Record<string, string[]> = {}
  const all: string[] = []
  for (const path of SOURCES.flatMap(filesIn)) {
    const source = readFileSync(`${ROOT}/${path}`, 'utf8')
    if (source.includes('.hearAll(')) all.push(path)
    const names = [...source.matchAll(/events\??\.(?:on|once)\(\s*EngineEvent\.([A-Z_]+)/g)].map(([, name]) => name)
    const ofMap = names.filter((name) => reachOf(EngineEvent[name as keyof typeof EngineEvent]) !== 'run')
    if (ofMap.length > 0) found[path] = [...new Set(ofMap)].sort()
  }
  return { found, all: all.sort() }
}

export default async () => {
  await describe('whom an event concerns', async () => {
    await it('is said of every event', async () => {
      expect(Object.values(EngineEvent).filter((event) => reachOf(event) === undefined)).toStrictEqual([])
      expect(reachOf('toString')).toBe(undefined)
    })

    await it('is known to everybody who listens from outside', async () => {
      const { found, all } = listeners()
      const { [RELAY]: relay = [], [HEARS_THE_RELAY]: hearsRelay = [], ...others } = found
      const names = (events: readonly EngineEvent[]) =>
        Object.entries(EngineEvent).flatMap(([name, event]) => (events.includes(event) ? [name] : []))
      const written = Object.entries(OUTSIDE).map(([path, { hears }]) => [path, names(hears).sort()])
      expect(others).toStrictEqual(Object.fromEntries(written))
      expect(all).toStrictEqual(HEAR_ALL)
      // It takes them through a function of its own, so nothing is found there; its reader is.
      expect(relay).toStrictEqual([])
      expect(hearsRelay.length).toBeGreaterThan(10)
    })
  })
}
