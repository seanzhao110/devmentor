import test from 'node:test'
import assert from 'node:assert/strict'

import { createAuthorizationHandler } from '../src/authorization.js'
import { createStateStore } from '../src/state.js'

const plan = {
  level: 'L3',
  summary: '改判断',
  files: ['src/a.js'],
  evidence: [],
  verification: [],
  risks: [],
  rollback: 'git checkout',
  questions: [],
}

function harness(overrides = {}) {
  const state = createStateStore()
  const logs = []
  const handler = createAuthorizationHandler({
    state,
    config: { dualConfirm: false, ...overrides },
    logger: { info: (m) => logs.push(m), warn: (m) => logs.push(m) },
  })
  return { state, handler, logs }
}

const message = (text) => ({ agent: { id: 'a' }, message: { role: 'user', content: [{ type: 'text', text }] } })

test('approval alone does not authorize', async () => {
  const { state, handler, logs } = harness()
  state.recordPlan('a', plan)
  await handler(message('批准'))
  assert.equal(state.get('a').phase, 'awaiting')
  assert.match(logs.join('\n'), /缺少「可以写代码/u)
})

test('both halves authorize', async () => {
  const { state, handler } = harness()
  state.recordPlan('a', plan)
  await handler(message('方案通过，可以写代码'))
  assert.equal(state.get('a').phase, 'authorized')
  assert.equal(state.get('a').authorization.text, '方案通过，可以写代码')
})

test('ambiguous replies stay unauthorized', async () => {
  const { state, handler } = harness()
  state.recordPlan('a', plan)
  for (const text of ['A', '可以', '行', '改吧']) {
    await handler(message(text))
    assert.equal(state.get('a').phase, 'awaiting', text)
  }
})

test('a message without state or text is ignored', async () => {
  const { state, handler } = harness()
  await handler({ agent: { id: 'a' }, message: { role: 'user', content: [] } })
  await handler({ message: { content: [{ type: 'text', text: '方案通过 可以写代码' }] } })
  assert.equal(state.get('a'), undefined)
})

test('an authorized session is not re-authorized or moved by later messages', async () => {
  const { state, handler } = harness()
  state.recordPlan('a', plan)
  await handler(message('方案通过，可以写代码'))
  await handler(message('再改个文件'))
  assert.equal(state.get('a').phase, 'authorized')
  assert.equal(state.get('a').authorization.planHash, state.get('a').plan.hash)
})

test('L5 second confirmation needs the ticket first', async () => {
  const { state, handler } = harness()
  state.recordPlan('a', { ...plan, level: 'L5' })
  await handler(message('方案通过，可以写代码'))
  await handler(message('确认执行'))
  assert.equal(state.activeTicket('a'), undefined)

  state.addTicket('a', { target: 'db', command: 'x', impact: 'y', rollback: 'z' })
  await handler(message('确认执行'))
  assert.notEqual(state.activeTicket('a').confirmedAt, null)
})

test('dualConfirm without a userQuestions service refuses authorization', async () => {
  const { state, handler } = harness({ dualConfirm: true })
  state.recordPlan('a', plan)
  await handler(message('方案通过，可以写代码'))
  assert.equal(state.get('a').phase, 'awaiting')
})

test('dualConfirm approves only on an explicit 批准 answer', async () => {
  const state = createStateStore()
  const logger = { info: () => {}, warn: () => {} }

  const approve = createAuthorizationHandler({
    state,
    config: { dualConfirm: true },
    logger,
    userQuestions: { ask: async () => ({ answers: [{ id: 'devmentor-dual-confirm', selected: ['批准'] }] }) },
  })
  state.recordPlan('a', plan)
  await approve(message('方案通过，可以写代码'))
  assert.equal(state.get('a').phase, 'authorized')

  const rejectState = createStateStore()
  const reject = createAuthorizationHandler({
    state: rejectState,
    config: { dualConfirm: true },
    logger,
    userQuestions: { ask: async () => ({ answers: [{ id: 'devmentor-dual-confirm', selected: ['拒绝'] }] }) },
  })
  rejectState.recordPlan('a', plan)
  await reject(message('方案通过，可以写代码'))
  assert.equal(rejectState.get('a').phase, 'awaiting')
})

test('a throwing confirmation keeps the session unauthorized', async () => {
  const state = createStateStore()
  const handler = createAuthorizationHandler({
    state,
    config: { dualConfirm: true },
    logger: { info: () => {}, warn: () => {} },
    userQuestions: { ask: async () => { throw new Error('no client') } },
  })
  state.recordPlan('a', plan)
  await handler(message('方案通过，可以写代码'))
  assert.equal(state.get('a').phase, 'awaiting')
})
