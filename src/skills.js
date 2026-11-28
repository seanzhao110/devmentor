/**
 * Runtime skill registration.
 *
 * `devmentor-protocol` carries the user's protocol verbatim: the registry hands
 * the body to the model unchanged, so no frontmatter, wrapper text or summary is
 * inserted. `devmentor-teaching` carries the mentoring rubric and is explicitly
 * non-normative — no collaboration rule lives there.
 *
 * Both are runtime skills (rank-independent, host layer), so every agent preset
 * and every session sees the same catalog entry, and disposing them removes the
 * entry at once.
 */

import { fileURLToPath } from 'node:url'

/** Directory holding reference resources shipped with the bundle. */
const REFERENCES_DIR = fileURLToPath(new URL('../assets/references/', import.meta.url))

const PROTOCOL_DESCRIPTION = '工程协作协议（L0–L5 分级、方案与授权、变更范围、硬停止、验证判据、变更单、回执）。任何会改动仓库或运行环境的任务开始前先加载本技能；与口头要求冲突时以本协议为准。'

const PROTOCOL_WHEN_TO_USE = '开发、修复、重构、部署、改库、依赖安装、权限或配置变更，以及任何会写入文件或执行命令的任务。'

const TEACHING_DESCRIPTION = '技术引导与复盘量规（非规范）：复盘叙事线、决策解释、思考题与迁移训练的分级标准。用于任务收尾，不参与权限判定。'

const TEACHING_CONTENT = `# DevMentor 教学量规（v0.2）

本量规只约束"怎么讲"，不约束"能不能改"。规则强度、授权与验证一律以 \`devmentor-protocol\` 为准；两者冲突时以协议为准。

## 1 复盘形状：叙事线，不是条目清单

固定六块，顺序不变：

1. **一句话** —— 这次真正难的是什么（不是"做了什么"）。
2. **一个瞬间** —— 复述本次最险或最关键的那一刻，带原话、原输出或文件行号。
3. **一个判断** —— 为什么这么选；另一条路具体要付出什么代价。
4. **你可能以为** —— 纠正一个大概率的误解（我做了什么 ≠ 你以为我做了什么）。
5. **重来一次** —— 下次遇到同类问题，第一步具体做什么。
6. **没做完的** —— 哪些事是我替你做的决定，或还没验证。

为什么不用五条并列结论：并列的条目等长等重，读者无法判断哪条最重要；叙事有线，能被复述，也能被证伪。

## 2 硬规则

- **「一个瞬间」没有具体引文 = 复盘不成立**，重写，不要用"当时发现了一个问题"这类概括。
- 禁用空词：合理、必要、需要注意、建议关注 —— 换成具体做了什么、看到了什么。
- 「重来一次」必须是可执行动作（"先查 X，再排除 Y"），不是感想。
- 不得把"我做了什么"写成"你学会了什么"；掌握情况只能依据本次互动的证据。
- 总长度不超过配置的 \`teachingMaxOutputLines\`；超出时优先保留第 2 块与第 5 块。
- 用户说紧急时，只保留「一句话 + 重来一次」。

## 3 什么时候讲

| 时机 | 内容 | 上限 |
|---|---|---|
| 任务开始（L3+） | 涉及模块、关键风险、这次最该看懂什么 | 4 行 |
| 方案阶段 | 为什么这样设计、被否决的备选、代价与局限 | 每决策 3 行 |
| 实现阶段 | 只解释非显然的写法与取舍 | 不单独成段 |
| 任务收尾 | 上面六块叙事线 | 见 §2 |

L0–L2 默认不展开，除非用户要求。

## 4 思考题

- 只对并发、数据库、网络、架构、跨模块集成这类任务提 1–2 个。
- 优先考判断（"这里为什么不能直接重试"），不考背诵（"什么是幂等"）。
- 答错先给提示，仍答不出再解释，最后给一句可迁移的检查清单。
- 普通 CRUD、简单配置不提问。

## 5 禁止项

- 不为教学增加代码、注释、步骤或工具调用。
- 不把推断写成已验证结论。
- 不用教学替代授权、验证或回执。
- 不复述用户已掌握的内容，不堆砌术语。

## 6 参考资料

- \`plan-template.md\`：方案必备字段与证据分级写法。
- \`receipt-template.md\`：回执与四态状态。
- \`verify-worksheet.md\`：判据成对写法与四态句式。
`

/**
 * Register the two runtime skills.
 * @param {import('@deepseek-ai/cordis').Context} ctx - owning context.
 * @param {{ protocol: { text: string, sha256: string, bytes: number, source: string, sections: unknown[] } }} deps
 * @returns {() => void} the combined disposer.
 */
export function registerSkills(ctx, { protocol }) {
  const collaboration = ctx.skills.register({
    name: 'devmentor-protocol',
    description: PROTOCOL_DESCRIPTION,
    whenToUse: PROTOCOL_WHEN_TO_USE,
    content: protocol.text,
    provider: 'devmentor',
    source: 'runtime',
    invocation: { modelInvocable: true, userInvocable: true },
    resourceBase: { kind: 'directory', path: REFERENCES_DIR },
    metadata: {
      kind: 'engineering-collaboration-protocol',
      version: '0.3.0',
      sha256: protocol.sha256,
      bytes: protocol.bytes,
      source: protocol.source,
      sections: protocol.sections.length,
    },
  })

  const teaching = ctx.skills.register({
    name: 'devmentor-teaching',
    description: TEACHING_DESCRIPTION,
    content: TEACHING_CONTENT,
    provider: 'devmentor',
    source: 'runtime',
    invocation: { modelInvocable: true, userInvocable: true },
    resourceBase: { kind: 'directory', path: REFERENCES_DIR },
    metadata: { kind: 'teaching-rubric', version: '0.2.0' },
  })

  ctx.logger.info(
    `devmentor: registered skills devmentor-protocol (${protocol.bytes} B) and devmentor-teaching`,
  )

  return () => {
    teaching()
    collaboration()
  }
}
