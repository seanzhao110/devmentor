import test from 'node:test'
import assert from 'node:assert/strict'

import { decide } from '../src/guard.js'
import { createStateStore } from '../src/state.js'

const exec = (name, args, agentId = 'a') => ({ name, arguments: args, agent: { id: agentId } })
const policy = (state, mode = 'plan') => ({ modeFor: () => mode, state })

const plan = {
  level: 'L3',
  summary: '修改判断',
  files: ['src/a.js'],
  evidence: [],
  verification: ['看到 X ⇒ A'],
  risks: [],
  rollback: 'git checkout',
  questions: [],
}

test('non-mutation tools always pass', () => {
  const store = createStateStore()
  for (const name of ['read', 'glob', 'grep', 'present', 'skill']) {
    assert.equal(decide(exec(name, {}), policy(store)).kind, 'allow', name)
  }
})

test('a shell call without a command is denied fail-closed', () => {
  const store = createStateStore()
  const decision = decide(exec('pwsh', {}), policy(store))
  assert.equal(decision.kind, 'deny')
  assert.equal(decision.code, 'DEVMENTOR_BAD_TARGET')
})

test('a call without an agent passes', () => {
  const store = createStateStore()
  assert.equal(decide({ name: 'write', arguments: { file_path: 'a.js' } }, policy(store)).kind, 'allow')
})

test('mode off passes even without a plan', () => {
  const store = createStateStore()
  assert.equal(decide(exec('write', { file_path: 'a.js' }), policy(store, 'off')).kind, 'allow')
})

test('an unplanned write is denied with NO_PLAN', () => {
  const store = createStateStore()
  const decision = decide(exec('write', { file_path: 'a.js' }), policy(store))
  assert.equal(decision.kind, 'deny')
  assert.equal(decision.code, 'DEVMENTOR_NO_PLAN')
})

test('a registered but unauthorized plan is denied with NOT_AUTHORIZED', () => {
  const store = createStateStore()
  store.recordPlan('a', plan)
  const decision = decide(exec('write', { file_path: 'src/a.js' }), policy(store))
  assert.equal(decision.code, 'DEVMENTOR_NOT_AUTHORIZED')
})

test('an authorized write inside the plan passes', () => {
  const store = createStateStore()
  store.recordPlan('a', plan)
  store.authorize('a', { text: 'ok' })
  assert.equal(decide(exec('write', { file_path: 'src/a.js' }), policy(store)).kind, 'allow')
  assert.equal(decide(exec('edit', { file_path: './src/a.js' }), policy(store)).kind, 'allow')
})

test('a write outside the plan is denied with OUT_OF_SCOPE', () => {
  const store = createStateStore()
  store.recordPlan('a', plan)
  store.authorize('a', { text: 'ok' })
  const decision = decide(exec('write', { file_path: 'src/b.js' }), policy(store))
  assert.equal(decision.code, 'DEVMENTOR_OUT_OF_SCOPE')
  assert.match(decision.reason, /src\/b\.js/u)
})

test('a directory grant covers children but not siblings', () => {
  const store = createStateStore()
  store.recordPlan('a', { ...plan, files: ['src/'] })
  store.authorize('a', { text: 'ok' })
  assert.equal(decide(exec('write', { file_path: 'src/x/y.js' }), policy(store)).kind, 'allow')
  assert.equal(decide(exec('write', { file_path: 'srcx/y.js' }), policy(store)).kind, 'deny')
})

test('a missing target path is denied fail-closed', () => {
  const store = createStateStore()
  store.recordPlan('a', plan)
  store.authorize('a', { text: 'ok' })
  const decision = decide(exec('write', {}), policy(store))
  assert.equal(decision.code, 'DEVMENTOR_BAD_TARGET')
})

test('L1 notification allows only the reported files', () => {
  const store = createStateStore()
  store.recordPlan('a', { ...plan, level: 'L1' })
  assert.equal(decide(exec('write', { file_path: 'src/a.js' }), policy(store)).kind, 'allow')
  assert.equal(decide(exec('write', { file_path: 'src/b.js' }), policy(store)).kind, 'deny')
})

test('L4 requires a ticket even after authorization', () => {
  const store = createStateStore()
  store.recordPlan('a', { ...plan, level: 'L4' })
  store.authorize('a', { text: 'ok' })
  const blocked = decide(exec('write', { file_path: 'src/a.js' }), policy(store))
  assert.equal(blocked.code, 'DEVMENTOR_TICKET_REQUIRED')

  store.addTicket('a', { target: 'svc', command: 'restart', impact: '30s', rollback: 'start' })
  assert.equal(decide(exec('write', { file_path: 'src/a.js' }), policy(store)).kind, 'allow')
})

test('L5 requires a second confirmation after the ticket', () => {
  const store = createStateStore()
  store.recordPlan('a', { ...plan, level: 'L5' })
  store.authorize('a', { text: 'ok' })
  store.addTicket('a', { target: 'db', command: 'drop', impact: 'all', rollback: 'restore' })

  const blocked = decide(exec('write', { file_path: 'src/a.js' }), policy(store))
  assert.equal(blocked.code, 'DEVMENTOR_SECOND_CONFIRM_REQUIRED')

  store.confirmSecond('a', '确认')
  assert.equal(decide(exec('write', { file_path: 'src/a.js' }), policy(store)).kind, 'allow')
})

test('a stopped session denies every mutation', () => {
  const store = createStateStore()
  store.recordPlan('a', plan)
  store.authorize('a', { text: 'ok' })
  store.stop('a', '假设被推翻')
  const decision = decide(exec('edit', { file_path: 'src/a.js' }), policy(store))
  assert.equal(decision.code, 'DEVMENTOR_STOPPED')
})

test('a disabled session passes', () => {
  const store = createStateStore()
  store.recordPlan('a', plan)
  store.setDisabled('a', true)
  assert.equal(decide(exec('write', { file_path: 'other.js' }), policy(store)).kind, 'allow')
})

test('report mode never denies and explains the would-be block', () => {
  const store = createStateStore()
  store.recordPlan('a', plan)
  const decision = decide(exec('write', { file_path: 'src/a.js' }), policy(store, 'report'))
  assert.equal(decision.kind, 'report')
  assert.match(decision.reason, /未授权/u)

  const unplanned = decide(exec('write', { file_path: 'x.js' }, 'unknown'), policy(store, 'report'))
  assert.equal(unplanned.kind, 'report')
  assert.match(unplanned.reason, /未出方案/u)
})

test('arguments may arrive as a JSON string', () => {
  const store = createStateStore()
  store.recordPlan('a', plan)
  store.authorize('a', { text: 'ok' })
  const decision = decide(exec('write', JSON.stringify({ file_path: 'src/a.js' })), policy(store))
  assert.equal(decision.kind, 'allow')
})
