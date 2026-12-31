import { gettext as _, ngettext } from 'gettext'
import { type ActionData, type HeadSign, isSlotId, type SlotId } from '@pixelrpg/engine'
import { secondsNumber } from '../common/seconds.ts'
import { conditionText } from './condition-summary.ts'
import { moodWord } from './mood-picker-row.ts'
import { ActionSection, type SummaryText, type WordsOf } from './event-action-model.ts'
import type { OutlineWords } from './question-outline.model.ts'
import type { MeantLine } from './whom-it-means.model.ts'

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
    // Translators: %1$s is the title of an action ("Your hero gets 1× Sword"), which happens once and never again.
    onlyOnce: (action) => fill(_('%1$s, only the first time'), action),
    showText: (text) => fill(_('Show text: %1$s'), text),
    teleport: (map) => fill(_('Go to %1$s'), map),
    teleportNowhere: () => _('Go to another place: nowhere yet'),
    giveItem: (qty, item) => fill(_('Your hero gets %1$s× %2$s'), qty, item),
    takeItem: (qty, item) => fill(_('Your hero gives away %1$s× %2$s'), qty, item),
    changeGold: (amount) => fill(amount < 0 ? _('Change coins by %1$s') : _('Change coins by +%1$s'), amount),
    setFlagYesNo: (flag, on) =>
      // Translators: %1$s is the name of something the game remembers, such as "Door is open".
      fill(on ? _('The game remembers: “%1$s”') : _('The game forgets: “%1$s”'), flag),
    setFlagValue: (flag, value) => fill(_('The game remembers: “%1$s” is %2$s'), flag, value),
    changeCounter: (flag, amount) =>
      fill(amount < 0 ? _('Change “%1$s” by %2$s') : _('Change “%1$s” by +%2$s'), flag, amount),
    playSound: (sound) => fill(_('Play sound: %1$s'), sound),
    // Translators: the title of an action; %1$s is the name of a piece of music.
    changeMusic: (sound) => fill(_('The music changes: %1$s'), sound),
    stopMusic: () => _('The music stops'),
    ownMusic: () => _('The music of the map plays again'),
    // Translators: the title of an action; %1$s is a mood, such as "Night" or "Full light".
    changeMood: (mood) => fill(_('The mood changes: %1$s'), moodWord(mood)),
    ownMood: () => _('The mood of the map comes back'),
    // Translators: the title of an action: the player leaves footprints or another picture on so many tiles.
    leaveTrace: (tiles) =>
      ngettext('Leave a trace for %d tile', 'Leave a trace for %d tiles', tiles).replace('%d', String(tiles)),
    // Translators: the title of an action: a small picture is over somebody's head for a moment; %1$s is that picture ("Heart") and %2$s a name.
    signOver: (sign, who) => fill(_('%1$s over %2$s'), signWords()[sign], who),
    signOverThis: (sign) => fill(_('%1$s over this thing'), signWords()[sign]),
    signOverPlayer: (sign) => fill(_('%1$s over the player'), signWords()[sign]),
    signOverMissing: (sign) => fill(_('%1$s over a thing that was removed'), signWords()[sign]),
    // Translators: %1$s is a number like 0.5.
    wait: (ms) => (ms === 1000 ? _('Wait 1 second') : fill(_('Wait %1$s seconds'), secondsNumber(ms))),
    ask: (prompt) => fill(_('Ask: %1$s'), prompt),
    heal: (amount) =>
      amount === 'full'
        ? _('Heal fully')
        : ngettext('Heal %d heart', 'Heal %d hearts', amount).replace('%d', String(amount)),
    openBag: () => _('Open the bag'),
    saveGame: () => _('Save the game'),
    equip: (item) => fill(_('Equip %1$s'), item),
    unequip: (slot) => fill(_('Unequip %1$s'), isSlotId(slot) ? slotLabels()[slot] : slot),
    // Translators: the title of a condition block; %1$s is a short condition ("“Gate” is true").
    ifBlock: (condition) => fill(_('If %1$s'), condition),
    conditionText: conditionText(),
    repeatBlock: (times) => ngettext('Repeat %d time', 'Repeat %d times', times).replace('%d', String(times)),
    stopHere: () => _('Stop here'),
    // Translators: the title of an action that plays a scene; %1$s is its name.
    callRoutine: (routine) => fill(_('Play the scene “%1$s”'), routine),
    // Translators: the title of an action that moves the camera; %1$s is the name of a thing on the map.
    lookAtThing: (thing) => fill(_('Look at %1$s'), thing),
    lookAtMissingThing: () => _('Look at a thing that was removed'),
    lookAtTile: () => _('Look at a place'),
    lookAtPlayer: () => _('Look at the player'),
    callNoRoutine: () => _('Play a scene: none chosen'),
    callMissingRoutine: () => _('Play a scene that was removed'),
    // Translators: the title of an action that makes somebody walk; %1$s is a name, "This thing" or "The player".
    walks: (who) => fill(_('%1$s walks'), who),
    thisThing: () => _('This thing'),
    thePlayer: () => _('The player'),
    walksMissingThing: () => _('A thing that was removed walks'),
    // Translators: the title of an action after which somebody or something is not on the map any more; %1$s is a name or "This thing".
    goesAway: (who) => fill(_('%1$s goes away'), who),
    missingGoesAway: () => _('A thing that was removed goes away'),
    // Translators: the title of an action after which somebody follows the hero; %1$s is a name or "This thing".
    comesAlong: (who) => fill(_('%1$s comes along'), who),
    missingComesAlong: () => _('A thing that was removed comes along'),
    // Translators: the title of a goodbye; %1$s is a name or "This thing".
    goesHome: (who) => fill(_('%1$s goes home'), who),
    friendsGoHome: () => _('All friends go home'),
    // Translators: the title of the action that ends the game; %1$s is the text the player reads then.
    endGame: (words) => (words ? fill(_('The game ends: %1$s'), words) : _('The game ends')),
    newerAction: () => _('From a newer version'),
  }
}

/** The words of {@link asksOn} and {@link answersOf}; `says` reads the language that is being written. */
export function outlineWords(says: WordsOf): OutlineWords {
  return {
    says,
    answer: (index) => _('Answer %d').replace('%d', String(index + 1)),
    noWords: _('…'),
    // Translators: below a question; %1$s is one of its answers and %2$s the question that is asked after it.
    asksOn: (answer, question) => fill(_('After “%1$s”: %2$s'), answer, question),
  }
}

/** How many actions a block body holds. */
export function actionCountLabel(count: number): string {
  if (count === 0) return _('No actions yet')
  return ngettext('%d action', '%d actions', count).replace('%d', String(count))
}

/** The places gear goes, in words a child knows. */
export function slotLabels(): Record<SlotId, string> {
  return { hand: _('Hand'), head: _('Head'), body: _('Body'), charm: _('Charm') }
}

/** What is over a head for a moment. */
export function signWords(): Record<HeadSign, string> {
  return {
    heart: _('Heart'),
    note: _('Musical note'),
    exclamation: _('Exclamation mark'),
    question: _('Question mark'),
    bubble: _('Soap bubbles'),
    own: _('Another picture'),
  }
}

/** The heading of an "Add action" chooser section. */
export function sectionLabel(section: ActionSection): string {
  switch (section) {
    case ActionSection.Usual:
      // Translators: the first heading of the "Add action" list, above what most people look for.
      return _('Often used')
    case ActionSection.Decide:
      return _('Decide')
    case ActionSection.MakeItHappen:
      return _('Make it happen')
    case ActionSection.ChangeTheGame:
      return _('Change the game')
  }
}

/**
 * What else somebody may type to find an action type; never shown. The
 * translations are the words of their own language, not one for one.
 */
export function actionSearchWords(type: ActionData['type']): string {
  switch (type) {
    // Translators: this and the next ones are never shown: words somebody may type to find an action, as many as you like, with spaces between them.
    case 'show-text':
      return _('say talk speak words tell sign')
    case 'ask':
      return _('choose answer yes no talk')
    case 'set-flag':
      return _('remember switch note')
    case 'give-item':
      return _('get present gift reward treasure chest loot drop leave behind enemy')
    case 'take-item':
      return _('lose pay away')
    case 'teleport':
      return _('door travel teleport map room house cave')
    case 'play-sfx':
      return _('noise tone bark meow sing')
    case 'leave-trace':
      return _('trace footprint footstep shoes mud flour wet snow floor')
    case 'show-sign':
      return _('sign feeling mood love heart note surprise think balloon bubble')
    case 'change-music':
      return _('song tune melody background quiet silence sad happy')
    case 'change-mood':
      return _('dark night light bright day fog cave evening weather')
    case 'change-counter':
      return _('number points count flag')
    case 'change-gold':
      return _('money gold pay')
    case 'heal':
      return _('hearts life health eat drink')
    case 'equip':
      return _('wear put on sword')
    case 'unequip':
      return _('take off')
    case 'open-bag':
      return _('inventory items')
    case 'wait':
      return _('pause time')
    case 'camera-look-at':
      return _('camera show')
    case 'move-route':
      return _('go run move step path')
    case 'go-away':
      return _('gone leave send away disappear vanish fly hide remove open')
    case 'friend-join':
      return _('friend follow come with take along dog')
    case 'friend-leave':
      return _('friend follow stay behind back')
    case 'end-game':
      return _('credits win over finish')
    case 'if':
      return _('when check flag condition')
    case 'repeat':
      return _('again times loop')
    case 'call-routine':
      return _('list again same')
    case 'stop':
    case 'save-game':
      return ''
  }
}

/** The "Add action" chooser label of an action type. */
export function actionLabel(type: ActionData['type']): string {
  switch (type) {
    case 'show-text':
      return _('Show text')
    case 'teleport':
      return _('Go to another place')
    case 'give-item':
      return _('Your hero gets an item')
    case 'take-item':
      return _('Your hero gives an item away')
    case 'change-gold':
      return _('Change coins')
    case 'set-flag':
      return _('Remember something')
    case 'change-counter':
      return _('Count something')
    case 'play-sfx':
      return _('Play sound')
    case 'leave-trace':
      // Translators: an action: whoever set it off leaves footprints, or another picture, where they walk.
      return _('Leave a trace')
    case 'show-sign':
      // Translators: an action: a heart, a question mark or another small picture is over somebody's head for a moment.
      return _('Show something over a head')
    case 'change-music':
      return _('Change the music')
    case 'change-mood':
      return _('Change the mood')
    case 'wait':
      return _('Wait')
    case 'heal':
      return _('Heal')
    case 'open-bag':
      return _('Open the bag')
    case 'save-game':
      return _('Save the game')
    case 'equip':
      return _('Equip')
    case 'unequip':
      return _('Unequip')
    case 'ask':
      return _('Ask a question')
    case 'if':
      return _('Only if …')
    case 'repeat':
      return _('Repeat')
    case 'stop':
      return _('Stop here')
    case 'call-routine':
      return _('Play a scene')
    case 'camera-look-at':
      return _('Look at something')
    case 'move-route':
      return _('Make someone walk')
    case 'go-away':
      // Translators: an action: a person or a thing is not on the map any more. Not the goodbye of a friend who came along.
      return _('Somebody goes away')
    case 'friend-join':
      return _('Comes along')
    case 'friend-leave':
      return _('A friend goes home')
    case 'end-game':
      return _('The game ends')
  }
}

/** In a game for several: whom a step or a question means, see `whom-it-means.model.ts`. */
export function meantWords(line: MeantLine): string {
  switch (line) {
    case 'starter':
      // Translators: below a step such as "Give an item": who of those who play gets it.
      return _('Only for whoever set this off.')
    case 'first':
      return _('Only for player 1.')
    case 'everybody':
      return _('For everybody who plays.')
    case 'starter-walks':
      return _('Whoever set this off walks, the others stand still.')
    case 'first-walks':
      return _('Player 1 walks, the others stand still.')
    case 'starter-head':
      // Translators: below the step "Show something over a head" when it is the player's: whose head that is.
      return _('Over whoever set this off.')
    case 'first-head':
      return _('Over player 1.')
    case 'bags':
      // Translators: a game asks whether somebody has an item, or takes it, and several play.
      return _('All bags count together.')
    case 'purse':
      // Translators: a game asks whether somebody has enough coins, and several play.
      return _('Whoever set this off needs them. For a task the fullest purse counts.')
  }
}
