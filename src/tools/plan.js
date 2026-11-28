/**
 * `devmentor_plan`: register task level and plan (protocol §2 and §3).
 *
 * Registering a plan never authorizes anything. It moves the session into
 * `awaiting` (L3+), `notified` (L1/L2) or leaves it at `idle` (L0), and a new
 * plan version always revokes the previous authorization.
 *
 * When cards are enabled and the plan is waiting for authorization, the native
 * plan-review card is offered right here. Approving it records a confirmation;
 * it only authorizes when `buttonAuthorizes` is on, because protocol §4 still
 * asks for the two phrases in one user message.
 */

import { optionalString, optionalStringArray, requireAgentId, requireString, textOutput } from './common.js'

const LEVELS = ['L0', 'L1', 'L2', 'L3', 'L4', 'L5']

const DESCRIPTION = '登记任务分级与方案（工程协作协议 §2/§3）。任何会改动仓库或运行环境的任务，开始前先调用本工具；'
  + '登记后 L3 及以上进入「等待授权」，只有用户在同一条消息里同时给出「方案通过/批准」与「可以写代码/开始实现」才会解锁写入'
  + '（若管理员开启 buttonAuthorizes，则卡片上的“批准”也构成授权）。'
  + 'L1/L2 只报备，但仍会限定可改动文件；L0 不建立方案。改方案即失效旧授权.'

const PARAMETERS = {
  type: 'object',
  properties: {
    level: {
      type: 'string',
      enum: LEVELS,
      description: 'L0 只读分析 | L1 注释/文档 | L2 行为不变整理 | L3 行为变更 | L4 跨模块/配置/DB/部署/权限 | L5 不可逆',
    },
    summary: { type: 'string', description: '一句话说明这次要做什么、为什么。' },
    notDoing: { type: 'string', description: '明确不做什么（协议 §3 需求边界）。' },
    files: {
      type: 'array',
      items: { type: 'string' },
      description: '将改动的文件，按你将要写入的路径原样登记；L1 及以上必填。目录授权以 / 结尾。',
    },
    evidence: { type: 'array', items: { type: 'string' }, description: '现状证据，每条标注 [实测]/[代码]/[推断]/[待核实]。' },
    verification: { type: 'array', items: { type: 'string' }, description: '验证用例与判据，写成「看到 X ⇒ 结论 A；看到 Y ⇒ 结论 B」。' },
    risks: { type: 'array', items: { type: 'string' }, description: '风险与缓解。' },
    rollback: { type: 'string', description: '回滚方式。' },
    questions: { type: 'array', items: { type: 'string' }, description: '待确认问题，最多 3 个（协议 §3）。' },
  },
  required: ['level', 'summary'],
}

/**
 * Turn one card outcome into the line appended to the tool result.
 * @param {{ outcome: string, label?: string | null, reason?: string }} result - card outcome.
 * @param {{ state: object, config: object }} deps - plugin deps.
 * @param {string} agentId - session id.
 * @returns {string} a user-readable line.
 */
function describePlanCard(result, deps, agentId) {
  if (result.outcome === 'approved') {
    deps.state.recordPlanApproval(agentId, { label: result.label ?? '批准' })
    if (deps.config.buttonAuthorizes === true) {
      deps.state.authorize(agentId, { text: 'card:plan-approval', source: 'button' })
      return '卡片：用户已批准（buttonAuthorizes=true）→ 授权已生效，可以开始按文件范围改动。'
    }
    return '卡片：用户已批准（仅记录确认）。协议 §4 仍要求文本授权：请在一条消息里同时给出「方案通过 / 批准」与「可以写代码 / 开始实现」。'
  }
  if (result.outcome === 'rejected') {
    return '卡片：用户拒绝了方案或请求修改。等待其说明要改什么；状态仍是等待授权。'
  }
  if (result.outcome === 'timeout') {
    return '卡片：等待超时，流程继续；卡片仍留在输入框上方，稍后作答同样有效。'
  }
  return `卡片：无法弹出（${result.reason ?? '未知原因'}）。请让用户用文本授权。`
}

/**
 * Register the plan tool.
 * @param {import('@deepseek-ai/cordis').Context} ctx - owning context.
 * @param {{ state: object, config: object, cards?: object }} deps - plugin state and card requester.
 * @returns {() => void} the disposer.
 */
export function registerPlanTool(ctx, deps) {
  return ctx.tools.register({
    name: 'devmentor_plan',
    description: DESCRIPTION,
    parameters: PARAMETERS,
    output: textOutput(),
    async execute(args, exec) {
      const input = args ?? {}
      const level = requireString(input, 'level').toUpperCase()
      if (!LEVELS.includes(level)) throw new Error(`devmentor: 未知任务级别 ${level}`)
      const summary = requireString(input, 'summary')
      const files = optionalStringArray(input, 'files')
      const questions = optionalStringArray(input, 'questions')
      if (questions.length > 3) throw new Error('devmentor: 待确认问题不得超过 3 个（协议 §3）')
      if (files.length === 0 && level !== 'L0') throw new Error(`devmentor: ${level} 方案必须列出将改动的文件（files）`)

      const agentId = requireAgentId(exec)
      const { plan, state } = deps.state.recordPlan(agentId, {
        level,
        summary,
        notDoing: optionalString(input, 'notDoing'),
        files,
        evidence: optionalStringArray(input, 'evidence'),
        verification: optionalStringArray(input, 'verification'),
        risks: optionalStringArray(input, 'risks'),
        rollback: optionalString(input, 'rollback'),
        questions,
      })

      const lines = [`已登记 ${level} 方案（版本 ${plan.hash.slice(0, 8)}）。`]
      if (level === 'L0') {
        lines.push('L0 只读分析：不建立授权，也不允许任何写入。')
      } else if (level === 'L1' || level === 'L2') {
        lines.push(`已报备（notified）：可在登记文件内改动 → ${plan.files.join(', ')}`)
      } else {
        lines.push('状态：等待授权。需要用户在同一条消息里同时给出「方案通过/批准」与「可以写代码/开始实现」。')
        lines.push(`授权将覆盖：${plan.files.join(', ')}`)
        if (level === 'L4' || level === 'L5') lines.push(`${level} 还需要 devmentor_ticket 环境变更单；L5 另需二次确认。`)
      }
      if (state.authorization === null && level !== 'L0') lines.push('注意：旧的授权已失效（方案版本变化）。')

      if (state.phase === 'awaiting' && deps.cards?.enabled?.() === true) {
        const result = await deps.cards.askPlanApproval(exec.agent, exec, plan)
        lines.push(describePlanCard(result, deps, agentId))
      }

      return { text: lines.join('\n') }
    },
  })
}
