import { describe, expect, it } from '@gjsify/unit'
import { BuildingInRun, type BuildingInRunHost } from './building-in-run.ts'
import { type Matter, Matters } from './matters.ts'
import { friendsPlayOnToastText, nextRunToastText } from './run-toast-texts.ts'

export default async () => {
  await describe('the window while somebody builds in a run', async () => {
    const setUp = () => {
      const open: string[] = []
      const did: string[] = []
      const matters = new Matters<string>((toast) => void open.splice(open.indexOf(toast), 1))
      const run = {
        isBuilding: false,
        hasFriends: true,
        /** Made while they play. */
        hasMap: (mapId: string) => mapId !== 'attic',
        setBuilding(isBuilding: boolean) {
          run.isBuilding = isBuilding
        },
      }
      const show = (words: string) => {
        open.push(words)
        return words
      }
      const toasts = {
        about: (matter: Matter, show: () => string) => matters.say(matter, show),
        settle: (...settled: Matter[]) => matters.settle(...settled),
        showToast: show,
        showNotice: show,
      } as unknown as BuildingInRunHost['toasts']
      const building = new BuildingInRun({
        run,
        toasts,
        sayStopFirst: () => void open.push('Stop the game first.'),
        areFriendsIn: () => run.hasFriends,
        show: (who) => did.push(who ?? 'run'),
      })
      return { building, run, open, did }
    }

    await it('takes the tools into the run, shows them and says why', async () => {
      const { building, run, open, did } = setUp()
      building.set(true)
      expect(run.isBuilding).toBe(true)
      expect(building.isOn).toBe(true)
      expect(did).toStrictEqual(['with-friends'])
      expect(open).toStrictEqual([friendsPlayOnToastText()])
    })

    await it('shows the tools after the engine has them, which the page asks about', async () => {
      const { building, run } = setUp()
      const seen: boolean[] = []
      const late = new BuildingInRun({
        run,
        toasts: {
          about: () => null,
          settle: () => {},
          showToast: () => null,
        } as unknown as BuildingInRunHost['toasts'],
        sayStopFirst: () => {},
        areFriendsIn: () => true,
        show: () => seen.push(run.isBuilding),
      })
      late.set(true)
      expect(seen).toStrictEqual([true])
      expect(building.isOn).toBe(true)
    })

    await it('takes back what it said once they play again', async () => {
      const { building, open, did } = setUp()
      building.set(true)
      building.set(false)
      expect(building.isOn).toBe(false)
      expect(did).toStrictEqual(['with-friends', 'run'])
      expect(open).toStrictEqual([])
    })

    await it('says one thing at a time: what waits for the next run takes the place of the first words', async () => {
      const { building, open } = setUp()
      building.set(true)
      for (const what of ['picture', 'sound', 'map'] as const) {
        building.waitsForNextRun(what)
        expect(open).toStrictEqual([nextRunToastText(what)])
      }
      expect(new Set((['picture', 'sound', 'map'] as const).map(nextRunToastText)).size).toBe(3)
    })

    await it('says nothing to somebody who builds alone, and opens any map', async () => {
      const { building, run, open, did } = setUp()
      run.hasFriends = false
      building.set(true)
      expect([building.who, did, open, building.mayOpen('attic')]).toStrictEqual(['alone', ['alone'], [], true])
    })

    await it('takes its words back when the last friend left', async () => {
      const { building, run, open, did } = setUp()
      building.set(true)
      run.hasFriends = false
      building.show()
      expect([did, open]).toStrictEqual([['with-friends', 'alone'], []])
    })

    await it('opens every map friends have while they play on, and says why not a new one', async () => {
      const { building, open } = setUp()
      const answers = () => [building.mayOpen('cave'), building.mayOpen('attic'), building.mayChangeMaps()]
      expect(answers()).toStrictEqual([true, true, true])
      expect(open).toStrictEqual([])
      building.set(true)
      expect(building.mayOpen('cave')).toBe(true)
      expect(open).toStrictEqual([friendsPlayOnToastText()])
      expect(answers()).toStrictEqual([true, false, false])
      expect(open).toContain('Stop the game first.')
    })
  })
}
