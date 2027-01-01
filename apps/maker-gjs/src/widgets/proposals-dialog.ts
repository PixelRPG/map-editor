import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { Picture } from '@pixelrpg/drawing'
import { discard, discardWhenClosed, signalsOf, SmallPicture } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { WaitingProposal } from '../services/proposals.ts'

const PICTURE_PX = 48

export interface ProposalsDialogHost {
  /** Those nobody has answered, as they are now. */
  waiting(): readonly WaitingProposal[]
  /** What its picture shows, if somebody gave it a name. */
  nameOf(proposal: WaitingProposal): string | undefined
  /** What it is worn on, for clothes. */
  below(proposal: WaitingProposal): Picture | null
  /** Shows the page with it, above `parent`. */
  open(parent: Gtk.Widget, proposal: WaitingProposal): void
  /** Tells whenever one came, went or was answered, until the answer is called. */
  follow(changed: () => void): () => void
}

/** All proposals of the assistant that wait for an answer, each with the way to its page. One comes back here from there. */
export function presentProposals(parent: Gtk.Widget, host: ProposalsDialogHost): Adw.Dialog {
  const dialog = new Adw.Dialog({
    // Translators: the title of a list: pictures the assistant would draw otherwise.
    title: _('Proposals of the assistant'),
    contentWidth: 420,
  })
  const group = new Adw.PreferencesGroup()
  const rows = new Map<number, Adw.ActionRow>()

  const show = () => {
    const waiting = host.waiting()
    group.set_description(
      waiting.length > 0
        ? _('Nothing changes until you take one.')
        : // Translators: in the list of proposals of the assistant, after the last one was answered.
          _('You have answered all of them.'),
    )
    for (const [at, row] of rows) {
      if (waiting.some((proposal) => proposal.at === at)) continue
      rows.delete(at)
      discard(group, row)
    }
    // Those that are there stay, or the keyboard would lose its place.
    for (const proposal of [...waiting].reverse()) {
      if (rows.has(proposal.at)) continue
      const row = rowFor(proposal, host, () => host.open(dialog, proposal))
      rows.set(proposal.at, row)
      group.add(row)
    }
  }

  show()
  const page = new Adw.PreferencesPage()
  page.add(group)
  const view = new Adw.ToolbarView({ content: page })
  view.add_top_bar(new Adw.HeaderBar())
  dialog.set_child(view)
  signalsOf(dialog).onEnd(host.follow(show))
  discardWhenClosed(dialog).present(parent)
  return dialog
}

function rowFor(
  proposal: WaitingProposal,
  { nameOf, below }: Pick<ProposalsDialogHost, 'nameOf' | 'below'>,
  onOpen: () => void,
): Adw.ActionRow {
  const row = new Adw.ActionRow({
    // Translators: a picture of the game that has no name.
    title: nameOf(proposal) ?? _('A picture'),
    subtitle: proposal.why,
    subtitleLines: 0,
    useMarkup: false,
    activatable: true,
  })
  const picture = new SmallPicture()
  picture.setSide(PICTURE_PX)
  picture.setLayers(proposal.picture, below(proposal), null)
  // All names begin at one line, however narrow the picture is.
  const place = { widthRequest: PICTURE_PX, heightRequest: PICTURE_PX, marginTop: 6, marginBottom: 6 }
  row.add_prefix(new Adw.Bin({ ...place, child: picture }))
  row.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic' }))
  signalsOf(row).connect(row, 'activated', onOpen)
  return row
}
