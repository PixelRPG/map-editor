import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { shippedPictureName } from '@pixelrpg/gjs'
import { uiLocale } from '@pixelrpg/gjs/ui-locale'
import { gettext as _, ngettext } from 'gettext'

import type { WindowToasts } from '../widgets/window-toasts.ts'
import { readProposed } from './clothes-now.ts'
import { clothesName } from './draw-clothes.ts'
import { Matter } from './matters.ts'
import { itemNameHere, nameOfPicture, namesOfLook } from './picture-name.ts'
import type { ProjectStore } from './project-store.ts'
import { Proposals, type WaitingProposal } from './proposals.ts'

/** The assistant may propose several things one after the other, and the page that is open takes a look first. */
const SETTLES_MS = 800

/** So long it can be read, in seconds: it comes unasked, and once. */
const SHOWN = 10

export interface ProposalLineHost {
  readonly store: Pick<ProjectStore, 'on' | 'resource' | 'data' | 'pictures' | 'items'>
  readonly toasts: Pick<WindowToasts, 'about' | 'offer'>
  /** A game runs, or a dialog is open: then nothing is said before {@link ProposalLine.freed}. */
  isBusy(): boolean
  /** Shows the picture or the figure to draw on, with the proposal beside it. */
  open(proposal: WaitingProposal): void
  /** Shows the list of all that wait. */
  openList(): void
}

/** Says once of each proposal of the assistant that it is there, and leads to it. The way to all that wait is in the menu as long as there are some. */
export class ProposalLine {
  readonly action = new Gio.SimpleAction({ name: 'show-proposals', enabled: false })
  private proposals: Proposals | null = null
  private stop = () => {}
  private timer = 0
  private isHeld = false

  constructor(
    private readonly host: ProposalLineHost,
    private readonly of: (projectPath: string) => Proposals = (path) => new Proposals(path),
  ) {
    host.store.on('project-changed', () => this.follow())
    // Somebody may draw by themselves what was proposed.
    host.store.on('picture-changed', () => this.lookSoon())
    this.action.connect('activate', () => host.openList())
  }

  /** The game may have stopped or the dialog was closed: what had to wait is said, if so. */
  freed(): void {
    if (this.isHeld) this.lookSoon()
  }

  /** The window goes. */
  close(): void {
    this.stop()
    this.stop = () => {}
    if (this.timer) GLib.source_remove(this.timer)
    this.timer = 0
    this.isHeld = false
    this.proposals = null
    this.action.set_enabled(false)
  }

  private follow(): void {
    this.close()
    const path = this.host.store.resource?.path
    if (!path) return
    this.proposals = this.of(path)
    this.stop = this.proposals.follow(() => this.lookSoon())
    this.lookSoon()
  }

  private lookSoon(): void {
    if (this.timer || !this.proposals) return
    this.timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SETTLES_MS, () => {
      this.timer = 0
      this.look()
      return GLib.SOURCE_REMOVE
    })
  }

  private look(): void {
    const { host, proposals } = this
    this.isHeld = host.isBusy()
    if (!proposals) return
    const waiting = proposals.waiting(readProposed(host.store))
    this.action.set_enabled(waiting.length > 0)
    if (this.isHeld) return
    const { told } = proposals
    if (waiting.every(({ at }) => told.includes(at))) return
    proposals.tell(...waiting.map(({ at }) => at))
    const [latest] = waiting
    // Translators: a button: it opens the picture that the assistant would draw otherwise.
    const show = _('Show me')
    host.toasts.about(Matter.Proposal, () =>
      host.toasts.offer(
        this.words(waiting),
        show,
        () => (waiting.length > 1 ? host.openList() : host.open(latest)),
        SHOWN,
      ),
    )
  }

  private words(waiting: readonly WaitingProposal[]): string {
    if (waiting.length > 1) {
      // Translators: %d is two or more; one alone is said with the name of its picture.
      const count = ngettext('%d proposal of the assistant', '%d proposals of the assistant', waiting.length)
      return count.replace('%d', String(waiting.length))
    }
    const name = nameOfProposal(this.host.store, waiting[0])
    // Translators: the assistant would draw a picture of the game otherwise; %s is what it shows, "Sign" or the name of a person.
    if (name) return _('The assistant has a proposal for “%s”.').replace('%s', () => name)
    return _('The assistant has a proposal for a picture.')
  }
}

/** What the picture shows, who the figure is, or what is worn by whom. */
export function nameOfProposal(
  store: Pick<ProjectStore, 'data' | 'resource'>,
  { place, isForFigure, clothes }: WaitingProposal,
): string | undefined {
  const { data } = store
  const locale = uiLocale()
  const item = clothes && data?.items?.find(({ id }) => id === clothes.item)
  if (data && item) {
    return clothesName(itemNameHere(item, data, locale), namesOfLook(data, clothes.figure, locale).join(', '))
  }
  if (!isForFigure) return nameOfPicture(store, place, locale, shippedPictureName)
  return data ? namesOfLook(data, place.spriteSetId, locale)[0] : undefined
}
