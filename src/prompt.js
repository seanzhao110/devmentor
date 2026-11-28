/**
 * Prompt contributions.
 *
 * Two sections are registered in the host plane:
 * - the collaboration core at order 550, between the plan policy (500) and the
 *   first tool guidance (1000), so the constraints are visible before any
 *   mutating tool description;
 * - the teaching guidance at order 560, which is omitted entirely at `off`.
 *
 * The core section quotes the protocol verbatim. It is an excerpt of the same
 * source the `devmentor-protocol` skill serves in full, never a rewrite. Its
 * closing reminder states the capability boundary in behaviour terms — not a
 * version number, because a version number goes stale the next time the plugin
 * grows.
 */

/** Protocol sections quoted verbatim in the system prompt. */
const CORE_SECTIONS = [1, 2, 4, 5, 7, 10]

/** Section names, kept stable so a reload replaces rather than duplicates. */
export const CORE_SECTION_NAME = 'devmentor:collaboration-core'
export const TEACHING_SECTION_NAME = 'devmentor:teaching'
export const CORE_SECTION_ORDER = 550
export const TEACHING_SECTION_ORDER = 560

/**
 * Build the system-prompt core from the protocol's own sections.
 * @param {{ sections: Array<{ number: number, title: string, text: string }>, sha256: string, source: string, path: string }} protocol - loaded protocol.
 * @returns {string} the section text.
 */
export function buildCoreText(protocol) {
  const quoted = CORE_SECTIONS
    .map((number) => protocol.sections.find((section) => section.number === number))
    .filter((section) => section !== undefined)
    .map((section) => section.text)
    .join('\n\n')

  return [
    '<devmentor_protocol>',
    `以下条款摘自《代码协作协议（精简版）》原文（来源 ${protocol.source}，SHA-256 ${protocol.sha256.slice(0, 12)}…），措辞未改写。`,
    '完整规范、模板与全部条目用 skill 工具加载 `devmentor-protocol`；本段只是让红线在未加载技能时也可见。',
    '',
    quoted,
    '',
    '执行提醒（对上述原文的引用提示，不构成新规则）：',
    '- 改动仓库或运行环境前先按 §2 定级；L3 及以上先按 §3 出方案。',
    '- 方案登记后若弹出方案审批卡，用户点「批准」即等同 §4 授权；文本双条件仍然有效。',
    '- 出现 §5 硬停止条件时立即停止并上报，不得自行调整方案。',
    '- 本插件对 `write`/`edit` 与 shell 命令有工具层拦截（shell 为启发式）；MCP 工具与 PTC 内层调用不在守卫范围 —— 不要把未覆盖的部分声称为已阻止。',
    '</devmentor_protocol>',
  ].join('\n')
}

const SHARED_TEACHING = [
  '- 教学不得增加无关代码、注释、步骤或工具调用；交付速度优先。',
  '- 只解释本次任务里真实出现的代码、日志和取舍，不重复教科书概念。',
  '- 区分事实与推断：推断必须标注，不得写成已验证结论。',
  '- 不得把“我做了什么”写成“你学会了什么”；掌握情况只能依据本次互动的证据。',
]

const LEVEL_TEXT = {
  light: [
    '## 教学强度：轻量',
    '- 复盘只给两块：**一句话**（这次真正难的是什么）+ **一个瞬间**（本次真实发生的一件事，带原话或原输出）。',
    '- 不主动提问，不写并列条目。',
  ],
  standard: [
    '## 教学强度：适中',
    '- 复盘用叙事线，顺序固定：**一句话 → 一个瞬间 → 一个判断 → 你可能以为 → 重来一次 → 没做完的**。',
    '- 「一个瞬间」必须引用本次真实发生的东西（原话、原输出、具体文件与行号），不许写抽象结论。',
    '- 「重来一次」只写下次可直接执行的第一步，不写感想。',
    '- 禁用空词：合理、必要、需要注意、建议关注 —— 换成具体做了什么。',
    '- L3 及以上任务开始时，用不超过 4 行说明：涉及模块、关键风险、这次最该看懂什么。',
    '- 复杂任务可用 1–2 个判断题；答错先给提示，仍答不出再解释。普通 CRUD 不提问。',
    '- 用户说明紧急时，先交付，复盘压缩成「一句话 + 重来一次」。',
  ],
  deep: [
    '## 教学强度：深入',
    '- 复盘在适中六块之外，再加**备选方案对比**（每条给代价）与一处**面试式追问**。',
    '- 「一个瞬间」要还原当时的两条路：走了哪条、另一条具体会付出什么。',
    '- 给一个可迁移到下次同类任务的练习，并指明触发条件。',
    '- 仍受长度上限约束，不写成长篇教程。',
  ],
}

/**
 * Build the teaching section for one intensity.
 * @param {'off'|'light'|'standard'|'deep'} intensity - effective intensity.
 * @param {number} maxOutputLines - cap for the retrospective.
 * @returns {string} the section text, or an empty string at `off`.
 */
export function buildTeachingText(intensity, maxOutputLines) {
  if (intensity === 'off') return ''
  const level = LEVEL_TEXT[intensity] ?? LEVEL_TEXT.standard
  return [
    '<devmentor_teaching>',
    '本插件同时承担技术引导职责：在不拖慢交付的前提下，解释重要决策并帮助用户建立独立判断。',
    ...level,
    `- 复盘与引导总输出不超过 ${maxOutputLines} 行；超出时优先保留「一个瞬间」与「重来一次」。`,
    ...SHARED_TEACHING,
    '</devmentor_teaching>',
  ].join('\n')
}

/**
 * Register both prompt sections on the calling context.
 * @param {import('@deepseek-ai/cordis').Context} ctx - owning context.
 * @param {{ config: { teachingMaxOutputLines: number }, protocol: Parameters<typeof buildCoreText>[0], teaching: { intensityFor: (scope?: object) => string } }} deps
 * @returns {() => void} the combined disposer.
 */
export function registerPrompt(ctx, { config, protocol, teaching }) {
  const core = ctx.systemPrompt.section({
    name: CORE_SECTION_NAME,
    order: CORE_SECTION_ORDER,
    text: buildCoreText(protocol),
  })

  const guidance = ctx.systemPrompt.section({
    name: TEACHING_SECTION_NAME,
    order: TEACHING_SECTION_ORDER,
    text: (context = {}) => buildTeachingText(teaching.intensityFor(context.scope), config.teachingMaxOutputLines),
  })

  return () => {
    guidance()
    core()
  }
}
