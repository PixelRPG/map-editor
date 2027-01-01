import { describe, expect, it } from '@gjsify/unit'
import type { MapData } from '@pixelrpg/engine'
import {
  buildGameCheckup,
  CHECKUP_MAX_ROWS_PER_KIND,
  type CheckupDoor,
  type CheckupFact,
  type CheckupRow,
} from './game-checkup.model.ts'
import { lostTaskRefs } from './lost-task-refs.ts'
import { collectAtlasTeleports } from './project-loader.ts'

/** A door that leads somewhere, or nowhere when `to` is null. */
const door = (from: string, to: string | null, placementId = `p-${from}-${to}`, label?: string): CheckupDoor => ({
  from,
  to,
  placementId,
  label,
})

/** A project the checkup finds nothing wrong with — the baseline every case bends. */
const healthy = {
  playerActorId: 'link',
  startMapId: 'forest',
  maps: [
    { id: 'forest', name: 'Whispering forest' },
    { id: 'house', name: "Granny's kitchen" },
  ],
  doors: [door('forest', 'house'), door('house', 'forest')],
  characterIds: ['link'],
}

const kinds = (rows: readonly CheckupRow[]): CheckupFact['kind'][] => rows.map((row) => row.fact.kind)

/** The first row of `kind`, as a fact narrowed to it. */
function factOf<K extends CheckupFact['kind']>(
  rows: readonly CheckupRow[],
  kind: K,
): Extract<CheckupFact, { kind: K }> {
  const row = rows.find((r) => r.fact.kind === kind)
  if (!row) throw new Error(`no ${kind} row in [${kinds(rows).join(', ')}]`)
  return row.fact as Extract<CheckupFact, { kind: K }>
}

export default async () => {
  await describe('buildGameCheckup', async () => {
    await it('reports a clean project as one ready row', async () => {
      const rows = buildGameCheckup(healthy)
      expect(rows.length).toBe(1)
      expect(rows[0].id).toBe('ready')
      expect(rows[0].severity).toBe('ready')
      expect(rows[0].link).toBe(null)
    })

    await it('is not ready to play where somebody wants gold and there is none', async () => {
      const keepers = [
        { mapId: 'house', placementId: 'inn-1', name: 'Inn' },
        { mapId: 'forest', placementId: 'shop-1', name: 'Shop' },
      ]
      const [row, ...more] = buildGameCheckup({ ...healthy, goldInVain: keepers })
      expect([row.severity, more.length]).toStrictEqual(['hint', 0])
      expect(row.fact).toStrictEqual({ kind: 'gold-in-vain', name: 'Inn', mapName: "Granny's kitchen", others: 1 })
      expect(row.link).toStrictEqual({ action: 'win.focus-placement', target: ['house', 'inn-1'] })
      expect(row.places?.map(({ ownerName, mapName, link }) => [ownerName, mapName, link?.target])).toStrictEqual([
        ['Inn', "Granny's kitchen", ['house', 'inn-1']],
        ['Shop', 'Whispering forest', ['forest', 'shop-1']],
      ])
    })

    await it('says who has words or actions and nothing that starts them, and leads to the one on a map', async () => {
      const row = { kind: 'start' }
      const placed = [{ mapId: 'house', placementId: 'dog-1', name: 'Spot' }]
      const library = [
        { id: 'rex', name: 'Rex' },
        { id: 'cat', name: 'Cat', editorData: { template: 'character' } },
      ]
      const rows = buildGameCheckup({ ...healthy, silentThings: { library, placed } })
      expect(rows.map((row) => row.severity)).toStrictEqual(['problem', 'problem'])
      expect(rows[0].fact).toStrictEqual({ kind: 'silent', name: 'Rex', others: 1 })
      expect(rows[0].places).toStrictEqual([
        {
          ownerKind: 'thing',
          ownerName: 'Rex',
          mapName: null,
          link: { action: 'win.open-object', target: 'rex', row },
        },
        {
          ownerKind: 'thing',
          ownerName: 'Cat',
          mapName: null,
          link: { action: 'win.open-character', target: 'cat', row },
        },
      ])
      expect(rows[1].places).toBe(undefined)
      expect(rows[1].fact).toStrictEqual({ kind: 'silent-here', name: 'Spot', mapName: "Granny's kitchen", others: 0 })
      expect(rows[1].link).toStrictEqual({ action: 'win.focus-placement', target: ['house', 'dog-1'], row })

      const two = [...placed, { mapId: 'forest', placementId: 'cat-1', name: 'Tom' }]
      const [{ places }] = buildGameCheckup({ ...healthy, silentThings: { library: [], placed: two } })
      expect(places?.map(({ mapName, link }) => [mapName, link?.target, link?.row])).toStrictEqual([
        ["Granny's kitchen", ['house', 'dog-1'], row],
        ['Whispering forest', ['forest', 'cat-1'], row],
      ])
    })

    await it('hints at people without words, and leads to the empty line of each', async () => {
      const row = { kind: 'words' }
      const mutes = ['ann', 'bob'].map((id) => ({ mapId: 'forest', placementId: id, name: id }))
      const [found, ...more] = buildGameCheckup({ ...healthy, withoutWords: mutes })
      expect([found.severity, more.length]).toStrictEqual(['hint', 0])
      expect(found.fact).toStrictEqual({ kind: 'without-words', name: 'ann', mapName: 'Whispering forest', others: 1 })
      expect(found.link).toStrictEqual({ action: 'win.focus-placement', target: ['forest', 'ann'], row })
      expect(found.places?.map(({ link }) => [link?.target, link?.row])).toStrictEqual([
        [['forest', 'ann'], row],
        [['forest', 'bob'], row],
      ])
    })

    await it('hints at what can be carried and never is, and leads to each', async () => {
      const signs = ['sign-1', 'sign-2'].map((placementId) => ({ mapId: 'forest', placementId, name: 'Sign' }))
      const [found, ...more] = buildGameCheckup({ ...healthy, neverLifted: signs })
      expect([found.severity, more.length]).toStrictEqual(['hint', 0])
      expect(found.fact).toStrictEqual({ kind: 'never-lifted', name: 'Sign', mapName: 'Whispering forest', others: 1 })
      expect(found.places?.map(({ link }) => link?.target)).toStrictEqual([
        ['forest', 'sign-1'],
        ['forest', 'sign-2'],
      ])
    })

    await it('hints at an empty line, and leads to that line', async () => {
      const row = { kind: 'step', place: { path: [], action: 'say' } } as const
      const [found, ...more] = buildGameCheckup({
        ...healthy,
        emptyLines: [{ mapId: 'forest', placementId: 'ann', name: 'Ann', row }],
      })
      expect([found.severity, more.length]).toStrictEqual(['hint', 0])
      expect(found.fact).toStrictEqual({ kind: 'empty-line', name: 'Ann', mapName: 'Whispering forest', others: 0 })
      expect(found.link).toStrictEqual({ action: 'win.focus-placement', target: ['forest', 'ann'], row })
    })

    await it('hints at the first enemy that sees the hero at the start, and leads to it', async () => {
      const seen = ['wolf-1', 'wolf-2'].map((placementId) => ({ mapId: 'forest', placementId, name: 'Wolf' }))
      const [row, ...more] = buildGameCheckup({ ...healthy, seenAtTheStart: seen })
      expect([row.severity, more.length]).toStrictEqual(['hint', 0])
      expect(row.fact).toMatchObject({ kind: 'seen-at-start', name: 'Wolf', others: 1 })
      expect(row.link).toStrictEqual({ action: 'win.focus-placement', target: ['forest', 'wolf-1'] })
    })

    await it('reports an empty project rather than throwing', async () => {
      const rows = buildGameCheckup()
      expect(kinds(rows)).toStrictEqual(['no-hero', 'no-start-map'])
      // No map to pick: the row offers to make one instead of pointing
      // at a picker that would open empty.
      expect(rows[1].link).toStrictEqual({ action: 'win.new-map', target: null })
      expect(factOf(rows, 'no-start-map').mapCount).toBe(0)
      expect(factOf(rows, 'no-hero').characterCount).toBe(0)
    })

    await it('hints at a hero who cannot fight, and only then', async () => {
      const rows = buildGameCheckup({ ...healthy, heroCannotFight: true })
      expect(kinds(rows)).toStrictEqual(['hero-cannot-fight'])
      expect(rows[0].severity).toBe('hint')
      expect(kinds(buildGameCheckup({ ...healthy, heroCannotFight: false }))).toStrictEqual(['ready'])
      const others = buildGameCheckup({ ...healthy, othersCannotFight: [{ player: 2, id: 'bo', name: 'Bo' }] })
      expect(others.map(({ id, severity }) => [id, severity])).toStrictEqual([['player-cannot-fight:bo', 'hint']])
    })

    await it('leads to the hero who hits only with something in the hand, and never gets it', async () => {
      const [row, ...more] = buildGameCheckup({ ...healthy, heroWithoutSwing: { id: 'anna' } })
      expect([row.id, row.severity, more.length]).toStrictEqual(['hero-holds-nothing', 'hint', 0])
      expect(row.link).toStrictEqual({ action: 'win.open-character', target: 'anna' })
      expect(kinds(buildGameCheckup({ ...healthy, heroWithoutSwing: null }))).toStrictEqual(['ready'])
    })

    await it('hints at bridges that are walls', async () => {
      const rows = buildGameCheckup({ ...healthy, oldBridges: true })
      expect(kinds(rows)).toStrictEqual(['old-bridges'])
      expect(rows[0].severity).toBe('hint')
    })

    await it('reports a task nobody can finish, and leads to it', async () => {
      const rows = buildGameCheckup({ ...healthy, tasksNeverDone: [{ taskId: 'look', title: 'Find the treasure' }] })
      expect(factOf(rows, 'task-never-done').title).toBe('Find the treasure')
      expect(rows[0].severity).toBe('problem')
      expect(rows[0].link).toStrictEqual({ action: 'win.edit-task', target: 'look' })
    })

    await it('collapses more tasks, wanted items and missing keys than it lists, and loses none', async () => {
      const many = Array.from({ length: CHECKUP_MAX_ROWS_PER_KIND + 2 }, (_, i) => i)
      const placeOf = (i: number) => ({
        ownerKind: 'thing' as const,
        ownerName: `Gate ${i}`,
        mapName: 'Town',
        link: { action: 'win.focus-placement', target: ['town', `p${i}`] as const },
      })
      const rows = buildGameCheckup({
        ...healthy,
        tasksNeverDone: many.map((i) => ({ taskId: `t${i}`, title: `Task ${i}` })),
        itemsNobodyGives: many.map((i) => ({ itemName: `Item ${i}`, askers: [placeOf(i)] })),
        tooFewKeys: many.map((i) => ({ itemName: `Key ${i}`, count: 1, gates: [placeOf(i), placeOf(i)] })),
      })
      expect(rows.length).toBe(3 * (CHECKUP_MAX_ROWS_PER_KIND + 1))
      const more = (kind: string) =>
        rows.find(({ id }) => id === kind)?.places?.map(({ ownerName, link }) => [ownerName, link?.target])
      expect(more('more-tasks-never-done')).toStrictEqual([
        ['Task 5', 't5'],
        ['Task 6', 't6'],
      ])
      expect(more('more-items-nobody-gives')).toStrictEqual([
        ['Item 5', ['town', 'p5']],
        ['Item 6', ['town', 'p6']],
      ])
      expect(more('more-too-few-keys')?.map(([name]) => name)).toStrictEqual(['Key 5', 'Key 6'])
    })

    await it('names an item nobody gives, and leads to who asks for it', async () => {
      const link = { action: 'win.focus-placement', target: ['town', 'p'] } as const
      const asker = { ownerKind: 'thing', ownerName: 'Olaf', mapName: 'Town', link } as const
      const rows = buildGameCheckup({ ...healthy, itemsNobodyGives: [{ itemName: 'Letter', askers: [asker, asker] }] })
      expect(factOf(rows, 'item-nobody-gives')).toStrictEqual({
        kind: 'item-nobody-gives',
        itemName: 'Letter',
        asker,
        others: 1,
      })
      expect([rows[0].severity, rows[0].link]).toStrictEqual(['hint', link])
    })

    await it('hints at gates that use up more keys than there are, and names each', async () => {
      const gate = (id: string) => ({
        ownerKind: 'thing' as const,
        ownerName: 'Gate',
        mapName: 'Cellar',
        link: { action: 'win.focus-placement', target: ['cellar', id] as const },
      })
      const gates = [gate('a'), gate('b')]
      const rows = buildGameCheckup({ ...healthy, tooFewKeys: [{ itemName: 'Key', count: 1, gates }] })
      expect(rows).toStrictEqual([
        {
          id: 'too-few-keys:Key',
          fact: { kind: 'too-few-keys', itemName: 'Key', count: 1, gates: 2 },
          severity: 'hint',
          link: gates[0].link,
          places: gates,
        },
      ])
    })

    await it('hints at holes in the ground in one row, however many maps have some', async () => {
      const groundHoles = [
        { mapId: 'forest', count: 0 },
        { mapId: 'house', count: 3 },
      ]
      const rows = buildGameCheckup({ ...healthy, groundHoles })
      expect(rows.map(({ fact, severity, link }) => ({ fact, severity, link }))).toStrictEqual([
        {
          fact: { kind: 'ground-holes', mapName: "Granny's kitchen", count: 3, others: 0 },
          severity: 'hint',
          link: { action: 'win.open-scene-by-id', target: 'house' },
        },
      ])
      const both = groundHoles.map(({ mapId }) => ({ mapId, count: 2 }))
      expect(factOf(buildGameCheckup({ ...healthy, groundHoles: both }), 'ground-holes').others).toBe(1)
    })

    await it('hints at each language with texts missing, and only at those', async () => {
      const languages = [
        { code: 'en', label: 'English', missing: 0 },
        { code: 'de', label: 'Deutsch', missing: 2 },
      ]
      const rows = buildGameCheckup({ ...healthy, languages })
      expect(kinds(rows)).toStrictEqual(['texts-missing'])
      expect(rows[0].severity).toBe('hint')
      expect(factOf(rows, 'texts-missing')).toStrictEqual({
        kind: 'texts-missing',
        code: 'de',
        label: 'Deutsch',
        count: 2,
      })
    })

    await it('reports enemies nobody can see', async () => {
      const rows = buildGameCheckup({ ...healthy, unseenEnemies: 2 })
      expect([kinds(rows), factOf(rows, 'enemy-unseen').count]).toStrictEqual([['enemy-unseen'], 2])
      expect(kinds(buildGameCheckup({ ...healthy, unseenEnemies: 0 }))).toStrictEqual(['ready'])
    })

    await it('reports people nobody can see', async () => {
      const rows = buildGameCheckup({ ...healthy, unseenPeople: 2 })
      expect([kinds(rows), factOf(rows, 'person-unseen').count]).toStrictEqual([['person-unseen'], 2])
      expect(kinds(buildGameCheckup({ ...healthy, unseenPeople: 0 }))).toStrictEqual(['ready'])
    })

    await it('names a task that asks for something that is gone, once for each thing', async () => {
      const lantern = {
        id: 'lantern',
        title: { en: 'Find the lantern', de: 'Finde die Laterne' },
        showWhen: { flag: 'met' },
        doneWhen: {
          type: 'all' as const,
          of: [{ flag: 'gone' }, { flag: 'gone' }, { type: 'has-item' as const, itemId: 'lamp' }],
        },
      }
      const project = {
        languages: { default: 'de', others: ['en'] },
        flags: [{ id: 'met', name: 'Met', kind: 'yes-no' as const, initial: false, scope: 'game' as const }],
        tasks: [lantern],
        gameSystems: { tasks: { enabled: true } },
      }
      expect(lostTaskRefs(project)).toStrictEqual([
        { taskId: 'lantern', title: 'Finde die Laterne', kind: 'flag', refId: 'gone' },
        { taskId: 'lantern', title: 'Finde die Laterne', kind: 'item', refId: 'lamp' },
      ])
      expect(lostTaskRefs({ ...project, gameSystems: { tasks: { enabled: false } } })).toStrictEqual([])
      const rows = buildGameCheckup({ lostTaskRefs: lostTaskRefs(project) }).filter(
        ({ fact }) => fact.kind === 'task-lost-ref',
      )
      expect(rows.map(({ id, severity, link }) => [id, severity, link])).toStrictEqual([
        ['task-lost-ref:lantern:flag:gone', 'problem', { action: 'win.edit-task', target: 'lantern' }],
        ['task-lost-ref:lantern:item:lamp', 'problem', { action: 'win.edit-task', target: 'lantern' }],
      ])
    })

    await it('names a task that asks for a person who is gone, in the library or made on a map', async () => {
      const along = (entityId: string) => ({ type: 'comes-along' as const, entityId })
      const project = {
        entityLibrary: [{ id: 'ann', name: 'Ann', components: [] }],
        tasks: [
          { id: 'walk', title: 'Walk', doneWhen: { type: 'any' as const, of: ['ann', 'ben', 'cat', ''].map(along) } },
        ],
        gameSystems: { tasks: { enabled: true } },
      }
      const inline = { id: 'ben', name: 'Ben', components: [] }
      const maps = [{ id: 'm', objectPlacements: [{ id: 'p', inline }] }] as unknown as MapData[]
      expect(lostTaskRefs(project, maps).map(({ kind, refId }) => [kind, refId])).toStrictEqual([
        ['person', 'cat'],
        ['person', ''],
      ])
    })

    await it('sends the missing hero to the Characters gallery', async () => {
      const rows = buildGameCheckup({ ...healthy, playerActorId: null })
      expect(kinds(rows)).toStrictEqual(['no-hero'])
      expect(rows[0].severity).toBe('problem')
      expect(rows[0].link).toStrictEqual({ action: 'win.library-chip', target: 'characters' })
      // One character exists, so the row means "pick", not "make".
      expect(factOf(rows, 'no-hero').characterCount).toBe(1)
    })

    await it('treats a player id no character answers to as no hero', async () => {
      // Only reachable from a hand-edited project file — `removeEntity`
      // clears `playerActorId` with the hero — but it is exactly the
      // state where the game starts with nobody in it.
      const rows = buildGameCheckup({ ...healthy, playerActorId: 'ganon' })
      expect(kinds(rows)).toStrictEqual(['no-hero'])
    })

    await it('takes the player id at its word with no character list', async () => {
      const rows = buildGameCheckup({ ...healthy, characterIds: undefined, playerActorId: 'whoever' })
      expect(kinds(rows)).toStrictEqual(['ready'])
    })

    await it('treats an empty player id as unset', async () => {
      expect(kinds(buildGameCheckup({ ...healthy, playerActorId: '' }))).toStrictEqual(['no-hero'])
    })

    await it('names every picture that did not load', async () => {
      const rows = buildGameCheckup({
        ...healthy,
        maps: [...healthy.maps].map((map, i) => ({ ...map, spriteSetIds: i === 0 ? ['water'] : [] })),
        missingPictures: [
          { spriteSetId: 'water', name: 'Water', file: 'water.png' },
          { spriteSetId: 'grass', name: 'Grass', file: '' },
        ],
      })
      expect(rows.map((row) => row.id)).toStrictEqual(['picture-missing:water', 'picture-missing:grass'])
      expect(rows[0].severity).toBe('problem')
      expect(factOf(rows, 'picture-missing')).toStrictEqual({
        kind: 'picture-missing',
        name: 'Water',
        file: 'water.png',
        mapNames: [[...healthy.maps][0].name],
      })
    })

    await it('says of a sheet which of its pictures is wrong, and leads there', async () => {
      const pieces = [
        { index: 1, at: { col: 4, row: 2 } },
        { index: 3, at: null },
      ]
      const rows = buildGameCheckup({
        ...healthy,
        unreadOnSheets: [{ spriteSetId: 'trees', name: 'Trees', pieces, buildings: [] }],
      })
      expect(rows).toStrictEqual([
        {
          id: 'pieces-unread:trees',
          fact: { kind: 'pieces-unread', name: 'Trees', places: [{ column: 5, row: 3 }, { number: 4 }] },
          severity: 'problem',
          link: { action: 'win.open-tileset', target: 'trees' },
        },
      ])
    })

    await it('tells the buildings of a tileset that did not open, by the names they have', async () => {
      const buildings = [
        { index: 0, name: 'Hut' },
        { index: 2, name: '' },
      ]
      const sheet = { spriteSetId: 'trees', name: 'Trees', pieces: [], buildings }
      expect(buildGameCheckup({ ...healthy, unreadOnSheets: [sheet] })).toStrictEqual([
        {
          id: 'buildings-unread:trees',
          fact: { kind: 'buildings-unread', name: 'Trees', names: ['Hut'], count: 2 },
          severity: 'problem',
          link: null,
        },
      ])
    })

    await it('names every map and every entry that could not be read', async () => {
      // As in the app: the door knows only that its map is not among the ones that opened.
      const inline = { id: 'gate', name: 'Gate', components: [{ type: 'teleport', targetMapId: 'cave' }] }
      const placement = { id: 'gate', layerId: 'l', tileX: 0, tileY: 0, inline }
      const forest = { id: 'forest', name: 'Whispering forest', objectPlacements: [placement] } as unknown as MapData
      const rows = buildGameCheckup({
        ...healthy,
        missingMaps: [{ mapId: 'cave', name: 'Cave', file: 'cave.json' }],
        unreadEntries: ['Pip', ''],
        unreadOnMaps: [{ mapId: 'forest', names: ['Pond', '', 'Pond', 'Bird'] }],
        startMapId: 'cave',
        doors: [...healthy.doors, ...collectAtlasTeleports([forest], [])],
      })
      expect(rows.map(({ fact }) => fact)).toStrictEqual([
        { kind: 'map-missing', name: 'Cave', file: 'cave.json' },
        { kind: 'map-parts-unread', mapName: 'Whispering forest', names: ['Pond', 'Bird'], count: 4 },
        { kind: 'entries-unread', names: ['Pip'], count: 2 },
      ])
    })

    await it('reports text that is hard to read, with nowhere to go for it', async () => {
      const rows = buildGameCheckup({ ...healthy, hardToRead: true })
      expect(kinds(rows)).toStrictEqual(['hard-to-read'])
      expect(rows[0].severity).toBe('problem')
      expect(rows[0].link).toBe(null)
    })

    await it('reports a start map the project does not have', async () => {
      const rows = buildGameCheckup({ ...healthy, startMapId: 'dungeon' })
      // "forest" is now reachable through the house door, "house"
      // through the forest door — only the start map is missing.
      expect(kinds(rows)).toStrictEqual(['no-start-map'])
      expect(factOf(rows, 'no-start-map').mapCount).toBe(2)
      // Two maps to choose from, so the Start group right below answers
      // it and the row carries no action of its own.
      expect(rows[0].link).toBe(null)
    })

    await it('names the map a dangling door sits in, and links to the door', async () => {
      const rows = buildGameCheckup({
        ...healthy,
        doors: [door('forest', 'house'), door('house', 'forest'), door('forest', null, 'gate', ' Shed  ')],
      })
      expect(kinds(rows)).toStrictEqual(['door-goes-nowhere'])
      const fact = factOf(rows, 'door-goes-nowhere')
      expect(fact.mapName).toBe('Whispering forest')
      expect(fact.placementId).toBe('gate')
      expect(fact.doorLabel).toBe('Shed')
      expect(rows[0].id).toBe('door-goes-nowhere:forest:gate')
      expect(rows[0].link).toStrictEqual({ action: 'win.focus-placement', target: ['forest', 'gate'] })
    })

    await it('falls back to the map id when a map carries no name', async () => {
      const rows = buildGameCheckup({
        ...healthy,
        maps: [{ id: 'forest' }, { id: 'house', name: '  ' }],
        doors: [door('house', null, 'gate')],
      })
      expect(factOf(rows, 'door-goes-nowhere').mapName).toBe('house')
      expect(factOf(rows, 'map-unreachable').mapName).toBe('house')
    })

    await it('collapses more dangling doors than it lists', async () => {
      const many = Array.from({ length: CHECKUP_MAX_ROWS_PER_KIND + 3 }, (_, i) => door('forest', null, `gate-${i}`))
      const rows = buildGameCheckup({ ...healthy, doors: [...healthy.doors, ...many] })
      expect(rows.filter((row) => row.fact.kind === 'door-goes-nowhere').length).toBe(CHECKUP_MAX_ROWS_PER_KIND)
      expect(factOf(rows, 'more-doors').count).toBe(3)
      expect(rows[rows.length - 1].places?.map(({ link }) => link?.target)).toStrictEqual([
        ['forest', 'gate-5'],
        ['forest', 'gate-6'],
        ['forest', 'gate-7'],
      ])
    })

    await it('hints at a map no door leads to', async () => {
      const rows = buildGameCheckup({ ...healthy, doors: [door('house', 'forest')] })
      expect(kinds(rows)).toStrictEqual(['map-unreachable'])
      const row = rows[0]
      expect(row.severity).toBe('hint')
      expect(factOf(rows, 'map-unreachable').mapName).toBe("Granny's kitchen")
      // The World with that map selected, not with the one looked at last.
      expect(row.link).toStrictEqual({ action: 'win.show-in-world', target: 'house' })
    })

    await it('never hints at the start map, which needs no door', async () => {
      // No door leads into "forest" either, but the hero starts there.
      const rows = buildGameCheckup({ ...healthy, doors: [door('forest', 'house')] })
      expect(kinds(rows)).toStrictEqual(['ready'])
    })

    await it('does not let a door to its own map count as a way in', async () => {
      const rows = buildGameCheckup({ ...healthy, doors: [door('house', 'house', 'stairs')] })
      expect(kinds(rows)).toStrictEqual(['map-unreachable'])
      expect(factOf(rows, 'map-unreachable').mapId).toBe('house')
    })

    await it('has one row for rooms that only lead to each other, and names each', async () => {
      const maps = ['forest', 'room1', 'room2', 'room3'].map((id) => ({ id, name: id.toUpperCase() }))
      const doors = [door('room1', 'room2'), door('room2', 'room1'), door('room2', 'room3'), door('room3', 'room2')]
      const [row, ...others] = buildGameCheckup({ ...healthy, maps, doors })
      expect(others).toStrictEqual([])
      expect([row.severity, row.link]).toStrictEqual(['hint', { action: 'win.show-in-world', target: 'room1' }])
      expect(row.fact).toStrictEqual({ kind: 'maps-apart', mapName: 'ROOM1', others: 2 })
      expect(row.places?.map(({ ownerName }) => ownerName)).toStrictEqual(['ROOM1', 'ROOM2', 'ROOM3'])
      const joined = buildGameCheckup({ ...healthy, maps, doors: [...doors, door('forest', 'room3')] })
      expect(kinds(joined)).toStrictEqual(['ready'])
      // The map that did not open may have the door.
      const missingMaps = [{ mapId: 'gone', name: 'Gone', file: 'gone.json' }]
      expect(kinds(buildGameCheckup({ ...healthy, maps, doors, missingMaps }))).toStrictEqual(['map-missing'])
    })

    await it('counts a step that takes the hero to a map as a way in', async () => {
      const ways = [{ from: 'forest', to: 'house' }]
      expect(kinds(buildGameCheckup({ ...healthy, doors: [], ways }))).toStrictEqual(['ready'])
    })

    await it('collapses more unreachable maps than it lists', async () => {
      const maps = [
        { id: 'forest', name: 'Whispering forest' },
        ...Array.from({ length: CHECKUP_MAX_ROWS_PER_KIND + 2 }, (_, i) => ({ id: `m${i}`, name: `Map ${i}` })),
      ]
      const rows = buildGameCheckup({ ...healthy, maps, doors: [] })
      expect(rows.filter((row) => row.fact.kind === 'map-unreachable').length).toBe(CHECKUP_MAX_ROWS_PER_KIND)
      expect(factOf(rows, 'more-unreachable').count).toBe(2)
      const more = rows.find((row) => row.fact.kind === 'more-unreachable')
      expect(more?.places?.map(({ ownerName, link }) => [ownerName, link?.target])).toStrictEqual([
        ['Map 5', 'm5'],
        ['Map 6', 'm6'],
      ])
    })

    await it('orders problems before hints, and keeps problem order fixed', async () => {
      const rows = buildGameCheckup({
        maps: [
          { id: 'forest', name: 'Whispering forest' },
          { id: 'house', name: "Granny's kitchen" },
        ],
        doors: [door('forest', null, 'gate')],
        characterIds: ['link'],
      })
      expect(kinds(rows)).toStrictEqual([
        'no-hero',
        'no-start-map',
        'door-goes-nowhere',
        'map-unreachable',
        'map-unreachable',
      ])
      // With no start map, neither map is excused its missing door.
      expect(rows.filter((row) => row.severity === 'problem').length).toBe(3)
    })

    await it('keeps the dangling-door rows in the order the doors arrive', async () => {
      const rows = buildGameCheckup({
        ...healthy,
        doors: [door('house', null, 'b'), door('forest', null, 'a'), ...healthy.doors],
      })
      expect(rows.map((row) => row.id)).toStrictEqual(['door-goes-nowhere:house:b', 'door-goes-nowhere:forest:a'])
    })

    await it('names who should walk a round and has no stops, goes there, and counts the rest', async () => {
      const lost = (n: number) =>
        Array.from({ length: n }, (_v, i) => ({ mapId: 'house', placementId: `p${i}`, name: `Beetle ${i}` }))
      expect(buildGameCheckup({ ...healthy, withoutStops: lost(1) })).toStrictEqual([
        {
          id: 'no-stops:house:p0',
          fact: { kind: 'no-stops', name: 'Beetle 0', mapName: "Granny's kitchen" },
          severity: 'hint',
          link: { action: 'win.focus-placement', target: ['house', 'p0'] },
        },
      ])
      const many = buildGameCheckup({ ...healthy, withoutStops: lost(CHECKUP_MAX_ROWS_PER_KIND + 2) })
      expect(many.length).toBe(CHECKUP_MAX_ROWS_PER_KIND + 1)
      expect(factOf(many, 'more-no-stops').count).toBe(2)
    })

    await it('names a map with a second start, and goes to the one that does nothing', async () => {
      expect(buildGameCheckup({ ...healthy, startsTooMany: [{ mapId: 'house', placementId: 'p1' }] })).toStrictEqual([
        {
          id: 'two-starts:house',
          fact: { kind: 'two-starts', mapName: "Granny's kitchen" },
          severity: 'hint',
          link: { action: 'win.focus-placement', target: ['house', 'p1'] },
        },
      ])
    })

    await it('has a line for a system that is off and used, and is not ready then', async () => {
      const link = { action: 'win.focus-placement', target: ['house', 'p0'] } as const
      const off = { systemId: 'companion', label: 'Friends', firstUser: 'Anna', others: 1 }
      const users = ['Anna', 'House'].map(
        (ownerName) => ({ ownerKind: 'thing', ownerName, mapName: null, link }) as const,
      )
      expect(buildGameCheckup({ ...healthy, systemsOff: [{ ...off, link, users }] })).toStrictEqual([
        { id: 'system-off:companion', fact: { kind: 'system-off', ...off }, severity: 'hint', link, places: users },
      ])
    })

    await it('names the first list with a step nothing reaches, and opens it', async () => {
      const link = { action: 'win.open-object', target: 'guard' }
      const owner = { ownerKind: 'thing', ownerName: 'Guard' } as const
      expect(
        buildGameCheckup({
          ...healthy,
          neverHappens: [
            { owner, link },
            { owner, link },
          ],
        }),
      ).toStrictEqual([
        {
          id: 'never-happens',
          fact: { kind: 'never-happens', owner, others: 1 },
          severity: 'hint',
          link,
          places: [
            { ...owner, mapName: null, link },
            { ...owner, mapName: null, link },
          ],
        },
      ])
    })

    await it('names the first unfinished thing and opens it', async () => {
      const link = { action: 'win.open-object', target: 'shop' }
      const rows = buildGameCheckup({
        ...healthy,
        unfinished: [
          { name: 'Shop', link },
          { name: 'Chest', link },
        ],
      })
      expect(rows).toStrictEqual([
        {
          id: 'unfinished',
          fact: { kind: 'unfinished', name: 'Shop', others: 1 },
          severity: 'hint',
          link,
          places: [
            { ownerKind: 'thing', ownerName: 'Shop', mapName: null, link },
            { ownerKind: 'thing', ownerName: 'Chest', mapName: null, link },
          ],
        },
      ])
      expect(kinds(buildGameCheckup({ ...healthy, unfinished: [] }))).toStrictEqual(['ready'])
    })
  })
}
