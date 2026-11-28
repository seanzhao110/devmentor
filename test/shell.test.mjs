import test from 'node:test'
import assert from 'node:assert/strict'

import { classifyShell, resolveShellPolicy, setSessionShellPolicy } from '../src/shell.js'
import { decide } from '../src/guard.js'
import { createStateStore } from '../src/state.js'

const exec = (command, agentId = 'a') => ({ name: 'pwsh', arguments: { command }, agent: { id: agentId } })
const policy = (state, shellPolicy = 'deny-uncovered', mode = 'plan') => ({
  modeFor: () => mode,
  state,
  config: { shellPolicy },
})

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

test('read-only commands classify as read', () => {
  for (const command of [
    'Get-Content app.log',
    'ls -la',
    'git status',
    'git diff HEAD~1',
    'node --test test',
    'npm test',
    'docker ps',
    'docker logs api',
    'node --version',
  ]) {
    assert.equal(classifyShell(command).kind, 'read', command)
  }
})

test('mutating commands classify as write', () => {
  for (const command of [
    'Remove-Item -Recurse .dist',
    'Set-Content notes.txt "x"',
    'echo hi > out.txt',
    'git commit -m "x"',
    'git checkout -- src',
    'npm install lodash',
    'pnpm add -D vitest',
    'docker run --rm alpine',
    'docker rm -f api',
    'mysql -e "drop table t"',
    'taskkill /F /IM node.exe',
  ]) {
    assert.equal(classifyShell(command).kind, 'write', command)
  }
})

test('obfuscated or unrecognized commands are unknown, never read', () => {
  for (const command of [
    'powershell -EncodedCommand ZQBjAGgAbwA=',
    'cmd /c del x',
    'Invoke-Expression $payload',
    'foo --bar baz',
    '   ',
  ]) {
    assert.equal(classifyShell(command).kind, 'unknown', command)
  }
})

test('the worst segment decides a compound command', () => {
  assert.equal(classifyShell('Get-Content a.log; Remove-Item b.log').kind, 'write')
  assert.equal(classifyShell('git status && npm install').kind, 'write')
  assert.equal(classifyShell('Get-Content a.log | Select-Object -First 5').kind, 'read')
  assert.equal(classifyShell('Get-Content a.log | cmd /c more').kind, 'unknown')
})

test('item cmdlets report an accurate rule name', () => {
  assert.equal(classifyShell('Remove-Item -Recurse .dist').rule, 'item-cmdlet')
  assert.equal(classifyShell('Copy-Item a b').rule, 'item-cmdlet')
  assert.equal(classifyShell('Set-Content a "x"').rule, 'write-cmdlet')
})

test('an L1/L2 notice does not unlock shell mutations', () => {
  const store = createStateStore()
  store.recordPlan('a', { ...plan, level: 'L2' })
  const decision = decide(exec('Remove-Item -Recurse .dist'), policy(store))
  assert.equal(decision.kind, 'deny')
  assert.equal(decision.code, 'DEVMENTOR_SHELL_REQUIRES_AUTHORIZATION')
  assert.match(decision.reason, /无法绑定文件路径/u)
})

test('an L1/L2 notice still allows read-only shell commands', () => {
  const store = createStateStore()
  store.recordPlan('a', { ...plan, level: 'L2' })
  assert.equal(decide(exec('Get-Content app.log'), policy(store)).kind, 'allow')
  assert.equal(decide(exec('node --test test'), policy(store)).kind, 'allow')
})

test('the shell tightening must not affect file writes in the same phase', () => {
  const store = createStateStore()
  store.recordPlan('a', { ...plan, level: 'L2' })
  const write = decide({ name: 'write', arguments: { file_path: 'src/a.js' }, agent: { id: 'a' } }, policy(store))
  assert.equal(write.kind, 'allow')
})

test('the shell policy defaults to deny-uncovered and honours a session override', () => {
  assert.equal(resolveShellPolicy({ shellPolicy: 'deny-undecided' }, 'nobody'), 'deny-uncovered')
  assert.equal(setSessionShellPolicy('policy-a', 'off'), true)
  assert.equal(resolveShellPolicy({ shellPolicy: 'deny-uncovered' }, 'policy-a'), 'off')
  assert.equal(setSessionShellPolicy('policy-a', 'nonsense'), false)
  assert.equal(setSessionShellPolicy('policy-b', 'deny-all'), true)
  assert.equal(resolveShellPolicy({ shellPolicy: 'deny-uncovered' }, 'policy-b'), 'deny-all')
})

test('an unauthorized read-only command still passes', () => {
  const store = createStateStore()
  assert.equal(decide(exec('Get-Content app.log'), policy(store)).kind, 'allow')
})

test('an unauthorized mutating command is denied', () => {
  const store = createStateStore()
  const decision = decide(exec('Remove-Item -Recurse .dist'), policy(store))
  assert.equal(decision.kind, 'deny')
  assert.equal(decision.code, 'DEVMENTOR_NO_PLAN')
  assert.match(decision.reason, /写入\/变更/u)
})

test('an obfuscated command is denied even though it might be harmless', () => {
  const store = createStateStore()
  const decision = decide(exec('powershell -EncodedCommand ZQBjAGgAbwA='), policy(store))
  assert.equal(decision.code, 'DEVMENTOR_NO_PLAN')
  assert.match(decision.reason, /suspicious:encoded-command|suspicious/u)
})

test('a registered but unauthorized plan still blocks a mutating command', () => {
  const store = createStateStore()
  store.recordPlan('a', plan)
  const decision = decide(exec('git commit -m "x"'), policy(store))
  assert.equal(decision.code, 'DEVMENTOR_NOT_AUTHORIZED')
})

test('an authorized session may run a mutating command', () => {
  const store = createStateStore()
  store.recordPlan('a', plan)
  store.authorize('a', { text: 'ok' })
  assert.equal(decide(exec('git commit -m "x"'), policy(store)).kind, 'allow')
})

test('L4 shell changes need a ticket too', () => {
  const store = createStateStore()
  store.recordPlan('a', { ...plan, level: 'L4' })
  store.authorize('a', { text: 'ok' })
  assert.equal(decide(exec('docker run --rm alpine'), policy(store)).code, 'DEVMENTOR_TICKET_REQUIRED')

  store.addTicket('a', { target: 'svc', command: 'restart', impact: '30s', rollback: 'start' })
  assert.equal(decide(exec('docker run --rm alpine'), policy(store)).kind, 'allow')
})

test('shellPolicy off disables shell gating but keeps file gating', () => {
  const store = createStateStore()
  assert.equal(decide(exec('Remove-Item x'), policy(store, 'off')).kind, 'allow')
  assert.equal(decide({ name: 'write', arguments: { file_path: 'x' }, agent: { id: 'a' } }, policy(store, 'off')).code, 'DEVMENTOR_NO_PLAN')
})

test('deny-all also gates read-only commands', () => {
  const store = createStateStore()
  const decision = decide(exec('Get-Content app.log'), policy(store, 'deny-all'))
  assert.equal(decision.code, 'DEVMENTOR_NO_PLAN')
})

test('report mode records instead of denying', () => {
  const store = createStateStore()
  const decision = decide(exec('Remove-Item x'), policy(store, 'deny-uncovered', 'report'))
  assert.equal(decision.kind, 'report')
  assert.match(decision.reason, /写入\/变更/u)
})

test('a stopped session blocks shell mutations', () => {
  const store = createStateStore()
  store.recordPlan('a', plan)
  store.authorize('a', { text: 'ok' })
  store.stop('a', '假设被推翻')
  assert.equal(decide(exec('git commit -m "x"'), policy(store)).code, 'DEVMENTOR_STOPPED')
})

test('a missing command text is denied fail-closed', () => {
  const store = createStateStore()
  const decision = decide({ name: 'pwsh', arguments: {}, agent: { id: 'a' } }, policy(store))
  assert.equal(decision.code, 'DEVMENTOR_BAD_TARGET')
})
