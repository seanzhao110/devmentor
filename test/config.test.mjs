import test from 'node:test'
import assert from 'node:assert/strict'

import { DEFAULT_CONFIG, normalizeConfig } from '../src/config.js'
import { createTeachingPolicy } from '../src/teaching.js'

test('an absent config yields the defaults', () => {
  const { config, warnings } = normalizeConfig(undefined)
  assert.deepEqual(warnings, [])
  assert.deepEqual(config, { ...DEFAULT_CONFIG, ticketLevels: [...DEFAULT_CONFIG.ticketLevels] })
})

test('bad input never throws', () => {
  for (const raw of [null, 42, 'text', [], true]) {
    assert.doesNotThrow(() => normalizeConfig(raw))
  }
})

test('an invalid enum falls back and records one warning', () => {
  const warnings = []
  const { config } = normalizeConfig({ teachingIntensity: 'maximum' }, (message) => warnings.push(message))
  assert.equal(config.teachingIntensity, 'standard')
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /teachingIntensity/u)
})

test('string booleans are accepted', () => {
  const { config, warnings } = normalizeConfig({ dualConfirm: 'true', cardsEnabled: 'false' })
  assert.equal(config.dualConfirm, true)
  assert.equal(config.cardsEnabled, false)
  assert.deepEqual(warnings, [])
})

test('a non-boolean is rejected', () => {
  const { config, warnings } = normalizeConfig({ recordsEnabled: 'yes' })
  assert.equal(config.recordsEnabled, false)
  assert.equal(warnings.length, 1)
})

test('a relative protocol path is rejected', () => {
  const { config, warnings } = normalizeConfig({ protocolPath: './protocol.md' })
  assert.equal(config.protocolPath, '')
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /absolute path/u)
})

test('an absolute protocol path is kept', () => {
  const { config, warnings } = normalizeConfig({ protocolPath: '  D:\\docs\\protocol.md  ' })
  assert.equal(config.protocolPath, 'D:\\docs\\protocol.md')
  assert.deepEqual(warnings, [])
})

test('levels are normalized, deduplicated and validated', () => {
  const accepted = normalizeConfig({ ticketLevels: ['l4', 'L5', 'l4'] })
  assert.deepEqual(accepted.config.ticketLevels, ['L4', 'L5'])

  const rejected = normalizeConfig({ ticketLevels: ['L9'] })
  assert.deepEqual(rejected.config.ticketLevels, ['L4', 'L5'])
  assert.equal(rejected.warnings.length, 1)

  const empty = normalizeConfig({ ticketLevels: [] })
  assert.deepEqual(empty.config.ticketLevels, ['L4', 'L5'])
})

test('the returned levels array is not the shared default', () => {
  const { config } = normalizeConfig({})
  config.ticketLevels.push('L5')
  assert.deepEqual(DEFAULT_CONFIG.ticketLevels, ['L4', 'L5'])
})

test('the output line cap is bounded', () => {
  assert.equal(normalizeConfig({ teachingMaxOutputLines: 0 }).config.teachingMaxOutputLines, 0)
  assert.equal(normalizeConfig({ teachingMaxOutputLines: 200 }).config.teachingMaxOutputLines, 200)
  assert.equal(normalizeConfig({ teachingMaxOutputLines: 201 }).config.teachingMaxOutputLines, 12)
  assert.equal(normalizeConfig({ teachingMaxOutputLines: '8' }).config.teachingMaxOutputLines, 8)
})

test('unknown keys are reported once and ignored', () => {
  const { config, warnings } = normalizeConfig({ unknownField: 1, teachIntensity: 'deep' })
  assert.equal(warnings.length, 2)
  assert.equal(config.teachingIntensity, 'standard')
})

test('an unwired field warns only when it is changed away from its default', () => {
  const quiet = normalizeConfig({ locale: 'auto', selfCheckInject: 'turn', teachingAutoRetro: true })
  assert.equal(quiet.warnings.filter((warning) => warning.includes('未接入实现')).length, 0)

  const changed = normalizeConfig({ locale: 'zh', selfCheckInject: 'step', teachingAutoRetro: false })
  const warnings = changed.warnings.filter((warning) => warning.includes('未接入实现'))
  assert.equal(warnings.length, 3)
})

test('teaching policy overrides one scope only', () => {
  const policy = createTeachingPolicy({ teachingIntensity: 'standard' })
  const alice = {}
  const bob = {}

  assert.equal(policy.intensityFor(alice), 'standard')
  assert.equal(policy.setIntensity(alice, 'deep'), true)
  assert.equal(policy.intensityFor(alice), 'deep')
  assert.equal(policy.intensityFor(bob), 'standard')
  assert.equal(policy.setIntensity(bob, 'maximum'), false)
  assert.equal(policy.setIntensity(undefined, 'deep'), false)

  policy.clear(alice)
  assert.equal(policy.intensityFor(alice), 'standard')
  assert.equal(policy.describe(alice).overridden, false)
})
