import { gettext as _, ngettext } from 'gettext'
import { type ActionData, isSlotId, type SlotId } from '@pixelrpg/engine'
import type { SummaryText } from './event-action-model.ts'

/** Fill `%1$s`, `%2$s`, … so a translation may reorder what it shows. */
function fill(template: string, ...args: Array<string | number>): string {
  return template.replace(/%(\d+)\$s/g, (_m, n: string) => String(args[Number(n) - 1] ?? ''))
}

/**
 * The sentences of an action's row title, translated. Each msgid is a
 * literal `_()` call so `xgettext` finds it; a placeholder is `%N$s`.
 */
export function summaryText(): SummaryText {
  return {
    showText: (text) => fill(_('Show text: %1$s'), text),
    teleport: (map, x, y) => fill(_('Teleport → %1$s (%2$s, %3$s)'), map, x, y),
    giveItem: (qty, item) => fill(_('Give %1$s× %2$s'), qty, item),
    takeItem: (qty, item) => fill(_('Take %1$s× %2$s'), qty, item),
    changeGold: (amount) => fill(amount < 0 ? _('Change gold by %1$s') : _('Change gold by +%1$s'), amount),
    setFlagYesNo: (flag, on) => fill(on ? _('Set “%1$s” to yes') : _('Set “%1$s” to no'), flag),
    setFlagValue: (flag, value) => fill(_('Set “%1$s” to %2$s'), flag, value),
    changeCounter: (flag, amount) =>
      fill(amount < 0 ? _('Change “%1$s” by %2$s') : _('Change “%1$s” by +%2$s'), flag, amount),
    playSound: (sound) => fill(_('Play sound: %1$s'), sound),
    wait: (ms) => fill(_('Wait %1$s ms'), ms),
    ask: (prompt, answers) => fill(_('Ask: %1$s (%2$s)'), prompt, answers),
    heal: (amount) =>
      amount === 'full'
        ? _('Heal fully')
        : ngettext('Heal %d heart', 'Heal %d hearts', amount).replace('%d', String(amount)),
    openBag: () => _('Open the bag'),
    equip: (item) => fill(_('Hold or wear %1$s'), item),
    unequip: (slot) => fill(_('Put away: %1$s'), isSlotId(slot) ? slotLabels()[slot] : slot),
  }
}

/** The three places gear goes, in words a child knows. */
export function slotLabels(): Record<SlotId, string> {
  return { hand: _('Hand'), body: _('Body'), charm: _('Charm') }
}

/** One line under each slot name saying what goes there. */
export function slotHints(): Record<SlotId, string> {
  return {
    hand: _('Swords and tools'),
    body: _('Clothes and armour'),
    charm: _('Something small that brings luck'),
  }
}

/** The "Add action" menu label of an action type. */
export function actionLabel(type: ActionData['type']): string {
  switch (type) {
    case 'show-text':
      return _('Show text')
    case 'teleport':
      return _('Teleport')
    case 'give-item':
      return _('Give item')
    case 'take-item':
      return _('Take item')
    case 'change-gold':
      return _('Change gold')
    case 'set-flag':
      return _('Set flag')
    case 'change-counter':
      return _('Change counter')
    case 'play-sfx':
      return _('Play sound')
    case 'wait':
      return _('Wait')
    case 'heal':
      return _('Heal')
    case 'open-bag':
      return _('Open the bag')
    case 'equip':
      return _('Hold or wear')
    case 'unequip':
      return _('Put away')
    case 'ask':
      return _('Ask a question')
  }
}
