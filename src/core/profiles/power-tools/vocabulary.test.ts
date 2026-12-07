import { describe, expect, it } from 'vitest'
import {
  AMP_HOUR_CLASSES,
  BOX_CONTENTS,
  CHARGER_PORTS,
  DETAIL_KEYS,
  isBatteryKind,
  isToolKind,
  KIT_CONTENTS,
  SCOPE_REASONS,
  TOOL_KINDS,
  VOLTAGE_CLASSES,
} from './vocabulary'

const SNAKE_CASE = /^[a-z0-9]+(?:_[a-z0-9]+)*$/

describe('the vocabularies', () => {
  it.each([
    ['tool kinds', TOOL_KINDS],
    ['voltage classes', VOLTAGE_CLASSES],
    ['box contents', BOX_CONTENTS],
    ['scope reasons', SCOPE_REASONS],
    ['detail keys', DETAIL_KEYS],
  ] as const)('has distinct snake_case %s, without "other" or "unknown"', (_name, values) => {
    expect(new Set(values).size).toBe(values.length)
    expect(values.every((value) => SNAKE_CASE.test(value))).toBe(true)
    expect(values).not.toContain('other')
    expect(values).not.toContain('unknown')
  })

  it('puts kit contents, capacities and charger ports in the third key', () => {
    expect(BOX_CONTENTS).toEqual([...KIT_CONTENTS, ...AMP_HOUR_CLASSES, ...CHARGER_PORTS])
  })

  it('knows a tool kind and a battery kind', () => {
    expect(isToolKind('drill_driver')).toBe(true)
    expect(isToolKind('other')).toBe(false)
    expect(isToolKind('unknown')).toBe(false)
    expect(isBatteryKind('battery')).toBe(true)
    expect(isBatteryKind('battery_starter_kit')).toBe(true)
    expect(isBatteryKind('charger')).toBe(false)
    expect(isBatteryKind('drill_driver')).toBe(false)
  })
})
