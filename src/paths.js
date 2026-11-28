/**
 * Path normalization and scope matching for the mutation guard.
 *
 * The guard compares the path a model is about to write with the paths the user
 * authorized. Both sides go through the same normalization so `./src/a.js`,
 * `src\a.js` and `SRC/A.JS` (on Windows) compare equal, while `..` segments are
 * collapsed before the comparison so a traversal cannot leave an authorized
 * directory.
 *
 * No working-directory resolution happens here: an Agent exposes only its id,
 * and resolving a session cwd needs a service this phase does not use. The plan
 * template therefore asks the model to register each path in the form it will
 * write it.
 */

import { normalize } from 'node:path'

/**
 * Normalize one path for comparison.
 * @param {unknown} input - a model-supplied or plan-supplied path.
 * @returns {string} normalized path, or an empty string when unusable.
 */
export function normalizePath(input) {
  if (typeof input !== 'string') return ''
  const trimmed = input.trim()
  if (trimmed === '') return ''

  let value = trimmed.replace(/\\/gu, '/')
  try {
    value = normalize(value).replace(/\\/gu, '/')
  } catch {
    return ''
  }
  while (value.startsWith('./')) value = value.slice(2)
  if (process.platform === 'win32') value = value.toLowerCase()
  return value
}

/**
 * Whether a target path falls inside the authorized set.
 * A scope entry ending in `/` grants the whole directory.
 * @param {unknown} candidate - the path being written.
 * @param {readonly unknown[]} allowed - authorized paths.
 * @returns {boolean} true when the target is covered.
 */
export function isWithinScope(candidate, allowed) {
  const target = normalizePath(candidate)
  if (target === '' || target === '.') return false
  if (target.includes('../') || target === '..') return false

  for (const entry of allowed ?? []) {
    const scope = normalizePath(entry)
    if (scope === '') continue
    if (target === scope) return true
    if (scope.endsWith('/') && target.startsWith(scope)) return true
  }
  return false
}

/**
 * Describe a path for a rejection message.
 * @param {unknown} value - the rejected path.
 * @returns {string} the normalized path, or a placeholder.
 */
export function describePath(value) {
  const normalized = normalizePath(value)
  return normalized === '' ? '<无法识别的路径>' : normalized
}
