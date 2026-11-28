import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import {
  BUNDLED_PROTOCOL_PATH,
  PINNED_SHA256,
  loadProtocol,
  parseSections,
  sha256,
} from '../src/protocol.js'
import { buildCoreText, buildTeachingText } from '../src/prompt.js'

test('the bundled copy matches its pinned hash', () => {
  const bytes = readFileSync(BUNDLED_PROTOCOL_PATH)
  assert.equal(sha256(bytes), PINNED_SHA256)
})

test('loading the bundled copy reports no warnings', () => {
  const protocol = loadProtocol({ protocolPath: '' })
  assert.equal(protocol.source, 'bundled')
  assert.equal(protocol.matchesPinned, true)
  assert.deepEqual(protocol.warnings, [])
  assert.ok(protocol.bytes > 0)
})

test('the protocol splits into its ten numbered sections', () => {
  const protocol = loadProtocol({ protocolPath: '' })
  assert.equal(protocol.sections.length, 10)
  assert.deepEqual(
    protocol.sections.map((section) => section.number),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  )
})

test('every section is a verbatim slice of the source', () => {
  const protocol = loadProtocol({ protocolPath: '' })
  for (const section of protocol.sections) {
    assert.ok(protocol.text.includes(section.text), `section ${section.number} is not verbatim`)
    assert.ok(section.text.startsWith(`## ${section.number} `))
  }
})

test('non-negotiable clauses stay in the source', () => {
  const protocol = loadProtocol({ protocolPath: '' })
  const clauses = [
    '未获授权，不得修改/生成任何可执行代码',
    '行为变更（哪怕 1 行）必须先出方案',
    '同一条消息内同时出现',
    '在方案审批卡上点击「批准」',
    '未列出文件清单就要求批准的卡片',
    '知道怎么修 ≠ 有权修',
    '立即停止上报',
    '必须查**运行实例**',
  ]
  for (const clause of clauses) {
    assert.ok(protocol.text.includes(clause), `missing clause: ${clause}`)
  }
})

test('an unreadable configured path falls back to the bundled copy', () => {
  const warnings = []
  const protocol = loadProtocol(
    { protocolPath: 'C:\\definitely-missing\\protocol.md' },
    (message) => warnings.push(message),
  )
  assert.equal(protocol.source, 'bundled')
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /unreadable/u)
})

test('the prompt core quotes the protocol rather than paraphrasing it', () => {
  const protocol = loadProtocol({ protocolPath: '' })
  const core = buildCoreText(protocol)
  for (const number of [1, 2, 4, 5, 7, 10]) {
    const section = protocol.sections.find((candidate) => candidate.number === number)
    assert.ok(core.includes(section.text), `section ${number} is absent from the core`)
  }
  assert.ok(core.includes(protocol.sha256.slice(0, 12)))
  assert.doesNotMatch(core, /当前为 P1/u)
  assert.match(core, /MCP 工具与 PTC 内层调用不在守卫范围/u)
  assert.match(core, /点「批准」即等同 §4 授权/u)
})

test('teaching text disappears at off and differentiates each intensity', () => {
  assert.equal(buildTeachingText('off', 12), '')
  const light = buildTeachingText('light', 12)
  const standard = buildTeachingText('standard', 12)
  const deep = buildTeachingText('deep', 12)

  assert.match(light, /教学强度：轻量/u)
  assert.match(standard, /教学强度：适中/u)
  assert.match(standard, /一个瞬间/u)
  assert.match(standard, /重来一次/u)
  assert.match(standard, /禁用空词/u)
  assert.match(deep, /教学强度：深入/u)
  assert.match(deep, /备选方案对比/u)
  assert.notEqual(light, standard)
  assert.notEqual(standard, deep)
  for (const text of [light, standard, deep]) assert.match(text, /12 行/u)
})

test('section parsing keeps CRLF input readable', () => {
  const text = '## 1 甲\r\n内容\r\n## 2 乙\r\n内容二\r\n'
  const sections = parseSections(text)
  assert.equal(sections.length, 2)
  assert.equal(sections[0].title, '甲')
  assert.ok(sections[1].text.startsWith('## 2 '))
})
