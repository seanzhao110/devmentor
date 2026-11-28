/**
 * `devmentor_retro`: the retrospective (brief §B4) and the local learning record.
 *
 * The structure is validated rather than suggested: the five required segments
 * must be present, and the independence level must be one of the four the brief
 * defines. The *rendering* is a narrative line (一句话 → 一个瞬间 → 一个判断 →
 * 你可能以为 → 重来一次 → 没做完的), because a list of five equal-weight bullets
 * is not something a reader can retell.
 *
 * Recording is separate from the retrospective itself — with `recordsEnabled:
 * false` the retrospective still runs and reports that nothing was written.
 */

import { requireAgentId, optionalString, optionalStringArray, textOutput } from './common.js'
import { INDEPENDENCE_LEVELS, appendRecord, recordsPath, redact } from '../records.js'

/** The five required segments the brief defines, in order. */
export const SEGMENTS = [
  { key: 'principle', label: '本次核心原理' },
  { key: 'decisions', label: '关键设计判断' },
  { key: 'risks', label: '潜在风险' },
  { key: 'transfer', label: '迁移能力' },
  { key: 'mastery', label: '知识掌握情况' },
]

const DESCRIPTION = '生成技术复盘：按叙事线输出（一句话 / 一个瞬间 / 一个判断 / 你可能以为 / 重来一次 / 没做完的），'
  + '并按配置写入本地学习记录。五段结构化字段仍必填（用于记录与检索）。'
  + '「一个瞬间」请引用本次真实发生的事（原话、原输出、文件行），否则等于没写。关闭记录时复盘照常但不落盘，也不联网。'

const PARAMETERS = {
  type: 'object',
  properties: {
    taskName: { type: 'string', description: '任务名称（一句话，用于记录检索）。' },
    principle: { type: 'string', description: '一句话：这次真正难的是什么（不是做了什么）。' },
    decisions: { type: 'string', description: '一个判断：为什么这么选、另一条路的代价。' },
    risks: { type: 'string', description: '没做完的 / 潜在风险：当前方案没解决什么。' },
    transfer: { type: 'string', description: '迁移能力：下次同类问题的排查顺序（nextTime 缺省时用它）。' },
    mastery: { type: 'string', description: '掌握度：只能依据本次会话的实际互动。' },
    moment: { type: 'string', description: '一个瞬间：本次真实发生的一件事，带原话、原输出或文件行号。' },
    misconception: { type: 'string', description: '你可能以为：纠正一个大概率的误解。' },
    nextTime: { type: 'string', description: '重来一次：下次可直接执行的第一步动作。' },
    independence: { type: 'string', enum: INDEPENDENCE_LEVELS, description: '用户在本次任务中的独立程度。' },
    technologies: { type: 'array', items: { type: 'string' }, description: '涉及的技术栈。' },
    coreProblem: { type: 'string', description: '核心问题（一句话）。' },
    solution: { type: 'string', description: '解决方案（一句话）。' },
    understood: { type: 'array', items: { type: 'string' }, description: '用户已理解的知识点。' },
    unclear: { type: 'array', items: { type: 'string' }, description: '尚未理解的知识点。' },
    nextGoal: { type: 'string', description: '下一次训练目标。' },
    questions: { type: 'array', items: { type: 'string' }, description: '本次提出的思考题（如有）。' },
  },
  required: ['taskName', 'principle', 'decisions', 'risks', 'transfer', 'mastery', 'independence'],
}

/**
 * Validate the retrospective structure.
 * @param {Record<string, unknown>} args - tool arguments.
 * @returns {{ errors: string[], taskName: string, segments: Record<string, string>, independence: string }} verdict.
 */
export function validateRetro(args = {}) {
  const errors = []
  const taskName = optionalString(args, 'taskName')
  if (taskName === '') errors.push('缺少 taskName')

  const segments = {}
  for (const segment of SEGMENTS) {
    const value = optionalString(args, segment.key)
    if (value === '') errors.push(`缺少段落「${segment.label}」（${segment.key}）`)
    segments[segment.key] = value
  }

  const independence = optionalString(args, 'independence')
  if (!INDEPENDENCE_LEVELS.includes(independence)) {
    errors.push(`independence 必须是以下之一：${INDEPENDENCE_LEVELS.join(' / ')}`)
  }

  return { errors, taskName, segments, independence }
}

/**
 * Render the retrospective as the narrative line.
 * @param {object} record - the record built by the tool.
 * @returns {string[]} the markdown lines.
 */
export function renderRetro(record) {
  const lines = [`## ${record.taskName}（${record.level ?? '未定级'}｜独立程度：${record.independence}）`, '']
  lines.push(`**一句话**：${record.segments.principle}`)
  lines.push(record.moment === ''
    ? '**一个瞬间**：（未提供 —— 教学规则要求引用本次真实发生的事，这条不写等于没复盘）'
    : `**一个瞬间**：${record.moment}`)
  lines.push(`**一个判断**：${record.segments.decisions}`)
  if (record.misconception !== '') lines.push(`**你可能以为**：${record.misconception}`)
  lines.push(`**重来一次**：${record.nextTime === '' ? record.segments.transfer : record.nextTime}`)
  lines.push(`**没做完的**：${record.segments.risks}`)
  lines.push(`**掌握度**：${record.segments.mastery}`)
  return lines
}

/**
 * Register the retrospective tool.
 * @param {import('@deepseek-ai/cordis').Context} ctx - owning context.
 * @param {{ state: object, config: object, logger: { warn: (message: string) => void } }} deps - plugin deps.
 * @returns {() => void} the disposer.
 */
export function registerRetroTool(ctx, deps) {
  return ctx.tools.register({
    name: 'devmentor_retro',
    description: DESCRIPTION,
    parameters: PARAMETERS,
    output: textOutput(),
    execute(args, exec) {
      const input = args ?? {}
      const { errors, taskName, segments, independence } = validateRetro(input)
      if (errors.length > 0) {
        throw new Error(`devmentor: 复盘被拒绝：${errors.join('；')}`)
      }

      const agentId = requireAgentId(exec)
      const level = deps.state.get(agentId)?.level ?? null

      let redactions = 0
      const clean = (value) => {
        const result = redact(value)
        redactions += result.count
        return result.text
      }
      const cleanList = (list) => list.map((entry) => clean(entry))

      const record = {
        v: 1,
        at: new Date().toISOString(),
        sessionId: agentId,
        level,
        taskName: clean(taskName),
        technologies: cleanList(optionalStringArray(input, 'technologies')),
        coreProblem: clean(optionalString(input, 'coreProblem')),
        solution: clean(optionalString(input, 'solution')),
        independence,
        understood: cleanList(optionalStringArray(input, 'understood')),
        unclear: cleanList(optionalStringArray(input, 'unclear')),
        nextGoal: clean(optionalString(input, 'nextGoal')),
        questions: cleanList(optionalStringArray(input, 'questions')),
        moment: clean(optionalString(input, 'moment')),
        misconception: clean(optionalString(input, 'misconception')),
        nextTime: clean(optionalString(input, 'nextTime')),
        segments: {
          principle: clean(segments.principle),
          decisions: clean(segments.decisions),
          risks: clean(segments.risks),
          transfer: clean(segments.transfer),
          mastery: clean(segments.mastery),
        },
        redactions,
      }

      let storageLine
      if (deps.config.recordsEnabled !== true) {
        storageLine = '学习记录：未写入（recordsEnabled=false；复盘结果只在本次对话里）'
      } else {
        const path = recordsPath(deps.config)
        const result = appendRecord(path, record)
        if (result.ok) {
          storageLine = `学习记录：已写入 ${path}`
        } else {
          deps.logger.warn(`devmentor: 学习记录写入失败：${result.error}`)
          storageLine = `学习记录：写入失败（${result.error}）`
        }
      }

      const lines = renderRetro(record)
      if (record.nextGoal !== '') lines.push('', `**下次训练目标**：${record.nextGoal}`)
      if (record.questions.length > 0) {
        lines.push('', '**思考题**：')
        for (const question of record.questions) lines.push(`- ${question}`)
      }
      lines.push('', storageLine)
      if (redactions > 0) lines.push(`已脱敏 ${redactions} 处疑似凭据（模式匹配，不保证覆盖全部格式）`)

      return { text: lines.join('\n') }
    },
  })
}
