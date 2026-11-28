import test from 'node:test'
import assert from 'node:assert/strict'

import { INDEPENDENCE_LEVELS } from '../src/records.js'
import { renderRetro, SEGMENTS, validateRetro } from '../src/tools/retro.js'

const complete = {
  taskName: 'P4 教学复盘',
  principle: 'workspace/changes 只带 turn，摘要按 seq 取',
  decisions: '把记录放在 DSH_HOME 而不是项目目录',
  risks: '脱敏是模式匹配，可能漏',
  transfer: '先看判据来源，再看措辞',
  mastery: '能区分提示与强制',
  independence: INDEPENDENCE_LEVELS[1],
}

test('a complete retrospective passes', () => {
  const { errors } = validateRetro(complete)
  assert.deepEqual(errors, [])
})

test('the five segments are exactly the brief\'s five', () => {
  assert.deepEqual(SEGMENTS.map((segment) => segment.key), ['principle', 'decisions', 'risks', 'transfer', 'mastery'])
})

test('a missing segment is refused', () => {
  for (const segment of SEGMENTS) {
    const { errors } = validateRetro({ ...complete, [segment.key]: '' })
    assert.equal(errors.length, 1, segment.key)
    assert.match(errors[0], new RegExp(segment.label, 'u'))
  }
})

test('a missing task name is refused', () => {
  const { errors } = validateRetro({ ...complete, taskName: '   ' })
  assert.equal(errors.length, 1)
  assert.match(errors[0], /taskName/u)
})

test('the independence level must be one of the four', () => {
  assert.equal(validateRetro({ ...complete, independence: '基本独立' }).errors.length, 1)
  for (const level of INDEPENDENCE_LEVELS) {
    assert.deepEqual(validateRetro({ ...complete, independence: level }).errors, [], level)
  }
})

test('empty input reports every missing part at once', () => {
  const { errors } = validateRetro({})
  assert.equal(errors.length, 7)
})

const rendered = renderRetro({
  taskName: 'P7 复盘',
  level: 'L3',
  independence: INDEPENDENCE_LEVELS[1],
  moment: '我把 askTimed 写成一个对象传参，服务直接报 BAD_TIMEOUT',
  misconception: '以为按钮是审批流，其实是审计流',
  nextTime: '先看服务签名再动手',
  segments: {
    principle: '卡片必须从工具内发起',
    decisions: '默认 buttonAuthorizes=true',
    risks: '未真机点过',
    transfer: '先读签名',
    mastery: '能分辨确认与授权',
  },
})

test('the retrospective renders as a narrative, in order', () => {
  const text = rendered.join('\n')
  const order = ['一句话', '一个瞬间', '一个判断', '你可能以为', '重来一次', '没做完的', '掌握度']
  let cursor = -1
  for (const label of order) {
    const index = text.indexOf(`**${label}**`)
    assert.ok(index > cursor, `${label} 位置不对`)
    cursor = index
  }
  assert.match(text, /BAD_TIMEOUT/u)
})

test('a missing moment is called out instead of being skipped', () => {
  const lines = renderRetro({
    taskName: 'x', level: null, independence: INDEPENDENCE_LEVELS[0], moment: '',
    misconception: '', nextTime: '',
    segments: { principle: 'p', decisions: 'd', risks: 'r', transfer: 't', mastery: 'm' },
  })
  assert.match(lines.join('\n'), /未提供/u)
})

test('nextTime falls back to the transfer segment', () => {
  const lines = renderRetro({
    taskName: 'x', level: null, independence: INDEPENDENCE_LEVELS[0], moment: 'm',
    misconception: '', nextTime: '',
    segments: { principle: 'p', decisions: 'd', risks: 'r', transfer: '先查日志再改代码', mastery: 'm' },
  })
  assert.match(lines.join('\n'), /重来一次\*\*：先查日志再改代码/u)
})
