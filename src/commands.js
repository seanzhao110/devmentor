/**
 * `/devmentor` command.
 *
 * The command is the phase-2 settings and recovery surface: this DSH version
 * renders settings forms only for `.volatile()` fields and ships no
 * schema-driven settings page, so the profile config is the default source and
 * this command is the live override and the escape hatch (`off`).
 */

import { TEACHING_LEVELS } from './teaching.js'
import { deleteRecords, readRecords, recordsPath } from './records.js'
import { resolveShellPolicy, setSessionShellPolicy, SHELL_POLICIES } from './shell.js'

const VERSION = '0.2.0'

const USAGE = [
  '/devmentor status                 查看分级、方案、授权、变更单与强制模式',
  '/devmentor level                  查看当前任务级别',
  '/devmentor protocol               输出规范全文（逐字）',
  '/devmentor teaching [level]      查看或切换教学强度（仅当前会话）',
  '/devmentor observe                本会话进入 report 观察模式（只记录，不拦截）',
  '/devmentor observe off            关闭观察模式，恢复 plan 拦截',
  '/devmentor off                    关闭本会话守卫（工程规范仍在提示中）',
  '/devmentor on                     重新启用本会话守卫',
  '/devmentor reset                  清空本会话的分级/方案/授权/变更单/硬停止',
  '/devmentor records                查看最近的学习记录',
  '/devmentor records delete          删除学习记录文件（需你明确执行）',
  `/devmentor shell <${SHELL_POLICIES.join('|')}>   本会话 shell 策略`,
  '/devmentor shell                  查看当前 shell 策略',
]

/**
 * Render the status report.
 * @param {object} deps - plugin state.
 * @param {object} agent - the invoking agent.
 * @returns {string} plain-text report.
 */
function statusText({ config, protocol, teaching, state, observation }, agent) {
  const intensity = teaching.describe(agent)
  const override = intensity.overridden ? `会话覆盖 ${intensity.effective}` : `${intensity.effective}（配置默认）`
  const session = state.get(agent?.id)
  const mode = observation.peek(agent?.id)

  const lines = [
    `DevMentor ${VERSION} — 阶段 P2：write/edit 守卫已启用；shell 未拦截`,
    '',
    `协议：${protocol.source === 'configured' ? protocol.path : '包内 pin 副本'}`
      + ` · sha256 ${protocol.sha256.slice(0, 12)}… · ${protocol.bytes} B · ${protocol.sections.length} 节`
      + (protocol.matchesPinned ? ' · 与 pin 一致' : ' · 与 pin 不一致（已告警）'),
    `强制模式：${mode}（plan=拒绝 | report=只记录 | off=关闭） · 观察期：${observation.isObserving(agent?.id) ? '开（/devmentor observe）' : '关'}`,
    `Shell 策略：${resolveShellPolicy(config, agent?.id)}（off=不拦 | deny-uncovered=只读放行 | deny-all=全需授权）`,
    `教学强度：${override} · 复盘上限 ${config.teachingMaxOutputLines} 行`,
    `学习记录：${config.recordsEnabled ? '开' : '关'} · 双重确认：${config.dualConfirm ? '开' : '关'}`,
  ]

  if (session === undefined) {
    lines.push('本会话：未登记任何任务状态')
  } else {
    lines.push(
      `本会话：${session.level ?? '未定级'} / ${session.phase}`
      + (session.disabled ? '（守卫已关闭）' : '')
      + (session.plan === null ? '' : ` · 方案版本 ${session.plan.hash.slice(0, 8)}`)
      + (session.authorization === null ? ' · 无授权' : ` · 已授权（${session.authorization.planHash.slice(0, 8)}）`)
      + (session.violations === 0 ? '' : ` · 拦截/记录 ${session.violations} 次`),
    )
    if (session.stopReason !== null) lines.push(`硬停止原因：${session.stopReason}`)
    if (session.verifications.length > 0) {
      const counts = { 成立: 0, 不成立: 0, 存疑: 0, 跳过: 0 }
      for (const item of session.verifications) counts[item.state] += 1
      lines.push(`判据：${session.verifications.length} 条（成立 ${counts['成立']} / 不成立 ${counts['不成立']} / 存疑 ${counts['存疑']} / 跳过 ${counts['跳过']}）`)
    }
    if (session.receipt !== null) {
      const status = session.receipt.status
      lines.push(`最近回执：代码已改 ${status.codeChanged ? '✅' : '❌'} / 镜像 ${status.imageBuilt ? '✅' : '❌'} / 部署 ${status.deployed ? '✅' : '❌'} / 验证 ${status.verified ? '✅' : '❌'}`)
    }
    if (session.planApproval !== null) {
      lines.push(`方案卡：${session.planApproval.label}（${session.planApproval.source}，${session.planApproval.at}）`)
    }
    if (session.amendments.length > 0) {
      const applied = session.amendments.filter((entry) => entry.applied === true).length
      lines.push(`范围追加：${session.amendments.length} 次（已生效 ${applied}）`)
    }
  }

  lines.push('')
  lines.push('技能：devmentor-protocol（规范全文）, devmentor-teaching（教学量规）')
  lines.push('查看全文：/devmentor protocol')
  return lines.join('\n')
}

/**
 * Register the `/devmentor` command.
 * @param {import('@deepseek-ai/cordis').Context} ctx - owning context.
 * @param {{
 *   config: object,
 *   protocol: object,
 *   teaching: object,
 *   commands: { register: (definition: object) => () => void },
 *   state: object,
 *   observation: object,
 * }} deps
 * @returns {() => void} the command disposer.
 */
export function registerCommands(ctx, { config, protocol, teaching, commands, state, observation }) {
  return commands.register({
    name: 'devmentor',
    description: 'DevMentor：工程协作协议、授权状态、教学强度与守卫开关',
    input: { hint: 'status | level | protocol | teaching <level> | on | off | reset' },
    handler: (invocation) => {
      const words = invocation.rawInput.trim().split(/\s+/u).filter((word) => word !== '')
      const [command = 'status', argument] = words
      const agent = invocation.agent

      if (command === 'status') {
        return { kind: 'success', text: statusText({ config, protocol, teaching, state, observation }, agent) }
      }

      if (command === 'protocol') {
        return {
          kind: 'success',
          text: `【devmentor-protocol · 逐字全文 · sha256 ${protocol.sha256}】\n\n${protocol.text}`,
        }
      }

      if (command === 'level') {
        const session = state.get(agent?.id)
        if (session === undefined) return { kind: 'success', text: '本会话尚未登记任务级别。' }
        return {
          kind: 'success',
          text: `级别 ${session.level ?? '未定级'}｜阶段 ${session.phase}`
            + (session.plan === null ? '' : `｜方案版本 ${session.plan.hash.slice(0, 8)}`),
        }
      }

      if (command === 'teaching') {
        if (argument === undefined) {
          const report = teaching.describe(agent)
          return {
            kind: 'success',
            text: `教学强度：${report.effective}（${report.overridden ? '会话覆盖' : '配置默认'}）\n可选：${TEACHING_LEVELS.join(' / ')}`,
          }
        }
        const level = argument.toLowerCase()
        if (!TEACHING_LEVELS.includes(level)) {
          return { kind: 'error', text: `未知教学强度 "${argument}"。可选：${TEACHING_LEVELS.join(' / ')}` }
        }
        if (!teaching.setIntensity(agent, level)) {
          return { kind: 'error', text: '当前会话不支持会话级覆盖；请修改 profile 配置中的 teachingIntensity。' }
        }
        return {
          kind: 'success',
          text: level === 'off'
            ? '教学引导已关闭（工程协作规范与守卫仍然生效）。'
            : `教学强度已切换为 ${level}（仅当前会话，不改 profile 配置）。`,
        }
      }

      if (command === 'records') {
        const path = recordsPath(config)
        if (argument === 'delete') {
          const result = deleteRecords(path)
          if (!result.ok) return { kind: 'error', text: `删除学习记录失败：${result.error}` }
          return {
            kind: 'success',
            text: result.existed ? `已删除学习记录文件：${path}` : `没有学习记录文件：${path}`,
          }
        }
        const { records, corrupt, error } = readRecords(path, 10)
        if (error !== undefined) return { kind: 'error', text: `读取学习记录失败：${error}` }

        const lines = [`学习记录：${path}`, `开关：${config.recordsEnabled ? '开' : '关'}`]
        if (records.length === 0) {
          lines.push('暂无记录。')
        } else {
          lines.push(`最近 ${records.length} 条${corrupt === 0 ? '' : `（另有 ${corrupt} 行损坏已跳过）`}：`)
          records.forEach((record, index) => {
            const at = typeof record.at === 'string' ? record.at.slice(0, 16).replace('T', ' ') : '?'
            const goal = typeof record.nextGoal === 'string' && record.nextGoal !== '' ? `｜目标：${record.nextGoal}` : ''
            lines.push(`${index + 1}. ${at}｜${record.taskName ?? '未命名'}｜${record.independence ?? '?'}${goal}`)
          })
        }
        return { kind: 'success', text: lines.join('\n') }
      }

      if (command === 'shell') {
        if (argument === undefined) {
          return {
            kind: 'success',
            text: `Shell 策略：${resolveShellPolicy(config, agent?.id)}\n可选：${SHELL_POLICIES.join(' / ')}`,
          }
        }
        const policy = argument.toLowerCase()
        if (!SHELL_POLICIES.includes(policy)) {
          return { kind: 'error', text: `未知 shell 策略 "${argument}"。可选：${SHELL_POLICIES.join(' / ')}` }
        }
        if (typeof agent?.id !== 'string' || !setSessionShellPolicy(agent.id, policy)) {
          return { kind: 'error', text: '缺少会话标识，无法切换 shell 策略。' }
        }
        return {
          kind: 'success',
          text: policy === 'off'
            ? '本会话 shell 策略已设为 off：shell 命令不再拦截（write/edit 仍然拦）。'
            : `本会话 shell 策略已设为 ${policy}（仅当前会话，不改 profile 配置）。`,
        }
      }

      if (command === 'observe') {
        if (typeof agent?.id !== 'string') return { kind: 'error', text: '缺少会话标识，无法切换观察模式。' }
        if (argument === 'off') {
          observation.disable(agent.id)
          return { kind: 'success', text: '观察模式已关闭：本会话恢复 plan 拦截。' }
        }
        observation.enable(agent.id)
        return {
          kind: 'success',
          text: '本会话进入 report 观察模式：write/edit 只记录不拦截，用 /devmentor status 查看计数；关闭用 /devmentor observe off。',
        }
      }

      if (command === 'off') {
        if (typeof agent?.id !== 'string') return { kind: 'error', text: '缺少会话标识，无法关闭守卫。' }
        state.setDisabled(agent.id, true)
        return {
          kind: 'success',
          text: '本会话守卫已关闭：write/edit 将直接执行。工程协作规范仍在系统提示中；重新开启用 /devmentor on。',
        }
      }

      if (command === 'on') {
        if (typeof agent?.id !== 'string') return { kind: 'error', text: '缺少会话标识，无法启用守卫。' }
        state.setDisabled(agent.id, false)
        return { kind: 'success', text: '本会话守卫已启用：write/edit 恢复按方案与授权判定。' }
      }

      if (command === 'reset') {
        if (typeof agent?.id !== 'string') return { kind: 'error', text: '缺少会话标识，无法重置。' }
        state.reset(agent.id)
        return { kind: 'success', text: '已清空本会话的分级、方案、授权、变更单与硬停止状态。' }
      }

      if (command === 'help') {
        return { kind: 'success', text: USAGE.join('\n') }
      }

      return { kind: 'error', text: `未知子命令 "${command}"。\n${USAGE.join('\n')}` }
    },
  })
}
