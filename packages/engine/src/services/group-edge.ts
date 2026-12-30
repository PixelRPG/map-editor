import type { Scene } from 'excalibur'
import { GroupStepComponent } from '../components/group-step.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { mayStepInGroup } from '../utils/group-camera.ts'
import { filmedMap, groupStage, memberAt } from './group-film.ts'
import { heroesPlayedHere } from './whose-eyes.ts'

/**
 * The edge of the one picture several heroes share: nobody goes further than its
 * widest step still shows everybody. Takes back what the last frame moved them
 * over it, whatever that was: keys, stick, finger, a tapped way or a blow.
 *
 * Only their own step is refused, never somebody else's, so whoever is asked
 * later counts as still where they were. A scene goes on as written and may lead
 * them apart; `GatherHeroesSystem` brings them together after it.
 */
export function holdInPicture(scene: Scene, { mapData }: MapResource): void {
  const heroes = heroesPlayedHere(scene)
  for (const hero of heroes) {
    const step = hero.get(GroupStepComponent)
    if (step) step.heldX = step.heldY = 0
  }
  // One who plays alone has no such edge, and most games have only one.
  const stage = heroes.length > 1 ? groupStage(scene, filmedMap(mapData)) : null
  if (!stage) return
  const members = heroes.map((hero) => {
    const { x, y } = hero.has(MoveRouteComponent) ? hero.pos : hero.oldPos
    return memberAt(hero, x, y)
  })
  for (const [i, hero] of heroes.entries()) {
    if (hero.has(MoveRouteComponent)) continue
    const { pos, oldPos } = hero
    const may = mayStepInGroup(members, i, memberAt(hero, pos.x, pos.y), stage)
    const step = hero.get(GroupStepComponent)
    if (step && !may.x) step.heldX = Math.sign(pos.x - oldPos.x)
    if (step && !may.y) step.heldY = Math.sign(pos.y - oldPos.y)
    if (!may.x) pos.x = oldPos.x
    if (!may.y) pos.y = oldPos.y
    members[i] = memberAt(hero, pos.x, pos.y)
  }
}
