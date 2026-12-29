import { Component } from 'excalibur'
import type { SaveFile } from '../format/save-file.ts'
import type { SaveSlotId } from '../services/save-store.ts'

/** Which saves belong to this run. One object for the whole run, through every door. */
export interface RunSaves {
  /** The header of the save the run goes on from, with the keys of a newer build; empty in a new game. */
  readonly header: Partial<Omit<SaveFile, 'record'>>
  /** The slots the run came from or has saved into. */
  readonly slots: Set<SaveSlotId>
  /**
   * When this playthrough was last saved, in ms since the epoch, also by itself.
   * A run that goes on from a save begins with the time of that. Absent = not yet.
   */
  lastSavedAt?: number
}

/**
 * What saving has to remember during a run, on the session singleton.
 * `SaveSystem` sets a new one when a run begins; `ProjectLoader.loadMap`
 * hands it on to the next map.
 */
export class SaveSessionComponent extends Component {
  /** How long the player has played. `MapScene.update` counts it, and a pause does not count. */
  public playTimeMs = 0
  /** The game wants to save by itself as soon as nothing holds it up. */
  public autosaveDue = false
  /** A step of the game asked for that save, so the player hears how it went. */
  public askedByStep = false
  /** A door was entered: an autosave waits for the other side. */
  public leaving = false
  /** Something happened that nobody wants to lose: it is saved as soon as the moment is calm. */
  public momentDue = false
  /** Since the game last saved by itself. */
  public msSinceAutosave = Number.POSITIVE_INFINITY
  /** The hero of the player here has gone, turned or arrived somewhere since then. */
  public movedSinceAutosave = false
  public saves: RunSaves = { header: {}, slots: new Set() }
}
