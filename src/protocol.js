/**
 * Canonical protocol source.
 *
 * The user's file is the only authority. This module reads it, hashes the exact
 * bytes, splits it into its numbered sections, and compares the digest with the
 * copy pinned inside this bundle. It never writes either file: a drift is
 * reported, not repaired, because silently "fixing" the protocol would change
 * the rules the user owns.
 */

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** SHA-256 of the verbatim copy shipped in `assets/protocol/`. */
export const PINNED_SHA256 = 'ec51e9e44dbe7a464d0342a49dab1547c4be72d0a9de72f5c8ad6d0bf270520e'

/** Absolute path of the bundled copy. */
export const BUNDLED_PROTOCOL_PATH = fileURLToPath(
  new URL('../assets/protocol/code-collaboration-protocol.md', import.meta.url),
)

const HEADING = /^##[ \t]+(\d+)[ \t]+(.+?)[ \t]*$/gmu

/**
 * Hash raw bytes.
 * @param {Buffer} bytes - file contents.
 * @returns {string} lowercase hex SHA-256.
 */
export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

/**
 * Split the protocol into its `## <number> <title>` sections.
 * Every returned `text` is a verbatim slice of the input.
 * @param {string} text - protocol body.
 * @returns {Array<{ number: number, title: string, text: string, startLine: number, endLine: number }>}
 */
export function parseSections(text) {
  HEADING.lastIndex = 0
  const headings = []
  for (let match = HEADING.exec(text); match !== null; match = HEADING.exec(text)) {
    headings.push({ number: Number(match[1]), title: match[2], index: match.index })
  }
  return headings.map((heading, index) => {
    const end = index + 1 < headings.length ? headings[index + 1].index : text.length
    const startLine = text.slice(0, heading.index).split('\n').length
    return {
      number: heading.number,
      title: heading.title,
      text: text.slice(heading.index, end).replace(/\s+$/u, ''),
      startLine,
      endLine: startLine + text.slice(heading.index, end).split('\n').length - 1,
    }
  })
}

/**
 * Read the protocol from the configured path, falling back to the bundled copy.
 * @param {{ protocolPath: string }} config - normalized config.
 * @param {(message: string) => void} [warn] - sink for drift and fallback notices.
 * @returns {{
 *   source: 'configured' | 'bundled',
 *   path: string,
 *   text: string,
 *   sha256: string,
 *   bytes: number,
 *   sections: ReturnType<typeof parseSections>,
 *   warnings: string[],
 *   matchesPinned: boolean,
 * }} the loaded protocol plus its provenance.
 * @throws When neither the configured path nor the bundled copy can be read.
 */
export function loadProtocol(config, warn = () => {}) {
  const warnings = []
  const report = (message) => {
    warnings.push(message)
    warn(message)
  }

  let source = 'bundled'
  let path = BUNDLED_PROTOCOL_PATH
  let bytes

  if (config.protocolPath !== '') {
    try {
      bytes = readFileSync(config.protocolPath)
      source = 'configured'
      path = config.protocolPath
    } catch (error) {
      report(`protocolPath ${JSON.stringify(config.protocolPath)} is unreadable (${error?.code ?? error?.message}); using the bundled copy`)
    }
  }

  if (bytes === undefined) {
    try {
      bytes = readFileSync(BUNDLED_PROTOCOL_PATH)
    } catch (error) {
      throw new Error(`devmentor: the bundled protocol copy is unreadable: ${error?.message}`)
    }
  }

  const digest = sha256(bytes)
  const text = bytes.toString('utf8').replace(/^\uFEFF/u, '')
  const sections = parseSections(text)

  if (digest !== PINNED_SHA256) {
    report(
      source === 'configured'
        ? `the configured protocol differs from the pinned copy (configured ${digest.slice(0, 12)}…, pinned ${PINNED_SHA256.slice(0, 12)}…); using the configured text`
        : `the bundled protocol differs from its pinned hash (${digest.slice(0, 12)}…); the bundle is modified`,
    )
  }
  if (sections.length === 0) {
    report('no "## <number> <title>" sections were found; section-scoped features stay unavailable')
  }

  return {
    source,
    path,
    text,
    sha256: digest,
    bytes: bytes.length,
    sections,
    warnings,
    matchesPinned: digest === PINNED_SHA256,
  }
}
