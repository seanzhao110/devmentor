import test from 'node:test'
import assert from 'node:assert/strict'

import { describePath, isWithinScope, normalizePath } from '../src/paths.js'

test('separators and leading ./ are normalized', () => {
  assert.equal(normalizePath('./src/a.js'), 'src/a.js')
  assert.equal(normalizePath('src\\nested\\b.js'), 'src/nested/b.js')
  assert.equal(normalizePath('  src/a.js  '), 'src/a.js')
  assert.equal(normalizePath(42), '')
  assert.equal(normalizePath('   '), '')
})

test('case is folded only on Windows', () => {
  const normalized = normalizePath('SRC/A.js')
  assert.equal(normalized, process.platform === 'win32' ? 'src/a.js' : 'SRC/A.js')
})

test('an exact path matches', () => {
  assert.equal(isWithinScope('src/a.js', ['src/a.js']), true)
})

test('an equivalent spelling matches', () => {
  assert.equal(isWithinScope('./src/a.js', ['src/a.js']), true)
  assert.equal(isWithinScope('src\\a.js', ['src/a.js']), true)
})

test('a directory grant covers its children', () => {
  assert.equal(isWithinScope('src/nested/b.js', ['src/']), true)
  assert.equal(isWithinScope('srcx/b.js', ['src/']), false)
})

test('a sibling path does not match', () => {
  assert.equal(isWithinScope('src/b.js', ['src/a.js']), false)
})

test('traversal cannot leave the authorized set', () => {
  assert.equal(isWithinScope('src/../secret.txt', ['src/a.js']), false)
  assert.equal(isWithinScope('../secret.txt', ['src/a.js']), false)
  assert.equal(isWithinScope('src/../../secret.txt', []), false)
})

test('an empty or unusable target never matches', () => {
  assert.equal(isWithinScope('', ['src/']), false)
  assert.equal(isWithinScope(undefined, ['src/']), false)
  assert.equal(isWithinScope('.', ['src/']), false)
})

test('descriptions fall back for unusable input', () => {
  assert.equal(describePath('src/a.js'), 'src/a.js')
  assert.equal(describePath(null), '<无法识别的路径>')
})
