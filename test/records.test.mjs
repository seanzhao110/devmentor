import test from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { appendRecord, deleteRecords, readRecords, recordsPath, redact } from '../src/records.js'

test('plain text is left untouched', () => {
  const { text, count } = redact('改了一个判断条件')
  assert.equal(text, '改了一个判断条件')
  assert.equal(count, 0)
})

test('credential assignments are masked', () => {
  const { text, count } = redact('配置 api_key=abc123secret 和 password: hunter2')
  assert.equal(count, 2)
  assert.match(text, /api_key=<redacted>/u)
  assert.match(text, /password: <redacted>/u)
  assert.doesNotMatch(text, /abc123secret/u)
  assert.doesNotMatch(text, /hunter2/u)
})

test('bearer tokens are masked', () => {
  const { text, count } = redact('Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload')
  assert.equal(count, 1)
  assert.match(text, /Bearer <redacted>/u)
  assert.doesNotMatch(text, /eyJhbGciOiJIUzI1NiJ9/u)
})

test('private key blocks are masked', () => {
  const block = '-----BEGIN RSA PRIVATE KEY-----\nMIIEow\n-----END RSA PRIVATE KEY-----'
  const { text, count } = redact(`前 ${block} 后`)
  assert.equal(count, 1)
  assert.match(text, /<redacted-private-key>/u)
  assert.doesNotMatch(text, /MIIEow/u)
})

test('long opaque blobs are masked', () => {
  const blob = 'A'.repeat(48)
  const { text, count } = redact(`hash ${blob}`)
  assert.equal(count, 1)
  assert.match(text, /<redacted-blob>/u)
})

test('short identifiers are not mistaken for blobs', () => {
  const { count } = redact('commit 1a2b3c4d5e6f7890')
  assert.equal(count, 0)
})

test('the default path lives outside the workspace', () => {
  const path = recordsPath({ recordsDir: '' })
  assert.match(path, /devmentor[\\/]records\.jsonl$/u)
  assert.doesNotMatch(path, /default-workspace/u)
})

test('an explicit recordsDir wins', () => {
  const path = recordsPath({ recordsDir: 'C:\\records' })
  assert.equal(path, join('C:\\records', 'records.jsonl'))
})

test('records append, read newest-first, and delete', () => {
  const dir = mkdtempSync(join(tmpdir(), 'devmentor-records-'))
  const path = join(dir, 'records.jsonl')
  try {
    assert.equal(readRecords(path).records.length, 0)

    assert.equal(appendRecord(path, { taskName: 'first', at: '2026-01-01T00:00:00Z' }).ok, true)
    assert.equal(appendRecord(path, { taskName: 'second', at: '2026-01-02T00:00:00Z' }).ok, true)

    const { records, corrupt } = readRecords(path, 10)
    assert.equal(records.length, 2)
    assert.equal(records[0].taskName, 'second')
    assert.equal(records[1].taskName, 'first')
    assert.equal(corrupt, 0)

    const limited = readRecords(path, 1)
    assert.equal(limited.records.length, 1)
    assert.equal(limited.records[0].taskName, 'second')

    const removed = deleteRecords(path)
    assert.equal(removed.ok, true)
    assert.equal(removed.existed, true)
    assert.equal(existsSync(path), false)
    assert.equal(deleteRecords(path).existed, false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('corrupt lines are skipped instead of failing the read', () => {
  const dir = mkdtempSync(join(tmpdir(), 'devmentor-corrupt-'))
  const path = join(dir, 'records.jsonl')
  try {
    appendRecord(path, { taskName: 'ok' })
    appendFileSync(path, 'not json\n')
    const { records, corrupt } = readRecords(path, 10)
    assert.equal(records.length, 1)
    assert.equal(corrupt, 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
