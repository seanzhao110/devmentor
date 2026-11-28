/**
 * `devmentor_verify`: record verification criteria and their outcomes
 * (protocol §6).
 *
 * The validation is structural, not semantic: it cannot tell whether an evidence
 * string is true, but it refuses the shapes the protocol forbids — a verdict
 * without evidence, an unknown state, and a behavior change whose criterion was
 * never paired with the one it replaces.
 */

import { requireAgentId, textOutput } from './common.js'

/** The four states a criterion can settle in. */
export const VERIFY_STATES = ['成立', '不成立', '存疑', '跳过']

const DESCRIPTION = '登记验证判据与结果（协议 §6）。每条判据写成「看到 X ⇒ 结论 A」；行为变更（L3+）必须同时给出旧判据。'
  + '状态只能是 成立/不成立/存疑/跳过；「成立」「不成立」必须带证据。回执里的“已验证”只认这里登记过的成立判据。'

const PARAMETERS = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      description: '本次登记的全部判据。',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          criterion: { type: 'string', description: '新判据，写成「看到 X ⇒ 结论 A」。' },
          previous: { type: 'string', description: '旧判据（L3+ 必填），用于成对比较。' },
          state: { type: 'string', enum: VERIFY_STATES, description: '成立 / 不成立 / 存疑 / 跳过。' },
          evidence: { type: 'string', description: '证据：命令与输出、日志片段、HTTP 响应。成立/不成立时必填。' },
          command: { type: 'string', description: '实际执行的命令（可选）。' },
        },
        required: ['criterion', 'state'],
      },
    },
  },
  required: ['items'],
}

/**
 * Validate criteria items against the protocol's structural rules.
 * @param {unknown} items - raw `items` argument.
 * @param {{ level?: string | null }} [options] - current task level.
 * @returns {{ accepted: object[], errors: string[] }} normalized items and every violation.
 */
export function validateVerificationItems(items, options = {}) {
  const level = typeof options.level === 'string' ? options.level : null
  const errors = []
  const accepted = []

  if (!Array.isArray(items) || items.length === 0) {
    return { accepted, errors: ['至少需要一条判据（items 不能为空）'] }
  }

  items.forEach((raw, index) => {
    const label = `第 ${index + 1} 条`
    const item = raw !== null && typeof raw === 'object' ? raw : {}
    const criterion = typeof item.criterion === 'string' ? item.criterion.trim() : ''
    const previous = typeof item.previous === 'string' ? item.previous.trim() : ''
    const state = typeof item.state === 'string' ? item.state.trim() : ''
    const evidence = typeof item.evidence === 'string' ? item.evidence.trim() : ''
    const command = typeof item.command === 'string' ? item.command.trim() : ''

    if (criterion === '') errors.push(`${label}：缺少新判据（criterion）`)
    if (!VERIFY_STATES.includes(state)) {
      errors.push(`${label}：状态必须是 ${VERIFY_STATES.join(' / ')}，收到 ${JSON.stringify(state)}`)
    }
    if ((state === '成立' || state === '不成立') && evidence === '') {
      errors.push(`${label}：状态「${state}」必须给出证据（evidence）`)
    }
    if (level !== null && ['L3', 'L4', 'L5'].includes(level) && previous === '') {
      errors.push(`${label}：${level} 行为变更必须成对给出旧判据（previous）`)
    }
    if (criterion !== '' && VERIFY_STATES.includes(state)) {
      accepted.push({ criterion, previous, state, evidence, command })
    }
  })

  return { accepted, errors }
}

/**
 * Count accepted criteria by state.
 * @param {readonly object[]} list - recorded criteria.
 * @returns {Record<string, number>} counts per state.
 */
export function summarizeVerifications(list) {
  const counts = { 成立: 0, 不成立: 0, 存疑: 0, 跳过: 0 }
  for (const item of list ?? []) {
    if (counts[item.state] !== undefined) counts[item.state] += 1
  }
  return counts
}

/**
 * Register the verify tool.
 * @param {import('@deepseek-ai/cordis').Context} ctx - owning context.
 * @param {{ state: object }} deps - plugin state.
 * @returns {() => void} the disposer.
 */
export function registerVerifyTool(ctx, deps) {
  return ctx.tools.register({
    name: 'devmentor_verify',
    description: DESCRIPTION,
    parameters: PARAMETERS,
    output: textOutput(),
    execute(args, exec) {
      const agentId = requireAgentId(exec)
      const session = deps.state.get(agentId)
      const level = session?.level ?? null
      const { accepted, errors } = validateVerificationItems(args?.items, { level })
      if (errors.length > 0) {
        throw new Error(`devmentor: 判据登记被拒绝（协议 §6）：${errors.join('；')}`)
      }

      for (const item of accepted) deps.state.addVerification(agentId, item)
      const summary = summarizeVerifications(deps.state.get(agentId)?.verifications ?? [])
      const lines = [`已登记 ${accepted.length} 条判据（本次级别 ${level ?? '未定级'}）。`]
      for (const item of accepted) {
        lines.push(`- [${item.state}] ${item.criterion}${item.evidence === '' ? '' : ` ← ${item.evidence.slice(0, 80)}`}`)
      }
      lines.push(`累计：成立 ${summary['成立']} / 不成立 ${summary['不成立']} / 存疑 ${summary['存疑']} / 跳过 ${summary['跳过']}`)
      return { text: lines.join('\n') }
    },
  })
}
