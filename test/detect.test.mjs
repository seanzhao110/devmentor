import test from 'node:test'
import assert from 'node:assert/strict'

import {
  detectAuthorization,
  detectSecondConfirmation,
  extractMessageText,
} from '../src/detect.js'

test('both halves authorize', () => {
  const verdict = detectAuthorization('方案通过，可以写代码')
  assert.equal(verdict.granted, true)
  assert.equal(verdict.hasApproval, true)
  assert.equal(verdict.hasImplementation, true)
})

test('approval alone does not authorize', () => {
  for (const text of ['批准', '方案通过', '批准方案', 'approve']) {
    assert.equal(detectAuthorization(text).granted, false, text)
  }
})

test('implementation words alone do not authorize', () => {
  for (const text of ['可以写代码', '开始实现', 'go ahead']) {
    assert.equal(detectAuthorization(text).granted, false, text)
  }
})

test('the ambiguous forms the protocol lists stay unauthorized', () => {
  for (const text of ['A', '可以', '行', '改吧', '选 A', '可以，但要不要加日志？']) {
    assert.equal(detectAuthorization(text).granted, false, text)
  }
})

test('English dual consent authorizes', () => {
  assert.equal(detectAuthorization('approved, go ahead').granted, true)
})

test('empty input is never authorized', () => {
  assert.equal(detectAuthorization('').granted, false)
  assert.equal(detectAuthorization(undefined).granted, false)
})

test('second confirmation recognises confirmation tokens', () => {
  assert.equal(detectSecondConfirmation('确认执行'), true)
  assert.equal(detectSecondConfirmation('批准'), true)
  assert.equal(detectSecondConfirmation('继续看看代码'), false)
})

test('message text is extracted from text blocks', () => {
  const message = {
    role: 'user',
    content: [
      { type: 'text', text: '方案通过' },
      { type: 'image', attachment: {} },
      { type: 'text', text: '可以写代码' },
    ],
  }
  const text = extractMessageText(message)
  assert.match(text, /方案通过/u)
  assert.match(text, /可以写代码/u)
  assert.equal(detectAuthorization(text).granted, true)
})

test('plain string and text fallback work', () => {
  assert.equal(extractMessageText('批准，可以写代码'), '批准，可以写代码')
  assert.equal(extractMessageText({ text: '批准' }), '批准')
  assert.equal(extractMessageText({ content: [] }), '')
  assert.equal(extractMessageText(null), '')
})

test('non-text blocks do not count as authorization', () => {
  const message = { role: 'user', content: [{ type: 'image', attachment: {} }] }
  assert.equal(detectAuthorization(extractMessageText(message)).granted, false)
})
