/**
 * `devmentor_ticket`: environment change ticket for L4/L5 (protocol §8).
 *
 * The ticket is a record, not an executor: it captures target, command, impact
 * and rollback so the guard can require it before an L4/L5 change. After it is
 * recorded, a confirmation card is offered; approving it counts as the
 * confirmation only when `buttonAuthorizes` is on, because L5 keeps a second,
 * user-driven step under the current protocol.
 */

import { optionalString, requireAgentId, requireString, textOutput } from './common.js'

const DESCRIPTION = '登记环境变更单（协议 §8，适用 L4/L5）。字段：目标、命令、影响范围、耗时、回滚命令、回滚后验证。'
  + 'L4/L5 没有变更单时，文件写入与 shell 变更会被拒绝。'
  + '登记后会弹出确认卡：默认（buttonAuthorizes: true）下确认即生效，L5 也一并确认；设为 false 时只是记录“用户已确认”，L5 仍需文本二次确认。'

const PARAMETERS = {
  type: 'object',
  properties: {
    target: { type: 'string', description: '变更对象（服务 / 主机 / 数据库 / 容器）。' },
    command: { type: 'string', description: '将执行的命令。' },
    impact: { type: 'string', description: '影响范围：谁中断、多久。' },
    duration: { type: 'string', description: '预计耗时。' },
    rollback: { type: 'string', description: '回滚命令。' },
    rollbackVerify: { type: 'string', description: '回滚后如何验证。' },
  },
  required: ['target', 'command', 'impact', 'rollback'],
}

/**
 * Register the ticket tool.
 * @param {import('@deepseek-ai/cordis').Context} ctx - owning context.
 * @param {{ state: object, config: object, cards?: object }} deps - plugin state and card requester.
 * @returns {() => void} the disposer.
 */
export function registerTicketTool(ctx, deps) {
  return ctx.tools.register({
    name: 'devmentor_ticket',
    description: DESCRIPTION,
    parameters: PARAMETERS,
    output: textOutput(),
    async execute(args, exec) {
      const input = args ?? {}
      const agentId = requireAgentId(exec)
      const ticket = deps.state.addTicket(agentId, {
        target: requireString(input, 'target'),
        command: requireString(input, 'command'),
        impact: requireString(input, 'impact'),
        duration: optionalString(input, 'duration'),
        rollback: requireString(input, 'rollback'),
        rollbackVerify: optionalString(input, 'rollbackVerify'),
      })

      const lines = [`已登记环境变更单 ${ticket.id}（${ticket.level}，方案版本 ${ticket.planHash.slice(0, 8)}）。`]
      lines.push(`目标：${ticket.target}｜影响：${ticket.impact}｜回滚：${ticket.rollback}`)

      if (deps.cards?.enabled?.() === true) {
        const result = await deps.cards.askTicketConfirmation(exec.agent, exec, ticket)
        if (result.outcome === 'approved') {
          const confirmed = deps.state.confirmTicketByCard(agentId, ticket.id, {
            label: result.label ?? '批准',
            authorizes: deps.config.buttonAuthorizes === true,
          })
          lines.push(confirmed
            ? '卡片：用户已确认，可执行。'
            : '卡片：用户已确认，但 L5 仍需要在消息里再确认一次（协议 §2）。')
        } else if (result.outcome === 'rejected') {
          lines.push('卡片：用户取消了确认；变更单已登记但未确认，执行仍会被拒绝。')
        } else if (result.outcome === 'timeout') {
          lines.push('卡片：等待超时；卡片仍在输入框上方，稍后确认同样有效。')
        } else {
          lines.push(`卡片：无法弹出（${result.reason ?? '未知原因'}）；请让用户用文本确认。`)
        }
      } else if (ticket.level === 'L5') {
        lines.push('L5 仍需二次确认：请用户在你登记后再明确确认，确认前写入仍被拒绝。')
      }

      return { text: lines.join('\n') }
    },
  })
}
