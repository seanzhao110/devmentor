/**
 * `devmentor_status`: the model-readable state summary.
 *
 * It reports what the guard will actually do, which mode the session is in, and
 * what is still missing before a write can proceed. It never claims enforcement
 * the plugin does not have.
 */

import { requireAgentId, textOutput } from './common.js'
import { recordsPath } from '../records.js'
import { resolveShellPolicy } from '../shell.js'

const DESCRIPTION = '读取当前会话的协作状态：分级、方案版本、授权、变更单、硬停止、强制模式与教学强度。'
  + '在动手改动前用它确认“现在能不能写”，不要凭记忆判断是否已获授权。'

const PARAMETERS = { type: 'object', properties: {} }

/**
 * Register the status tool.
 * @param {import('@deepseek-ai/cordis').Context} ctx - owning context.
 * @param {{ state: object, observation: object, config: object, teaching: object }} deps - plugin state.
 * @returns {() => void} the disposer.
 */
export function registerStatusTool(ctx, deps) {
  return ctx.tools.register({
    name: 'devmentor_status',
    description: DESCRIPTION,
    parameters: PARAMETERS,
    output: textOutput(),
    execute(_args, exec) {
      const agentId = requireAgentId(exec)
      const state = deps.state.get(agentId)
      const mode = deps.observation.peek(agentId)
      const intensity = deps.teaching.describe(exec.agent)

      const lines = ['DevMentor 状态']
      lines.push(`强制模式：${mode}（plan=拒绝未授权写入 | report=只记录 | off=关闭）`)
      lines.push(`教学强度：${intensity.effective}${intensity.overridden ? '（会话覆盖）' : '（配置默认）'}`)
      lines.push(`学习记录：${deps.config.recordsEnabled ? `开（${recordsPath(deps.config)}）` : '关'}`)
      lines.push(`Shell 策略：${resolveShellPolicy(deps.config, agentId)}（off / deny-uncovered / deny-all）`)

      if (state === undefined) {
        lines.push('分级：未登记｜方案：无｜授权：无')
        lines.push('判定：现在写 write/edit 会被拒绝（先调用 devmentor_plan）。')
        return { text: lines.join('\n') }
      }

      lines.push(`分级：${state.level ?? '未登记'}｜阶段：${state.phase}${state.disabled ? '（本会话已关闭守卫）' : ''}`)
      if (state.plan !== null) {
        lines.push(`方案：版本 ${state.plan.hash.slice(0, 8)}｜文件 ${state.plan.files.join(', ')}`)
      }
      if (state.authorization !== null) {
        const source = state.authorization.source === 'button' ? '卡片' : '文本双条件'
        lines.push(`授权：已授权（版本 ${state.authorization.planHash.slice(0, 8)}，于 ${state.authorization.at}，来源 ${source}）`)
      } else {
        lines.push('授权：无')
      }
      if (state.tickets.length > 0) {
        const ticket = state.tickets[state.tickets.length - 1]
        lines.push(`变更单：${ticket.id} ${ticket.level}｜二次确认：${ticket.confirmedAt === null ? '未确认' : ticket.confirmedAt}`)
      }
      if (state.planApproval !== null) {
        lines.push(`方案卡：${state.planApproval.label}（${state.planApproval.source}，${state.planApproval.at}）`)
      }
      if (state.amendments.length > 0) {
        const applied = state.amendments.filter((entry) => entry.applied === true).length
        lines.push(`范围追加：${state.amendments.length} 次（已生效 ${applied}）`)
      }
      if (state.stopReason !== null) lines.push(`硬停止原因：${state.stopReason}`)
      if (state.verifications.length > 0) {
        const counts = { 成立: 0, 不成立: 0, 存疑: 0, 跳过: 0 }
        for (const item of state.verifications) counts[item.state] += 1
        lines.push(`判据：${state.verifications.length} 条（成立 ${counts['成立']} / 不成立 ${counts['不成立']} / 存疑 ${counts['存疑']} / 跳过 ${counts['跳过']}）`)
      }
      if (state.receipt !== null) {
        const status = state.receipt.status
        lines.push(`最近回执：代码已改 ${status.codeChanged ? '✅' : '❌'} / 镜像 ${status.imageBuilt ? '✅' : '❌'} / 部署 ${status.deployed ? '✅' : '❌'} / 验证 ${status.verified ? '✅' : '❌'}`)
      }
      if (state.violations > 0) lines.push(`拦截/记录次数：${state.violations}｜最近一次：${state.lastRejection ?? '—'}`)
      lines.push(`判定：${verdict(state, deps.state.ticketLevels)}`)
      return { text: lines.join('\n') }
    },
  })
}

/**
 * One-line verdict for the current state.
 * @param {object} state - session state.
 * @param {string[]} ticketLevels - levels requiring a ticket.
 * @returns {string} plain-language verdict.
 */
function verdict(state, ticketLevels) {
  if (state.disabled) return '本会话守卫已关闭，write/edit 将直接执行。'
  if (state.phase === 'stop') return '硬停止中：write/edit 一律拒绝，等待用户 /devmentor reset。'
  if (state.phase === 'idle') return '未出方案：write/edit 会被拒绝。'
  if (state.phase === 'awaiting') return '等待授权：write/edit 会被拒绝，直到用户给出双条件授权。'
  if (state.phase === 'notified') return '已报备：只能改登记文件，其余拒绝。'
  if (state.phase === 'authorized') {
    if (state.level !== null && ticketLevels.includes(state.level)) {
      const ticket = state.tickets.find((entry) => entry.planHash === state.plan?.hash)
      if (ticket === undefined) return '已授权但缺环境变更单：write/edit 仍被拒绝。'
      if (state.level === 'L5' && ticket.confirmedAt === null) return '已授权、已登记变更单，等待二次确认。'
    }
    return '已授权：可在登记文件范围内写入。'
  }
  return `未知阶段 ${state.phase}。`
}
