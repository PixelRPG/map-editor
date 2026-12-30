import { gettext as _, ngettext } from 'gettext'
import type { CounterOperator } from '@pixelrpg/engine'
import type { ConditionKind, ConditionText } from './condition-model.ts'

/** Fill `%1$s`, `%2$s`, … so a translation may reorder what it shows. */
function fill(template: string, ...args: Array<string | number>): string {
  return template.replace(/%(\d+)\$s/g, (_m, n: string) => String(args[Number(n) - 1] ?? ''))
}

/**
 * The sentences of a condition summary, translated. Each msgid is a
 * literal `_()` call so `xgettext` finds it; a placeholder is `%N$s`.
 */
export function conditionText(): ConditionText {
  return {
    flagIsYesNo: (flag, on) => fill(on ? _('“%1$s” is true') : _('“%1$s” is not true'), flag),
    flagIsText: (flag, value) => fill(_('“%1$s” is “%2$s”'), flag, value),
    counter: (flag, op, value) => fill(_('“%1$s” is %2$s %3$s'), flag, counterWord(op as CounterOperator), value),
    hasItem: (item) => fill(_('“%1$s” is in the bag'), item),
    // Translators: %1$s is the name of an item, %2$s how many are needed ("3 × “Coin” in the bag").
    hasItems: (item, qty) => fill(_('%2$s × “%1$s” in the bag'), item, qty),
    hasGold: (amount, yes) =>
      yes
        ? // Translators: a short condition; %1$s is a number of coins.
          fill(ngettext('at least %1$s coin in the purse', 'at least %1$s coins in the purse', amount), amount)
        : // Translators: a short condition; %1$s is a number of coins.
          fill(ngettext('fewer than %1$s coin in the purse', 'fewer than %1$s coins in the purse', amount), amount),
    // Translators: a short condition; %1$s is the name of a person.
    comesAlong: (who, yes) => fill(yes ? _('%1$s comes along') : _('%1$s does not come along'), who),
    // Translators: a short condition, for example when a task is done; %1$s is the name of a person.
    talkedTo: (who, yes) => fill(yes ? _('Talked to %1$s') : _('Not talked to %1$s yet'), who),
    // Translators: a short condition; %1$s is what a task says, like “Bring the fish”.
    taskDone: (task, yes) => fill(yes ? _('“%1$s” is done') : _('“%1$s” is not done yet'), task),
    answered: (question, answer) =>
      answer === null
        ? // Translators: a short condition; %1$s is a question somebody in the game asks the player.
          fill(_('nobody has asked “%1$s” yet'), question)
        : // Translators: a short condition; %1$s is a question somebody in the game asks the player, %2$s an answer to it.
          fill(_('the answer to “%1$s” was “%2$s”'), question, answer),
    players: (count, yes) => playersWords(count, yes),
    all: (parts) => parts.join(_(' and ')),
    any: (parts) => parts.join(_(' or ')),
    not: (part) => fill(_('Not true: %1$s'), part),
    noFlag: _('…'),
    when: {
      // Translators: a state card's condition. %1$s is a flag name; true when the game remembers it.
      flagIsYesNo: (flag, on) => fill(on ? _('When “%1$s” is true') : _('When “%1$s” is not true'), flag),
      // Translators: a state card's condition. %1$s is a flag name, %2$s the word it must hold.
      flagIsText: (flag, value) => fill(_('When “%1$s” is “%2$s”'), flag, value),
      // Translators: a state card's condition. %1$s is a number flag, %2$s how it is compared (“at least”), %3$s a number.
      counter: (flag, op, value) =>
        fill(_('When “%1$s” is %2$s %3$s'), flag, counterWord(op as CounterOperator), value),
      // Translators: a state card's condition. %1$s is the name of an item.
      hasItem: (item) => fill(_('When “%1$s” is in the bag'), item),
      // Translators: a state card's condition. %1$s is the name of an item, %2$s how many are needed.
      hasItems: (item, qty) => fill(_('When %2$s × “%1$s” are in the bag'), item, qty),
      hasGold: (amount, yes) =>
        yes
          ? // Translators: a state card's condition. %1$s is a number of coins.
            fill(
              ngettext('When at least %1$s coin is in the purse', 'When at least %1$s coins are in the purse', amount),
              amount,
            )
          : // Translators: a state card's condition. %1$s is a number of coins.
            fill(
              ngettext(
                'When fewer than %1$s coin is in the purse',
                'When fewer than %1$s coins are in the purse',
                amount,
              ),
              amount,
            ),
      // Translators: a state card's condition. %1$s is the name of a person.
      comesAlong: (who, yes) => fill(yes ? _('When %1$s comes along') : _('When %1$s does not come along'), who),
      // Translators: a state card's condition. %1$s is the name of a person.
      talkedTo: (who, yes) =>
        fill(yes ? _('When the player has talked to %1$s') : _('When the player has not talked to %1$s yet'), who),
      // Translators: a state card's condition. %1$s is what a task says, like “Bring the fish”.
      taskDone: (task, yes) => fill(yes ? _('When “%1$s” is done') : _('When “%1$s” is not done yet'), task),
      answered: (question, answer) =>
        answer === null
          ? // Translators: a state card's condition. %1$s is a question somebody in the game asks the player.
            fill(_('When nobody has asked “%1$s” yet'), question)
          : // Translators: a state card's condition. %1$s is a question somebody in the game asks the player, %2$s an answer to it.
            fill(_('When the answer to “%1$s” was “%2$s”'), question, answer),
      players: (count, yes) => {
        // Translators: a state card's condition. %1$s is how many people play the game together, 2 or more.
        if (yes) return fill(_('When at least %1$s play'), count)
        // Translators: a state card's condition: nobody plays along.
        if (count === 2) return _('When only one plays')
        // Translators: a state card's condition. %1$s is how many people play the game together, 3 or more.
        return fill(_('When fewer than %1$s play'), count)
      },
      // Translators: a state card's condition. %1$s is a list of short conditions separated by semicolons; all must hold.
      all: (parts) => fill(_('When all of this is true: %1$s'), parts),
      // Translators: a state card's condition. %1$s is a list of short conditions separated by semicolons; one must hold.
      any: (parts) => fill(_('When one of these is true: %1$s'), parts),
      // Translators: a state card's condition. %1$s is a short condition that must NOT hold.
      not: (part) => fill(_('When this is not true: %1$s'), part),
      manual: _('Only when switched on by an action'),
    },
  }
}

/** Whether at least so many play, or fewer, as a short condition. */
export function playersWords(count: number, yes: boolean): string {
  // Translators: a short condition; %1$s is how many people play the game together, 2 or more.
  if (yes) return fill(_('at least %1$s play'), count)
  // Translators: a short condition: nobody plays along.
  if (count === 2) return _('only one plays')
  // Translators: a short condition; %1$s is how many people play the game together, 3 or more.
  return fill(_('fewer than %1$s play'), count)
}

/** How a number is compared, as it stands between "is" and the number: "is at least 3". */
export function counterWord(op: CounterOperator): string {
  switch (op) {
    case '=':
      return _('exactly')
    case '≠':
      return _('not')
    case '<':
      return _('less than')
    case '≤':
      return _('at most')
    case '>':
      return _('more than')
    case '≥':
      return _('at least')
  }
}

/** The label of a condition shape in the first choice of a condition. */
export function conditionKindLabel(kind: ConditionKind): string {
  switch (kind) {
    case 'flag-is':
      return _('The game remembers')
    case 'counter':
      return _('The game has counted')
    case 'has-item':
      return _('Has an item')
    case 'has-gold':
      return _('Has coins')
    case 'task-done':
      return _('A task is done')
    case 'answered':
      return _('What the player answered')
    case 'comes-along':
      return _('Somebody comes along')
    case 'talked-to':
      return _('Talked to somebody')
    case 'players':
      // Translators: what a condition is about: how many people play the game together.
      return _('How many play')
    case 'all':
      return _('All of this is true')
    case 'any':
      return _('One of these is true')
    case 'not':
      return _('This is not true')
  }
}
