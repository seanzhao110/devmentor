/**
 * Local learning records.
 *
 * Records live outside the workspace, in `<DSH_HOME>/devmentor/records.jsonl`
 * unless `recordsDir` names another absolute directory. Two reasons: a record
 * inside the project would show up in every diff and could be committed, and the
 * brief requires the data to stay separate from project code.
 *
 * Nothing here performs network I/O. Text passes through a redactor before it is
 * written: obvious credential assignments, bearer tokens, private-key blocks and
 * long opaque blobs are replaced, and the caller is told how many substitutions
 * happened. Redaction is pattern matching, not proof of safety.
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync, unlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/** The four independence levels from the brief, strongest to weakest. */
export const INDEPENDENCE_LEVELS = [
  '独立分析并完成',
  '独立分析，Agent 辅助实现',
  '理解方向，主要依赖 Agent',
  '主要依赖 Agent，尚未理解',
]

const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g
const KEY_ASSIGN = /((?:api[_-]?key|access[_-]?key|token|secret|password|passwd|pwd)\s*[:=]\s*)([^\s,;"']+)/gi
const BEARER = /(Bearer\s+)([A-Za-z0-9._~+/-]+=*)/gi
const BLOB = /\b[A-Za-z0-9+/]{40,}={0,2}\b/g

/**
 * Redact credential-shaped text.
 * @param {unknown} value - the text to clean.
 * @returns {{ text: string, count: number }} cleaned text and substitution count.
 */
export function redact(value) {
  let text = typeof value === 'string' ? value : String(value ?? '')
  let count = 0

  text = text.replace(PRIVATE_KEY, () => {
    count += 1
    return '<redacted-private-key>'
  })
  text = text.replace(KEY_ASSIGN, (_match, prefix) => {
    count += 1
    return `${prefix}<redacted>`
  })
  text = text.replace(BEARER, (_match, prefix) => {
    count += 1
    return `${prefix}<redacted>`
  })
  text = text.replace(BLOB, () => {
    count += 1
    return '<redacted-blob>'
  })

  return { text, count }
}

/**
 * Resolve the records file path.
 * @param {{ recordsDir?: string }} config - normalized config.
 * @returns {string} absolute path of the JSONL file.
 */
export function recordsPath(config) {
  const configured = typeof config?.recordsDir === 'string' ? config.recordsDir.trim() : ''
  if (configured !== '') return join(configured, 'records.jsonl')
  const home = typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME !== ''
    ? process.env.DSH_HOME
    : join(homedir(), '.dsh')
  return join(home, 'devmentor', 'records.jsonl')
}

/**
 * Append one record.
 * @param {string} path - records file path.
 * @param {object} record - the record to append.
 * @returns {{ ok: boolean, path: string, error?: string }} the outcome.
 */
export function appendRecord(path, record) {
  try {
    mkdirSync(dirname(path), { recursive: true })
    appendFileSync(path, `${JSON.stringify(record)}\n`, 'utf8')
    return { ok: true, path }
  } catch (error) {
    return { ok: false, path, error: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * Read the newest records.
 * @param {string} path - records file path.
 * @param {number} [limit] - how many to return, newest first.
 * @returns {{ records: object[], error?: string, corrupt: number }} parsed records.
 */
export function readRecords(path, limit = 20) {
  if (!existsSync(path)) return { records: [], corrupt: 0 }
  let raw
  try {
    raw = readFileSync(path, 'utf8')
  } catch (error) {
    return { records: [], corrupt: 0, error: error instanceof Error ? error.message : String(error) }
  }

  const records = []
  let corrupt = 0
  for (const line of raw.split(/\r?\n/u)) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    try {
      const parsed = JSON.parse(trimmed)
      if (parsed !== null && typeof parsed === 'object') records.push(parsed)
      else corrupt += 1
    } catch {
      corrupt += 1
    }
  }

  const size = Number.isInteger(limit) && limit > 0 ? limit : 20
  return { records: records.slice(-size).reverse(), corrupt }
}

/**
 * Delete the records file.
 * @param {string} path - records file path.
 * @returns {{ ok: boolean, existed: boolean, error?: string }} the outcome.
 */
export function deleteRecords(path) {
  if (!existsSync(path)) return { ok: true, existed: false }
  try {
    unlinkSync(path)
    return { ok: true, existed: true }
  } catch (error) {
    return { ok: false, existed: true, error: error instanceof Error ? error.message : String(error) }
  }
}
