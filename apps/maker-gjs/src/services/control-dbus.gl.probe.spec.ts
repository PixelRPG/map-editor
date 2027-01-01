/** `org.pixelrpg.maker.Control` over the real window, every method but `PresentWindow`. Needs GTK and a display with GL. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
/** It opens a whole game, and GL is slow in software. */
const PATIENT = { timeout: 60_000 }

const AI = 'ai-assistant'
/** `GetStatus`, in the order of the alphabet. */
const STATUS = [
  'activeLayer',
  'activeStamp',
  'activeTerrain',
  'activeTile',
  'activeTool',
  'assistantPaused',
  'assistantPresent',
  'canRedo',
  'canUndo',
  'coachMark',
  'currentSceneId',
  'enginePresent',
  'engineReady',
  'followedPeerId',
  'inspectorShown',
  'isPlaying',
  'mapped',
  'participants',
  'projectName',
  'projectPath',
  'rosterChipViews',
  'runtime',
  'sceneEditorRooted',
  'sceneIds',
  'scenes',
  'selectedPlacements',
  'sheetOpen',
  'view',
  'zoom',
]

export default async () => {
  await describe('what an agent reads and does through Control', async () => {
    const probe = isGjs ? await import('./control-dbus.probe.ts') : null
    if (!probe?.hasGl()) {
      await it.skip('needs GJS + a display with GL: Control over the window')
      return
    }

    await it('says so while there is no window', async () => {
      expect(await probe.withoutWindow()).toStrictEqual({
        status: { error: 'no-active-window' },
        actions: { error: 'no-active-window' },
        session: { kind: 'no-active-window' },
        picture: 0,
        paint: 'No active window',
      })
    })

    await it(
      'tells how it is, under the names a driver reads',
      async () => {
        expect(await probe.statusOfAMap()).toStrictEqual({
          names: STATUS,
          now: {
            view: 'map',
            mapped: true,
            sceneEditorRooted: true,
            rosterChipViews: 4,
            isPlaying: false,
            canUndo: false,
            canRedo: false,
            assistantPresent: true,
            assistantPaused: false,
            followedPeerId: null,
            path: true,
            scenes: true,
          },
        })
      },
      PATIENT,
    )

    await it(
      'edits in the name of the assistant, and takes that back and does it again',
      async () => {
        const { thing, calls, ...report } = await probe.editsOfAnAssistant()
        expect(report).toStrictEqual({
          painted: true,
          isThere: [true, false],
          isBack: [false, true],
          placed: true,
          unknown: false,
        })
        expect(calls).toStrictEqual([
          ['paintTileAt', null, 1, 1, 1, AI],
          ['undo', AI],
          ['redo', AI],
          ['paintTileAt', 'ground', 2, 1, undefined, AI],
          ['fillTileAt', null, 1, 1, undefined, AI],
          ['paintTerrainAt', null, 1, 1, 'no-sheet', 'no-terrain', AI],
          ['placeObjectAt', thing, null, 3, 3, AI],
          ['placeObjectAt', 'nothing-like-it', null, 3, 3, AI],
        ])
      },
      PATIENT,
    )

    await it(
      'looks at the window, sizes it and presses what is in it',
      async () => {
        expect(await probe.windowOfADriver()).toStrictEqual({
          zoom: 2,
          size: [900, 700],
          asked: [900, 700],
          pictures: [true, true],
          grid: [true, false],
          actions: [true, true],
          map: [
            'columns',
            'id',
            'name',
            'placements',
            'rows',
            'spawnPoints',
            'teleports',
            'tileHeight',
            'tileWidth',
            'walkability',
          ],
          refused: {
            map: 'unknown-map',
            action: 'Unknown action win.no-such-action',
            state: 'Unknown action win.no-such-action',
            game: 'Project file not found',
          },
        })
      },
      PATIENT,
    )

    await it(
      'is one of the people who build, until it goes or is paused',
      async () => {
        expect(await probe.assistantAmongPeople()).toStrictEqual({
          shown: true,
          here: [['Ada'], true],
          followed: true,
          notFollowed: null,
          gone: [[], false],
          paused: [true, 'assistant-paused'],
          resumed: false,
        })
      },
      PATIENT,
    )

    await it(
      'hands sessions and games to whoever owns them',
      async () => {
        expect(await probe.sessionsAndGames()).toStrictEqual({
          state: { kind: 'idle' },
          zoom: 'no-engine',
          room: 'room',
          calls: [
            ['startHosting', undefined],
            ['join', 'other-room'],
            ['load', 'the game'],
          ],
        })
      },
      PATIENT,
    )
  })
}
