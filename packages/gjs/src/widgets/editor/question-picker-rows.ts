import type Gtk from '@girs/gtk-4.0'
import type { AnsweredCondition } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import { comboRow } from '../common/preference-rows.ts'
import { choicePickerRow } from './choice-picker-row.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import {
  aboutQuestion,
  answerChoices,
  answeredWords,
  findQuestion,
  NOT_ASKED,
  type QuestionWords,
  withAnswer,
} from './question-picker.model.ts'

function questionWords(): QuestionWords {
  return {
    open: _('Not chosen yet'),
    noWords: _('Without words'),
    goneQuestion: _('This question is gone'),
    goneAnswer: _('This answer is gone'),
  }
}

/** The question and the answer of a condition, for its sentence. */
export function answeredLabel({ questions = [] }: ComponentRefOptions, leaf: AnsweredCondition) {
  return answeredWords(questions, leaf, { ...questionWords(), open: _('…') })
}

/** Which question a condition is about, by its words, and what the answer was. */
export function questionRows(
  refOptions: ComponentRefOptions,
  leaf: AnsweredCondition,
  edit: (change: (held: AnsweredCondition) => AnsweredCondition, rebuild?: boolean) => void,
  place?: string,
): Gtk.Widget[] {
  const questions = () => refOptions.questions ?? []
  const words = questionWords()
  const asked = findQuestion(questions(), leaf)
  const which = choicePickerRow({
    title: _('Question'),
    current: asked?.value ?? '',
    describe: (value) => {
      const question = questions().find((known) => known.value === value)
      if (!question) return answeredWords([], leaf, words).question
      return [question.label || words.noWords, question.detail].filter(Boolean).join('\n')
    },
    choices: () => questions().map(({ value, label, detail }) => ({ value, label: label || words.noWords, detail })),
    emptyText: _('Nobody in this game asks anything yet. Let somebody ask a question first.'),
    clearable: false,
    place,
    onPick: (value) => {
      const question = questions().find((known) => known.value === value)
      if (question) edit((held) => aboutQuestion(held, question), true)
    },
  }).row
  if (!asked && !leaf.askId) return [which]
  const answer = comboRow(
    _('The answer was'),
    answerChoices(asked, leaf.optionId, _('Nobody has asked yet'), words),
    leaf.optionId ?? NOT_ASKED,
    (picked) => edit((held) => withAnswer(held, picked)),
  )
  return [which, answer]
}
