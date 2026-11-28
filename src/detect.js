/**
 * Strict dual-consent detection (protocol §4).
 *
 * Valid authorization requires one user message that carries both a plan
 * approval and an implementation authorization. Either half alone — and every
 * ambiguous form the protocol lists ("A", "可以", "行", "改吧", a correction) —
 * must not authorize anything, so both token groups are required and nothing
 * else is inferred.
 */

/** Tokens that express plan approval. */
export const APPROVAL_TOKENS = ['方案通过', '批准', '同意方案', 'approve', 'approved']

/** Tokens that express implementation authorization. */
export const IMPLEMENTATION_TOKENS = ['可以写代码', '开始实现', '可以开始实现', '开始编码', 'implement', 'go ahead']

/**
 * Whether a text authorizes implementation.
 * @param {unknown} text - the claimed user message.
 * @returns {{ granted: boolean, hasApproval: boolean, hasImplementation: boolean }} the verdict.
 */
export function detectAuthorization(text) {
  if (typeof text !== 'string' || text.trim() === '') {
    return { granted: false, hasApproval: false, hasImplementation: false }
  }
  const haystack = text.toLowerCase()
  const hasApproval = APPROVAL_TOKENS.some((token) => haystack.includes(token.toLowerCase()))
  const hasImplementation = IMPLEMENTATION_TOKENS.some((token) => haystack.includes(token.toLowerCase()))
  return { granted: hasApproval && hasImplementation, hasApproval, hasImplementation }
}

/** Tokens that acknowledge a second confirmation (L5). */
export const CONFIRM_TOKENS = ['确认', '批准', '同意', 'confirm']

/**
 * Whether a text carries a second confirmation for an irreversible step.
 * @param {unknown} text - the claimed user message.
 * @returns {boolean} true when a confirmation token is present.
 */
export function detectSecondConfirmation(text) {
  if (typeof text !== 'string' || text.trim() === '') return false
  const haystack = text.toLowerCase()
  return CONFIRM_TOKENS.some((token) => haystack.includes(token.toLowerCase()))
}

/**
 * Extract the plain text of one user message.
 * @param {unknown} message - a claimed user message.
 * @returns {string} concatenated text blocks, or an empty string.
 */
export function extractMessageText(message) {
  if (typeof message === 'string') return message
  if (message === null || typeof message !== 'object') return ''

  const blocks = Array.isArray(message.content) ? message.content : []
  const parts = []
  for (const block of blocks) {
    if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
      parts.push(block.text)
    }
  }
  if (parts.length > 0) return parts.join('\n')
  return typeof message.text === 'string' ? message.text : ''
}
