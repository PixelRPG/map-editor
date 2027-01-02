import type { Scene } from 'excalibur'
import { MapScene } from '../scenes/map.scene.ts'
import { isWorldAlive } from '../services/runtime-mode.ts'
import { EngineEvent } from '../types/index.ts'
import { TileCommand } from './paint-tile.command.ts'
import { ResizeMapCommand } from './resize-map.command.ts'
import type { GroundPlace } from '../services/tile-history.ts'
import { type Command, type CommandDirection, runCommand } from './types.ts'
import { EditZoneCommand, PaintZoneCommand } from './zone.command.ts'

/**
 * Do one step of the op-log on a map. Everything that is a step, somebody's own
 * or a friend's, comes through here: a tile edit then goes into the history of
 * the map, which merely drawing it does not do. Whoever plays on the map hears of it
 * (`MAP_BUILT`), also where it is not the one on the screen, and gets the music and the light of
 * another area without a step (`MAP_AIR_CHANGED`). Options as in {@link TileCommand.make}.
 */
export function runEdit(
  command: Command,
  direction: CommandDirection,
  scene: Scene,
  how?: Parameters<TileCommand<{ layerId: string }>['make']>[1] & GroundPlace,
): void {
  if (direction === 'apply' && command instanceof TileCommand) command.make(scene, how)
  else if (command instanceof ResizeMapCommand) {
    if (direction === 'revert') command.revert(scene, how)
    else command.make(scene, how)
  } else runCommand(command, direction, scene)
  if (!(scene instanceof MapScene) || !isWorldAlive(scene)) return
  if (command instanceof PaintZoneCommand || command instanceof EditZoneCommand) {
    scene.mapEvents.emit(EngineEvent.MAP_AIR_CHANGED, {})
  }
  scene.mapEvents.emit(EngineEvent.MAP_BUILT, { command })
}
