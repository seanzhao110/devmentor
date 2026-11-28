import test from 'node:test'
import assert from 'node:assert/strict'

import { createStateStore, planHash } from '../src/state.js'

const basePlan = { level: 'L3', summary: '改一个判断', files: ['src/a.js'], evidence: [], verification: ['看到 X ⇒ A'], risks: [], rollback: 'git checkout', questions: [] }

test('an unknown session has no state', () => {
  const store = createStateStore()
  assert.equal(store.get('missing'), undefined)
})

test('L3 enters awaiting and requires files', () => {
  const store = createStateStore()
  const { state } = store.recordPlan('a', basePlan)
  assert.equal(state.phase, 'awaiting')
  assert.equal(state.level, 'L3')
  assert.throws(() => store.recordPlan('b', { ...basePlan, files: [] }), /必须列出/u)
})

test('L0 registers nothing that allows writes', () => {
  const store = createStateStore()
  const { state } = store.recordPlan('a', { ...basePlan, level: 'L0', files: [] })
  assert.equal(state.phase, 'idle')
})

test('L1 and L2 report and notify without authorization', () => {
  const store = createStateStore()
  for (const level of ['L1', 'L2']) {
    const { state } = store.recordPlan(level, { ...basePlan, level })
    assert.equal(state.phase, 'notified')
    assert.equal(state.authorization, null)
  }
})

test('authorization only works while awaiting', () => {
  const store = createStateStore()
  store.recordPlan('a', basePlan)
  assert.equal(store.authorize('a', { text: 'ok' }), true)
  assert.equal(store.get('a').phase, 'authorized')
  assert.equal(store.get('a').authorization.planHash, store.get('a').plan.hash)
  assert.equal(store.authorize('a', { text: 'again' }), false)
  assert.equal(store.authorize('nobody', { text: 'ok' }), false)
})

test('a new plan version revokes the previous authorization', () => {
  const store = createStateStore()
  store.recordPlan('a', basePlan)
  store.authorize('a', { text: 'ok' })
  assert.equal(store.get('a').phase, 'authorized')

  const changed = { ...basePlan, files: ['src/a.js', 'src/b.js'] }
  store.recordPlan('a', changed)
  assert.equal(store.get('a').phase, 'awaiting')
  assert.equal(store.get('a').authorization, null)
})

test('plan hashes bind the version to level, summary and files', () => {
  const one = planHash({ level: 'L3', summary: 's', files: ['a.js'] })
  const same = planHash({ level: 'L3', summary: 's', files: ['./a.js'] })
  const other = planHash({ level: 'L3', summary: 's', files: ['b.js'] })
  assert.equal(one, same)
  assert.notEqual(one, other)
})

test('more than three questions is rejected', () => {
  const store = createStateStore()
  assert.throws(
    () => store.recordPlan('a', { ...basePlan, questions: ['1', '2', '3', '4'] }),
    /3 个/u,
  )
})

test('tickets are limited to the configured levels and require fields', () => {
  const store = createStateStore({ ticketLevels: ['L4', 'L5'] })
  store.recordPlan('a', { ...basePlan, level: 'L3' })
  assert.throws(() => store.addTicket('a', { target: 'x', command: 'y', impact: 'z', rollback: 'r' }), /不需要/u)

  store.recordPlan('b', { ...basePlan, level: 'L4' })
  assert.throws(() => store.addTicket('b', { target: '', command: 'y', impact: 'z', rollback: 'r' }), /target/u)
  const ticket = store.addTicket('b', { target: 'svc', command: 'restart', impact: '30s', rollback: 'start' })
  assert.equal(ticket.level, 'L4')
  assert.equal(store.activeTicket('b').id, ticket.id)
})

test('L5 second confirmation needs an authorized L5 with a ticket', () => {
  const store = createStateStore()
  store.recordPlan('a', { ...basePlan, level: 'L5' })
  store.authorize('a', { text: 'ok' })
  assert.equal(store.confirmSecond('a', '确认'), false)
  store.addTicket('a', { target: 'db', command: 'drop', impact: 'all', rollback: 'restore' })
  assert.equal(store.confirmSecond('a', '确认'), true)
  assert.equal(store.confirmSecond('a', '确认'), false)
  assert.notEqual(store.activeTicket('a').confirmedAt, null)
})

test('stop blocks and reset clears', () => {
  const store = createStateStore()
  store.recordPlan('a', basePlan)
  store.authorize('a', { text: 'ok' })
  store.stop('a', '假设被推翻')
  assert.equal(store.get('a').phase, 'stop')
  assert.equal(store.get('a').stopReason, '假设被推翻')

  store.reset('a')
  assert.equal(store.get('a').phase, 'idle')
  assert.equal(store.get('a').plan, null)
  assert.equal(store.get('a').authorization, null)
})

test('violations accumulate and disabling is per session', () => {
  const store = createStateStore()
  store.recordViolation('a', 'first')
  store.recordViolation('a', 'second')
  assert.equal(store.get('a').violations, 2)
  assert.equal(store.get('b'), undefined)

  store.setDisabled('a', true)
  assert.equal(store.get('a').disabled, true)
  store.setDisabled('a', false)
  assert.equal(store.get('a').disabled, false)
})
