/**
 * `devmentor_receipt`: build the protocol §9 delivery receipt.
 *
 * The changed-file list and its line counts come from the Session's own
 * `workspace/changes` summary when one was recorded, so a receipt cannot quietly
 * invent `+6/-0`. When the summary is unavailable the receipt says so and marks
 * a model-supplied list as self-reported. The four delivery states are
 * validated: "verified" needs a passing criterion with evidence, and each
 * further state needs its own evidence.
 */

import { optionalString, optionalStringArray, requireAgentId, textOutput } from './common.js'
import { summarizeVerifications } from './verify.js'

const DESCRIPTION = '生成交付回执（协议 §9）。改动行数取自本会话的真实 workspace diff；声明「已验证」需要先登记成立且有证据的判据，'
  + '「已部署」「镜像已构建」各自需要证据。未到「已部署」只能表述为「代码已改，未生效」。'

const PARAMETERS = {
  type: 'object',
  properties: {
    codeChanged: { type: 'boolean', description: '代码已改（本地）。' },
    imageBuilt: { type: 'boolean', description: '镜像已构建（docker images 可见）。' },
    deployed: { type: 'boolean', description: '已部署（运行实例内可见）。' },
    verified: { type: 'boolean', description: '已验证（有输出支撑判据）。' },
    imageEvidence: { type: 'string', description: '声明镜像已构建时的证据。' },
    deployEvidence: { type: 'string', description: '声明已部署时的证据（容器内文件 / 进程 / HTTP 响应）。' },
    verifyEvidence: { type: 'string', description: '验证结论的补充说明（可选）。' },
    untouched: { type: 'array', items: { type: 'string' }, description: '未动但相关的文件及原因。' },
    changed: { type: 'array', items: { type: 'string' }, description: '仅在未获取 diff 时使用：模型自述的改动列表。' },
    residual: { type: 'string', description: '残留问题与已知限制。' },
    rollback: { type: 'string', description: '回滚方式。' },
    note: { type: 'string', description: '其他需要写进回执的说明。' },
  },
  required: ['codeChanged'],
}

const mark = (value) => (value === true ? '✅' : '❌')

/**
 * Build the receipt text and its validation errors.
 * @param {Record<string, unknown>} input - tool arguments.
 * @param {{ level?: string | null, verifications?: readonly object[], diff?: object | null }} context - session facts.
 * @returns {{ text: string, errors: string[] }} the receipt and any refusal reasons.
 */
export function buildReceipt(input = {}, context = {}) {
  const errors = []
  const codeChanged = input?.codeChanged === true
  const imageBuilt = input?.imageBuilt === true
  const deployed = input?.deployed === true
  const verified = input?.verified === true
  const verifications = Array.isArray(context.verifications) ? context.verifications : []
  const summary = summarizeVerifications(verifications)

  if (verified) {
    const passing = verifications.some(
      (item) => item?.state === '成立' && typeof item.evidence === 'string' && item.evidence.trim() !== '',
    )
    if (!passing) {
      errors.push('声明「已验证」需要至少一条状态为「成立」且带证据的判据；请先调用 devmentor_verify 登记')
    }
  }
  if (deployed && optionalString(input, 'deployEvidence') === '') {
    errors.push('声明「已部署」需要 deployEvidence（运行实例内的实际输出，不能只看源码）')
  }
  if (imageBuilt && optionalString(input, 'imageEvidence') === '') {
    errors.push('声明「镜像已构建」需要 imageEvidence（例如 docker images 的实际输出）')
  }
  if ((deployed || verified || imageBuilt) && !codeChanged) {
    errors.push('未声明代码已改，就不能声明镜像/部署/验证任一后续状态')
  }

  const diff = context.diff ?? null
  let changed = []
  let diffNote
  if (diff !== null && Array.isArray(diff.files) && diff.files.length > 0) {
    changed = diff.files.map((file) => `${file.path} (+${file.added}/-${file.deleted})`)
    diffNote = `diff 来源：workspace/changes 第 ${diff.turn ?? '?'} 轮（共 ${diff.total ?? changed.length} 个文件，+${diff.added ?? 0}/-${diff.deleted ?? 0}）`
  } else {
    const selfReported = optionalStringArray(input, 'changed')
    if (selfReported.length > 0) {
      changed = selfReported
      diffNote = '注意：未获取 workspace diff，改动行数由模型自述，未经核对'
    } else {
      diffNote = '未获取 workspace diff，也未提供改动列表'
    }
  }

  const untouched = optionalStringArray(input, 'untouched')
  const residual = optionalString(input, 'residual')
  const rollback = optionalString(input, 'rollback')
  const note = optionalString(input, 'note')
  const evidenceNote = optionalString(input, 'verifyEvidence')

  const verifyLine = `成立 ${summary['成立']} / 不成立 ${summary['不成立']} / 存疑 ${summary['存疑']} / 跳过 ${summary['跳过']}`
  const firstPassing = verifications.find((item) => item?.state === '成立' && typeof item.evidence === 'string')
  const evidenceExample = firstPassing === undefined
    ? (evidenceNote === '' ? '无' : evidenceNote)
    : `${firstPassing.criterion} ← ${firstPassing.evidence}`

  const lines = [
    `改动：${changed.length === 0 ? '（无记录）' : changed.join('；')}    未动但相关：${untouched.length === 0 ? '无' : untouched.join('；')}`,
    `验证：${verifyLine}；证据：${evidenceExample}`,
    `状态：代码已改 ${mark(codeChanged)} / 镜像已构建 ${mark(imageBuilt)} / 已部署 ${mark(deployed)} / 已验证 ${mark(verified)}`,
    `残留与回滚：${residual === '' ? '无' : residual} / ${rollback === '' ? '未说明' : rollback}`,
  ]
  if (!deployed) lines.push('说明：未到「已部署」，只能表述为「代码已改，未生效」。')
  lines.push(`依据：${diffNote}；本次级别 ${context.level ?? '未定级'}`)
  if (note !== '') lines.push(`补充：${note}`)

  return { text: lines.join('\n'), errors }
}

/**
 * Register the receipt tool.
 * @param {import('@deepseek-ai/cordis').Context} ctx - owning context.
 * @param {{ state: object, changes: object, workspaceChanges?: object }} deps - plugin state and diff access.
 * @returns {() => void} the disposer.
 */
export function registerReceiptTool(ctx, deps) {
  return ctx.tools.register({
    name: 'devmentor_receipt',
    description: DESCRIPTION,
    parameters: PARAMETERS,
    output: textOutput(),
    execute(args, exec) {
      const agentId = requireAgentId(exec)
      const session = deps.state.get(agentId)
      const point = deps.changes.latest(agentId)
      let diff = null
      if (point !== undefined && deps.workspaceChanges !== undefined) {
        try {
          diff = deps.workspaceChanges.summary(agentId, point.seq) ?? null
        } catch {
          diff = null
        }
      }

      const { text, errors } = buildReceipt(args, {
        level: session?.level ?? null,
        verifications: session?.verifications ?? [],
        diff,
      })
      if (errors.length > 0) {
        throw new Error(`devmentor: 回执被拒绝（协议 §6/§7）：${errors.join('；')}`)
      }

      deps.state.setReceipt(agentId, {
        status: {
          codeChanged: args?.codeChanged === true,
          imageBuilt: args?.imageBuilt === true,
          deployed: args?.deployed === true,
          verified: args?.verified === true,
        },
        diffTurn: diff?.turn ?? null,
        at: new Date().toISOString(),
      })
      return { text }
    },
  })
}
