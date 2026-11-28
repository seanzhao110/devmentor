import test from 'node:test'
import assert from 'node:assert/strict'

import { buildReceipt } from '../src/tools/receipt.js'

const diff = {
  turn: 4,
  total: 2,
  added: 9,
  deleted: 3,
  files: [
    { path: 'src/a.js', added: 6, deleted: 0 },
    { path: 'src/b.js', added: 3, deleted: 3 },
  ],
}

const passing = [{ criterion: '看到 401 ⇒ 未授权', previous: '看到 200 ⇒ 授权', state: '成立', evidence: 'curl → 401' }]

test('real diff numbers appear in the receipt', () => {
  const { text, errors } = buildReceipt(
    { codeChanged: true, verified: true },
    { level: 'L3', verifications: passing, diff },
  )
  assert.deepEqual(errors, [])
  assert.match(text, /src\/a\.js \(\+6\/-0\)/u)
  assert.match(text, /src\/b\.js \(\+3\/-3\)/u)
  assert.match(text, /第 4 轮/u)
  assert.match(text, /代码已改 ✅/u)
  assert.match(text, /已验证 ✅/u)
})

test('a missing diff falls back to a self-reported list with a warning', () => {
  const { text } = buildReceipt(
    { codeChanged: true, changed: ['src/a.js (+6/-0)'] },
    { level: 'L3', verifications: [], diff: null },
  )
  assert.match(text, /src\/a\.js \(\+6\/-0\)/u)
  assert.match(text, /模型自述，未经核对/u)
})

test('a missing diff without a list says so instead of inventing numbers', () => {
  const { text } = buildReceipt({ codeChanged: true }, { level: 'L3', verifications: [], diff: null })
  assert.match(text, /未获取 workspace diff/u)
  assert.doesNotMatch(text, /\(\+\d/u)
})

test('verified without a passing criterion is refused', () => {
  const { errors } = buildReceipt(
    { codeChanged: true, verified: true },
    { level: 'L3', verifications: [{ state: '跳过' }], diff },
  )
  assert.equal(errors.length, 1)
  assert.match(errors[0], /成立/u)
})

test('verified needs evidence on the passing criterion', () => {
  const { errors } = buildReceipt(
    { codeChanged: true, verified: true },
    { level: 'L3', verifications: [{ state: '成立', evidence: '   ' }], diff },
  )
  assert.equal(errors.length, 1)
})

test('deployed and image states each need their own evidence', () => {
  const missing = buildReceipt({ codeChanged: true, deployed: true, imageBuilt: true }, { diff })
  assert.equal(missing.errors.length, 2)

  const ok = buildReceipt(
    { codeChanged: true, deployed: true, imageBuilt: true, deployEvidence: 'docker ps', imageEvidence: 'docker images' },
    { diff },
  )
  assert.deepEqual(ok.errors, [])
  assert.match(ok.text, /已部署 ✅/u)
})

test('later states cannot be claimed without codeChanged', () => {
  const { errors } = buildReceipt({ codeChanged: false, deployed: true, deployEvidence: 'x' }, { diff })
  assert.equal(errors.length, 1)
  assert.match(errors[0], /未声明代码已改/u)
})

test('an undeployed receipt says the change is not live', () => {
  const { text } = buildReceipt({ codeChanged: true }, { diff })
  assert.match(text, /代码已改，未生效/u)
  assert.match(text, /已部署 ❌/u)
})

test('untouched, residual and rollback are rendered', () => {
  const { text } = buildReceipt(
    { codeChanged: true, untouched: ['src/z.js（超范围）'], residual: 'shell 未拦截', rollback: 'git checkout' },
    { diff },
  )
  assert.match(text, /未动但相关：src\/z\.js（超范围）/u)
  assert.match(text, /shell 未拦截/u)
  assert.match(text, /git checkout/u)
})
