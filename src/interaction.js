/**
 * Approval cards.
 *
 * These are the native Web approval cards — the same composer-attached card the
 * host uses to ask permission — not custom UI: `ctx.userQuestions.askTimed`
 * renders the `plan-review` intent as a Plan-review strip with `Request changes`
 * / `Approve`, and a plain question with options as a selectable form.
 *
 * Three cards exist: plan approval, change-ticket confirmation, and scope
 * amendment. Each is asked inside the tool that needs the decision, because a
 * timed card needs the tool's `callId`.
 *
 * By default a card approval is a *recorded confirmation*, not an authorization:
 * protocol §4 still requires the two phrases in one user message. Setting
 * `buttonAuthorizes: true` is what switches the card into the authorization
 * source, and that switch is meant to be flipped only together with a §4 edit.
 */

/** Outcomes every card settles into. */
export const CARD_OUTCOMES = Object.freeze(['approved', 'rejected', 'timeout', 'unavailable'])

const DEFAULT_APPROVE = '批准'
const DEFAULT_REJECT = '取消'

/**
 * Classify one answer batch.
 * @param {unknown} answer - the answer returned by the question service.
 * @param {{ approve?: string, reject?: string }} [labels] - the labels that grant and refuse.
 * @returns {{ outcome: string, label: string | null, reason?: string }} the outcome.
 */
export function classifyAnswer(answer, labels = {}) {
  const approve = labels.approve ?? DEFAULT_APPROVE
  const reject = labels.reject ?? DEFAULT_REJECT
  const items = Array.isArray(answer?.answers) ? answer.answers : []
  const selected = items.flatMap((item) => (Array.isArray(item?.selected) ? item.selected : []))
  if (selected.includes(approve)) return { outcome: 'approved', label: approve }
  if (selected.includes(reject)) return { outcome: 'rejected', label: reject }
  return { outcome: 'unavailable', label: null, reason: '未收到可识别的选择' }
}

/**
 * Classify a thrown question error.
 * `ASK_CANCELLED` is how the plan-review card reports "Request changes", so it is
 * a rejection, not a failure. A delegated caller cannot ask at all.
 * @param {unknown} error - the thrown value.
 * @returns {{ outcome: string, label: null, reason: string }} the outcome.
 */
export function classifyError(error) {
  const code = error?.code ?? error?.info?.code ?? error?.name
  if (code === 'ASK_CANCELLED') return { outcome: 'rejected', label: null, reason: '用户请求修改（ASK_CANCELLED）' }
  if (code === 'DELEGATED_CALLER') return { outcome: 'unavailable', label: null, reason: '子代理无法弹卡，请改用文本授权' }
  if (code === 'CALLER_NOT_LIVE') return { outcome: 'unavailable', label: null, reason: '会话不在存活状态' }
  if (code === 'ASK_ABORTED') return { outcome: 'unavailable', label: null, reason: '询问被取消' }
  return { outcome: 'unavailable', label: null, reason: error?.message ?? '未知错误' }
}

/**
 * Render the plan detail shown on the approval card.
 * @param {{ level: string, summary: string, files: string[], verification: string[], risks: string[] }} plan
 * @returns {string} a bounded multi-line detail.
 */
export function planDetail(plan) {
  const lines = [plan.summary]
  if (plan.files.length > 0) lines.push(`文件：${plan.files.join(', ')}`)
  if (plan.verification.length > 0) lines.push(`验证：${plan.verification[0]}`)
  if (plan.risks.length > 0) lines.push(`风险：${plan.risks[0]}`)
  return lines.join('\n').slice(0, 1200)
}

/**
 * Create the card requester for one plugin activation.
 * @param {{ config: object, logger: { warn: (message: string) => void }, userQuestions?: object }} deps
 * @returns {{
 *   enabled: () => boolean,
 *   askPlanApproval: (agent: object, exec: object, plan: object) => Promise<{ outcome: string, label?: string | null, reason?: string }>,
 *   askTicketConfirmation: (agent: object, exec: object, ticket: object) => Promise<{ outcome: string, label?: string | null, reason?: string }>,
 *   askAmendment: (agent: object, exec: object, files: string[], reason: string) => Promise<{ outcome: string, label?: string | null, reason?: string }>,
 * }} the cards API.
 */
export function createCards(deps) {
  const enabled = () => deps.config?.cardsEnabled !== false
  const timeoutMs = () => (
    Number.isInteger(deps.config?.cardTimeoutMs) && deps.config.cardTimeoutMs > 0
      ? deps.config.cardTimeoutMs
      : 300000
  )

  async function ask(agent, exec, question, labels) {
    if (!enabled()) return { outcome: 'unavailable', label: null, reason: 'cardsEnabled=false' }
    if (deps.userQuestions === undefined) {
      return { outcome: 'unavailable', label: null, reason: '当前 profile 没有 userQuestions 服务' }
    }
    const callId = exec?.callId
    if (callId === undefined) {
      return { outcome: 'unavailable', label: null, reason: '缺少 callId，无法挂卡片' }
    }
    try {
      // askTimed takes three positional arguments: request, callId, timeoutMs.
      const result = await deps.userQuestions.askTimed(
        { agent, questions: [question] },
        callId,
        timeoutMs(),
      )
      if (result !== null && typeof result === 'object' && result.pending === true) {
        return { outcome: 'timeout', label: null, reason: '等待超时；卡片仍在输入框上方，可稍后作答' }
      }
      return classifyAnswer(result, labels)
    } catch (error) {
      deps.logger?.warn?.(`devmentor: 卡片询问失败：${error?.message ?? String(error)}`)
      return classifyError(error)
    }
  }

  return {
    enabled,

    askPlanApproval(agent, exec, plan) {
      return ask(agent, exec, {
        id: 'devmentor-plan-approval',
        header: '方案审批',
        question: `${plan.level}｜${plan.summary}`,
        detail: planDetail(plan),
        options: [
          { label: DEFAULT_APPROVE, description: '按方案与所列文件执行' },
          { label: DEFAULT_REJECT, description: '先不改，我来提修改意见' },
        ],
        intent: { kind: 'plan-review', approve: DEFAULT_APPROVE },
      }, { approve: DEFAULT_APPROVE, reject: DEFAULT_REJECT })
    },

    askTicketConfirmation(agent, exec, ticket) {
      // No `intent` here: an `approval` intent requires a blocking request
      // without `wait`, and every card here is a timed wait. A plain option
      // question renders the same buttons and keeps the timeout.
      return ask(agent, exec, {
        id: 'devmentor-ticket-confirm',
        header: '变更确认',
        question: `确认执行 ${ticket.id}（${ticket.level}）？`,
        detail: [`目标：${ticket.target}`, `命令：${ticket.command}`, `影响：${ticket.impact}`, `回滚：${ticket.rollback}`].join('\n'),
        options: [
          { label: DEFAULT_APPROVE, description: '按变更单执行' },
          { label: DEFAULT_REJECT, description: '暂不执行' },
        ],
      }, { approve: DEFAULT_APPROVE, reject: DEFAULT_REJECT })
    },

    askAmendment(agent, exec, files, reason) {
      // Same reason as the ticket card: plain options, no `approval` intent.
      return ask(agent, exec, {
        id: 'devmentor-amend-scope',
        header: '范围追加',
        question: `追加 ${files.length} 个文件到本次授权？`,
        detail: [`${reason}`, `文件：${files.join(', ')}`].join('\n'),
        options: [
          { label: '追加', description: '把文件加入本次授权范围' },
          { label: DEFAULT_REJECT, description: '维持原范围' },
        ],
      }, { approve: '追加', reject: DEFAULT_REJECT })
    },
  }
}
