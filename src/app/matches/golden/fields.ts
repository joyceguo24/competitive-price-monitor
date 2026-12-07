import { GOLDEN_ANSWERS, type GoldenAnswer } from '@/core/match/golden'

/** The labelling form's field names and wording, shared by the form and the action that reads it. */

export const CHOICE_FIELD_PREFIX = 'choice-'

export const CHOICE_LABELS: Readonly<Record<GoldenAnswer, string>> = {
  neither: 'Neither',
  exact: 'Same item',
  equivalent: 'Same product, another pack size',
  hard_negative: 'Neither, but a near miss',
}

/** The order the choices are shown in: "neither" first, as the one a candidate starts on. */
export const CHOICE_ORDER = GOLDEN_ANSWERS
