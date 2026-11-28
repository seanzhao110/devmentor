/**
 * `devmentor_stop`: hard stop (protocol §5).
 *
 * Once stopped, every classified mutation is denied until the user resets the
 * session with `/devmentor reset`. This exists because the protocol forbids
 * "fixing it quietly" when an assumption is invalidated.
 */

import { optionalString, requireAgentId, requireString, textOutput } from './common.js'

const DESCRIPTION = '触发硬停止（协议 §5）：假设被推翻、出现副作用、验证不符预期、需要方案外文件或新依赖时调用。'
  + '调用后本会话的 write/edit 全部被拒绝，直到用户执行 /devmentor reset。附带：现象、证据、影响、假设错在哪、备选 A/B。'

const PARAMETERS = {
  type: 'object',
  properties: {
    reason: { type: 'string', description: '为什么停止（现象 + 假设错在哪）。' },
    evidence: { type: 'string', description: '证据：日志、输出、文件位置。' },
    impact: { type: 'string', description: '影响范围。' },
  },
  required: ['reason'],
}

/**
 * Register the stop tool.
 * @param {import('@deepseek-ai/cordis').Context} ctx - owning context.
 * @param {{ state: object }} deps - plugin state.
 * @returns {() => void} the disposer.
 */
export function registerStopTool(ctx, deps) {
  return ctx.tools.register({
    name: 'devmentor_stop',
    description: DESCRIPTION,
    parameters: PARAMETERS,
    output: textOutput(),
    execute(args, exec) {
      const input = args ?? {}
      const agentId = requireAgentId(exec)
      const reason = requireString(input, 'reason')
      deps.state.stop(agentId, reason)
      const lines = ['已进入硬停止：本会话的 write/edit 全部被拒绝。']
      lines.push(`原因：${reason}`)
      const evidence = optionalString(input, 'evidence')
      if (evidence !== '') lines.push(`证据：${evidence}`)
      lines.push('下一步：向用户上报「现象 · 证据 · 影响 · 假设错在哪 · 备选 A/B · 需决策什么」，由用户决定是否 /devmentor reset。')
      return { text: lines.join('\n') }
    },
  })
}
