import { findAmpHours } from './capacity'
import type { ChargerPorts, KitContent } from './vocabulary'

/**
 * What comes in the box, as a title says it: a tool alone ("Tool-Only",
 * "Bare Tool"), or a kit with a battery or charger. A tool that takes two
 * packs ("Dual Battery") says nothing about the box. When a title says both,
 * "Tool Only" is the plainer statement and wins.
 */

const TOOL_ONLY =
  /\btool only\b|\bbare(?: tool)?\b|\b(?:light|fan|unit|vac|vacuum) only\b|\bbatter(?:y|ies)(?: and charger)? (?:not included|sold separately)\b|\b(?:no|without) batter(?:y|ies)\b/
/** Up to four words between "with" and the battery ("w/ (2) 5.0Ah", "with One 3.0 Ah"), none of them "dual". */
const WITH_BATTERY = /\b(?:w|with|includes?|including|plus)(?: (?!dual\b)[a-z0-9.]+){0,4} batter(?:y|ies)\b/
const KIT = /\bkit\b|\bbatter(?:y|ies) included\b/

export function kitFromWords(words: string): KitContent | null {
  if (TOOL_ONLY.test(words)) return 'tool_only'
  // A tool has no capacity of its own: "20V MAX 5 Ah ATOMIC Impact Driver" names the pack in the box.
  return KIT.test(words) || WITH_BATTERY.test(words) || findAmpHours(words).length > 0 ? 'kit' : null
}

const NUMBER_WORDS: Readonly<Record<string, number>> = { one: 1, two: 2, three: 3, four: 4 }
const BATTERY_COUNT = /\b(\d{1,2}|one|two|three|four) (?:(?!dual\b)[a-z0-9.]+ ){0,2}?batter(?:y|ies)\b/
const WITH_ONE_BATTERY = /\b(?:w|with) (?:(?!dual\b)[a-z0-9.]+ ){0,2}?battery\b/

/** The batteries a kit holds, as its title counts them; 0 for a bare tool. Null when the title does not count them. */
export function batteriesFromWords(words: string): number | null {
  if (TOOL_ONLY.test(words)) return 0
  const counted = BATTERY_COUNT.exec(words)?.[1]
  if (counted !== undefined) return NUMBER_WORDS[counted] ?? Number(counted)
  return WITH_ONE_BATTERY.test(words) ? 1 : null
}

const SEVERAL_PORTS = /\b(?:dual|twin|multi|two|four|six|[2-9]|1[0-2]) ?(?:port|bay)s?\b|\bsix pack\b|\bcharging station\b|\bsimultaneous\b|\bsequential\b/

/**
 * A charger that charges several packs says so: it is what it is sold on
 * ("6-Bay", "Dual Port", "Six Pack Sequential"). A charger whose title names
 * no ports charges one pack at a time.
 */
export const portsFromWords = (words: string): ChargerPorts => (SEVERAL_PORTS.test(words) ? 'multi_port' : 'single_port')
