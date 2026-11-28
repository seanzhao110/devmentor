import test from 'node:test'
import assert from 'node:assert/strict'

import { summarizeVerifications, validateVerificationItems, VERIFY_STATES } from '../src/tools/verify.js'

test('a complete criterion is accepted', () => {
  const { accepted, errors } = validateVerificationItems([
    { criterion: '看到 401 ⇒ 结论 未授权', previous: '看到 200 ⇒ 结论 授权', state: '成立', evidence: 'curl → 401' },
  ], { level: 'L3' })
  assert.deepEqual(errors, [])
  assert.equal(accepted.length, 1)
  assert.equal(accepted[0].state, '成立')
})

test('a passing state without evidence is rejected', () => {
  const { errors } = validateVerificationItems([{ criterion: 'x ⇒ y', previous: 'p', state: '成立' }], { level: 'L3' })
  assert.equal(errors.length, 1)
  assert.match(errors[0], /必须给出证据/u)
})

test('skipped and doubtful states may omit evidence', () => {
  for (const state of ['跳过', '存疑']) {
    const { errors } = validateVerificationItems([{ criterion: 'x ⇒ y', previous: 'p', state }], { level: 'L3' })
    assert.deepEqual(errors, [], state)
  }
})

test('an unknown state is rejected', () => {
  const { errors } = validateVerificationItems([{ criterion: 'x', previous: 'p', state: '通过', evidence: 'e' }], { level: 'L3' })
  assert.equal(errors.length, 1)
  assert.match(errors[0], /状态必须是/u)
})

test('L3 requires the old criterion', () => {
  const missing = validateVerificationItems([{ criterion: 'x ⇒ y', state: '成立', evidence: 'e' }], { level: 'L3' })
  assert.equal(missing.errors.length, 1)
  assert.match(missing.errors[0], /旧判据/u)

  const l2 = validateVerificationItems([{ criterion: 'x ⇒ y', state: '成立', evidence: 'e' }], { level: 'L2' })
  assert.deepEqual(l2.errors, [])
})

test('an empty list is rejected', () => {
  assert.equal(validateVerificationItems([]).errors.length, 1)
  assert.equal(validateVerificationItems(undefined).errors.length, 1)
})

test('every state is available', () => {
  assert.deepEqual(VERIFY_STATES, ['成立', '不成立', '存疑', '跳过'])
})

test('summaries count each state', () => {
  const counts = summarizeVerifications([
    { state: '成立' }, { state: '成立' }, { state: '不成立' }, { state: '存疑' }, { state: '跳过' }, { state: 'legacy' },
  ])
  assert.deepEqual(counts, { 成立: 2, 不成立: 1, 存疑: 1, 跳过: 1 })
})
