import {
  isLocaleCode,
  listedLocales,
  localesOfText,
  type LocalizedText,
  ownText,
  resolveText,
  type TextLanguages,
  withLocaleText,
} from './LocalizedText.ts'
import type { Properties } from './Properties.ts'
import { sameJsonValue } from '../../utils/json-edit.ts'

/**
 * The name of a game, a map or a figure as the file keeps it. `name` stays a
 * plain string: an older app opens nothing else, and shows it. What the name
 * is in other languages stands beside it, where such an app leaves it alone.
 *
 * `name` is in the language of plain strings. A game whose first language is
 * another one by now has its words for both in `names`, and `name` is what the
 * editor calls it. Read and write the two together, with the functions here.
 */
export interface Named {
  name?: string
  names?: Readonly<Record<string, string>>
}

/** The words of a name in every language it has. A plain string while nobody wrote a second language. */
export function nameText({ name = '', names }: Named, languages: TextLanguages): LocalizedText {
  const others = Object.fromEntries(
    Object.entries(names ?? {}).filter(([code, words]) => isLocaleCode(code) && typeof words === 'string'),
  )
  if (Object.keys(others).length === 0) return name
  const { plain, default: first } = languages
  if (Object.hasOwn(others, plain)) {
    // Words that `names` does not know: an older app gave another name.
    return Object.values(others).includes(name) ? others : { ...others, [first]: name }
  }
  return first !== plain && others[first] === name ? others : { [plain]: name, ...others }
}

/** `named` with the words of `text`. */
export function withNameText<T extends Named>(named: T, text: LocalizedText, languages: TextLanguages): T {
  const { names: _old, ...rest } = named
  if (typeof text === 'string') return { ...rest, name: text } as T
  const { plain, default: first } = languages
  const name =
    ownText(text, first, languages) || ownText(text, plain, languages) || named.name || resolveText(text, first, first)
  const names = Object.fromEntries(Object.entries(text).filter(([code]) => code !== plain || plain !== first))
  return { ...rest, name, ...(Object.keys(names).length > 0 ? { names } : {}) } as T
}

/** `named` as somebody typed `name` for it: that is its name in the first language, the others stay. */
export function withTypedName<T extends Named>(
  named: T,
  before: Named | null,
  name: string,
  languages: TextLanguages,
): T {
  const old = before ? nameText(before, languages) : undefined
  return withNameText(named, withLocaleText(old, languages.default, name, languages), languages)
}

/** Whether `words` are the name in any of its languages. */
export function isCalled({ name, names }: Named, words: string): boolean {
  return name === words || Object.values(names ?? {}).includes(words)
}

const GAME_TITLE = 'gameTitle.'

/**
 * The name of a game. The other languages are properties, `gameTitle.de`, as
 * those of its description are: a property travels to a friend one by one, an
 * older app included.
 */
export function gameNamed({ name, properties = {} }: { name: string; properties?: Properties }): Named {
  const names = Object.entries(properties).flatMap(([key, words]) =>
    key.startsWith(GAME_TITLE) && typeof words === 'string' ? [[key.slice(GAME_TITLE.length), words]] : [],
  )
  return { name, names: Object.fromEntries(names) }
}

/** `properties` with the other languages of a game's name. */
export function withGameNames(properties: Properties, { names = {} }: Named): Properties {
  const kept = Object.entries(properties).filter(([key]) => !key.startsWith(GAME_TITLE))
  return Object.fromEntries([...kept, ...Object.entries(names).map(([code, words]) => [GAME_TITLE + code, words])])
}

/** `speaker` where it is the name `before`, in the languages in which that name is now `after`. */
export function speakerCalled(
  speaker: LocalizedText,
  before: LocalizedText,
  after: LocalizedText,
  languages: TextLanguages,
): LocalizedText {
  const say = (text: LocalizedText, code: string) => ownText(text, code, languages) || undefined
  if (!localesOfText(speaker, languages).some((code) => say(speaker, code) && say(speaker, code) === say(before, code)))
    return speaker
  let now = speaker
  for (const code of localesOfText(after, languages)) {
    const words = say(after, code)
    if (words && words !== say(before, code) && say(now, code) === say(before, code))
      now = withLocaleText(now, code, words, languages)
  }
  return now
}

/**
 * `next` where somebody just wrote the name of one of `people` in one language:
 * it is that person in the others too, unless other words were written there.
 * Two people of the same name leave it open who is meant.
 */
export function speakerChosen(
  before: LocalizedText | undefined,
  next: LocalizedText,
  people: readonly LocalizedText[],
  languages: TextLanguages,
): LocalizedText {
  const say = (text: LocalizedText | undefined, code: string) => ownText(text, code, languages) || undefined
  const written = localesOfText(next, languages).find(
    (code) => say(next, code) && say(next, code) !== say(before, code),
  )
  if (!written) return next
  const called = (words: string | undefined) => people.filter((name) => words && say(name, written) === words)
  const [who, ...others] = called(say(next, written))
  if (!who || others.some((other) => !sameJsonValue(other, who))) return next
  const old = called(say(before, written))
  return listedLocales(languages).reduce<LocalizedText>((now, code) => {
    const [held, name] = [say(now, code), say(who, code)]
    const isFree = held === undefined || old.some((one) => say(one, code) === held)
    if (code === written || !isFree || name === held) return now
    // The other language of whoever spoke before says nothing about this one.
    if (name === undefined) return typeof now === 'string' ? now : without(now, code)
    return withLocaleText(now, code, name, languages)
  }, next)
}

function without(text: Readonly<Record<string, string>>, code: string): LocalizedText {
  return Object.fromEntries(Object.entries(text).filter(([key]) => key !== code))
}
