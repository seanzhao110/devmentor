/**
 * Shared helpers for the DevMentor model-facing tools.
 *
 * These tools are registered by hand rather than through `defineTool`, because
 * the profile cannot resolve `@deepseek-ai/dsh-tools`. A hand-built definition
 * gets the compiled JSON-Schema form and performs its own argument validation.
 */

/**
 * Output descriptor shared by every DevMentor tool: one text block.
 * @returns {{ schema: object, render: (args: unknown, value: { text?: string }) => Array<{ type: 'text', text: string }> }}
 */
export function textOutput() {
  return {
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: { text: { type: 'string' } },
      required: ['text'],
    },
    render: (_args, value) => [{ type: 'text', text: typeof value?.text === 'string' ? value.text : '' }],
  }
}

/**
 * Read one required string argument.
 * @param {Record<string, unknown>} args - tool arguments.
 * @param {string} key - parameter name.
 * @returns {string} the trimmed value.
 */
export function requireString(args, key) {
  const value = args?.[key]
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`devmentor: 参数 ${key} 必须是非空字符串`)
  }
  return value.trim()
}

/**
 * Read one optional string argument.
 * @param {Record<string, unknown>} args - tool arguments.
 * @param {string} key - parameter name.
 * @returns {string} the trimmed value, or an empty string.
 */
export function optionalString(args, key) {
  const value = args?.[key]
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Read one optional string-array argument.
 * @param {Record<string, unknown>} args - tool arguments.
 * @param {string} key - parameter name.
 * @returns {string[]} the non-empty entries.
 */
export function optionalStringArray(args, key) {
  const value = args?.[key]
  if (!Array.isArray(value)) return []
  return value.filter((entry) => typeof entry === 'string' && entry.trim() !== '').map((entry) => entry.trim())
}

/**
 * Require the calling agent identity.
 * @param {{ agent?: { id?: string } }} exec - tool run context.
 * @returns {string} the agent id.
 */
export function requireAgentId(exec) {
  const id = exec?.agent?.id
  if (typeof id !== 'string' || id === '') throw new Error('devmentor: 缺少会话标识，无法记录状态')
  return id
}
