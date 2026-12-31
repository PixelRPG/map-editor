import type Gtk from '@girs/gtk-4.0'
import { discardWhenClosed } from '@pixelrpg/gjs'

import { JoinDialog } from '../widgets/join-dialog.ts'
import type { DiscoveredService } from './lan-discovery-parse.ts'

/** Where a join says how it is going. */
export interface JoinSurface {
  /** On the way in. Returns how to take that down again. */
  progress(message: string): () => void
  problem(sentence: string): void
  /** In: the game opens now. */
  joined?(): void
}

export interface JoinHost {
  getParentWindow(): Gtk.Widget
  hasOpenGame(): boolean
  /** The games nearby that are known right now. */
  getNearby(): Iterable<DiscoveredService>
  /** Look for games nearby for as long as the dialog is open. */
  setLooking(looking: boolean): void
  joinCode(roomId: string, on: JoinSurface): Promise<unknown>
  joinGame(service: DiscoveredService, on: JoinSurface): Promise<unknown>
  /** Stop a join that is on its way. */
  callOff(): void
}

/** Owns the "Join a game" dialog. */
export class JoinController {
  private _dialog: JoinDialog | null = null

  constructor(private readonly host: JoinHost) {}

  /** With a `code` out of a link the join starts at once: following the link is the consent. */
  present(code?: string): JoinDialog {
    const dialog = this._dialog ?? this._open()
    if (code !== undefined && !dialog.busy) {
      dialog.code = code
      void this.host.joinCode(code, this._surface(dialog))
    }
    return dialog
  }

  added(service: DiscoveredService): void {
    this._dialog?.addGame(service)
  }

  removed(name: string): void {
    this._dialog?.removeGame(name)
  }

  private _open(): JoinDialog {
    const dialog = discardWhenClosed(new JoinDialog({ hasOpenGame: this.host.hasOpenGame() }))
    this._dialog = dialog
    for (const service of this.host.getNearby()) dialog.addGame(service)
    dialog.connect('code-entered', (_dialog, roomId) => {
      void this.host.joinCode(roomId, this._surface(dialog))
    })
    dialog.connect('game-picked', (_dialog, service) => {
      void this.host.joinGame(service, this._surface(dialog))
    })
    dialog.connect('closed', () => {
      this._dialog = null
      this.host.setLooking(false)
      if (dialog.busy) this.host.callOff()
    })
    this.host.setLooking(true)
    dialog.present(this.host.getParentWindow())
    return dialog
  }

  private _surface(dialog: JoinDialog): JoinSurface {
    return {
      progress: () => {
        dialog.problem = null
        dialog.busy = true
        return () => {
          dialog.busy = false
        }
      },
      problem: (sentence) => {
        dialog.problem = sentence
      },
      joined: () => dialog.close(),
    }
  }
}
