/**
 * One edit of each kind, by whoever leads a run of `games/harvest` and builds while a friend plays on. Each of them has
 * to be at the friend's device after a moment, over whatever line there is. The ground and the things are in `play-along.mjs`.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { GAME } from './harvest-child.mjs'
import { sees } from './player.mjs'

const json = JSON.stringify
/** The guest buys one afterwards. */
export const CANDLE_PRICE = 3
/** The hero of the guest looks like the one of the leader from then on. */
const COAT = 'people-child-curls'
const PICTURE = readFileSync(join(GAME, 'spritesets', 'people-child.png')).toString('base64')

/** The mark of the project of the run: the same wherever it is the same. */
export const GAME_MARK = `pixelrpg.together.game.marks(pixelrpg.excalibur.currentScene.mapResource.mapData.id, []).game`

const edit = (what) => `(() => {
  const { data } = pixelrpg.gameProjectResource
  const put = (list, id, more) => {
    const at = list.findIndex((one) => one.id === id)
    list[at] = { ...list[at], ...more }
  }
  ${what}
  pixelrpg.projectChanged()
  return true
})()`

const swimming = (enabled) => `data.gameSystems = { ...data.gameSystems, swimming: { enabled: ${enabled} } }`

/** What is in `game-project.json`. Two devices have the same of it when it has the same mark. */
const EDITS = {
  'the thing': `put(data.entityLibrary, 'cabbage', { name: 'Big cabbage' })`,
  'the person': `put(data.entityLibrary, 'granny', { name: 'Grandma' })`,
  'the item': `put(data.items, 'candle', { price: ${CANDLE_PRICE} })`,
  'the task': `put(data.tasks, 'feast-cake', { title: { en: 'The large cake', de: 'Der große Kuchen' } })`,
  'the flag': `put(data.flags, 'cake-begun', { name: 'Somebody waits for the cake' })`,
  'the list': `put(data.routines, 'cake-needs', { name: 'What is missing' })`,
  'the languages': `data.languages = { ...data.languages, others: [...data.languages.others, 'fr'] }`,
  'a part of the game that goes off': swimming(false),
  'the same part back again': swimming(true),
  'the sounds': `data.sounds = [
    ...data.sounds,
    { id: 'ding', name: 'Ding', path: 'sounds/ding-1.ogg', kind: 'sfx' },
    { id: 'tune', name: 'Tune', path: 'sounds/tune-1.ogg', kind: 'music' },
  ]`,
}

/** The game has no sound of its own, so two of the app stand in for what somebody recorded. */
const RECORDED = `(() => {
  const { loader } = pixelrpg
  const files = { 'sounds/ding-1.ogg': 'chest.ogg', 'sounds/tune-1.ogg': 'forest-ambience.ogg' }
  const { soundPath } = loader
  const folder = loader.sounds.host.assetRoot().replace(/\\/+$/, '') + '/assets/sounds/'
  loader.soundPath = (path) => (files[path] ? folder + files[path] : soundPath.call(loader, path))
  return true
})()`

/** The short one can be played, and nothing is on its way any more. */
const HAS_SOUNDS = `(() => {
  const { sounds } = pixelrpg.loader
  return sounds.missing().length === 0 && sounds.brought.size === 2 && sounds.service?.effects.get('ding')?.isLoaded === true
})()`

const MUSIC = `pixelrpg.loader.sounds.player.currentMusic()?.soundId`
const AIR = `(() => {
  const map = pixelrpg.excalibur.currentScene.mapResource.mapData
  Object.assign(map, { music: { soundId: 'tune' }, mood: 'evening' })
  pixelrpg.mapAirChanged(map.id)
  return true
})()`
const MOOD = `pixelrpg.excalibur.currentScene.mapResource.mapData.mood`

/** The size of the map on the screen and where its first tile is, and the mark of all that is on it. */
const SIZE_AND_MARK = `(() => {
  const { id, columns, rows, origin } = pixelrpg.excalibur.currentScene.mapResource.mapData
  const [mark] = Object.values(pixelrpg.together.game.marks(id, []).maps)
  return [columns, rows, origin?.x ?? 0, origin?.y ?? 0, mark].join(' ')
})()`
/** Room at the left, and a column less at the right. */
const SIZES = {
  'a larger map': '{ columns: columns + 2, rows, origin: { x: x - 2, y } }',
  'a smaller map': '{ columns: columns - 1, rows, origin: { x, y } }',
}
const resize = (bounds) => `(() => {
  const { columns, rows, origin: { x, y } = { x: 0, y: 0 } } = pixelrpg.excalibur.currentScene.mapResource.mapData
  return resizeMap(${bounds})
})()`

/** The first sheet of the game that the map does not draw from yet. */
const ANOTHER_SHEET = `(() => {
  const { excalibur, gameProjectResource } = pixelrpg
  const map = excalibur.currentScene.mapResource
  const { id, spriteSets } = map.mapData
  const ref = gameProjectResource.data.spriteSets.find((one) => !spriteSets.some((its) => its.id === one.id))
  map.mapData.spriteSets = [...spriteSets, { ...ref, path: '../' + ref.path, firstGid: 655360000 }]
  map.takeSpriteSets()
  pixelrpg.mapSheetsChanged(id)
  return true
})()`

/** A stroke that leaves another picture. */
const DRAWN = `(() => {
  const bytes = Uint8Array.from(atob(${json(PICTURE)}), (letter) => letter.charCodeAt(0))
  pixelrpg.loader.hostPicture = (id) => (id === ${json(COAT)} ? bytes : null)
  void pixelrpg.pictureChanged(${json(COAT)}, () => pixelrpg.gameProjectResource.spriteSets.get(${json(COAT)}).data)
  return true
})()`
const HAS_PICTURE = `[...pixelrpg.gameProjectResource.spriteSets.get(${json(COAT)}).imageLoaders.values()]
  .some(({ path }) => path.endsWith(${json(PICTURE)}))`

/** Does all of them, one after the other, and says how long each took to be at the guest. */
export async function editEachKind({ leader, guest }, say) {
  const arrives = async (what, edit, condition) => {
    const since = performance.now()
    await leader.evaluate(edit)
    await sees(guest, what, await condition())
    say(`${what}: at the guest after ${Math.round(performance.now() - since)} ms`)
  }
  await leader.evaluate(RECORDED)
  for (const [what, change] of Object.entries(EDITS)) {
    const before = await leader.evaluate(GAME_MARK)
    await arrives(what, edit(change), async () => {
      const mark = await leader.evaluate(GAME_MARK)
      if (mark === before) throw new Error(`${what} is not in the run of the leader`)
      return `${GAME_MARK} === ${json(mark)}`
    })
  }
  await arrives('the files of both sounds', 'true', async () => HAS_SOUNDS)
  await arrives('the music and the mood', AIR, async () => `${MUSIC} === 'tune' && ${MOOD} === 'evening'`)
  await arrives('the picture', DRAWN, async () => HAS_PICTURE)
  await arrives(
    'a tileset more on the map',
    ANOTHER_SHEET,
    async () => `${SIZE_AND_MARK} === ${json(await leader.evaluate(SIZE_AND_MARK))}`,
  )
  // A page of the game has no dialog for it, and only the GTK window brings the edit.
  if (!(await leader.evaluate(`typeof globalThis.resizeMap === 'function'`))) {
    say('the size of the map: left out, for a browser leads')
    return
  }
  const sizeIsThere = async (before) => {
    const now = await leader.evaluate(SIZE_AND_MARK)
    if (now === before) throw new Error('The map of the leader has the size it had')
    return `${SIZE_AND_MARK} === ${json(now)}`
  }
  for (const [what, bounds] of Object.entries(SIZES)) {
    const before = await leader.evaluate(SIZE_AND_MARK)
    await arrives(what, resize(bounds), () => sizeIsThere(before))
    await arrives(`the undo of ${what}`, 'pixelrpg.undo()', async () => `${SIZE_AND_MARK} === ${json(before)}`)
  }
}
