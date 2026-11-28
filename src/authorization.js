/**
 * Authorization listener.
 *
 * Strict dual consent (protocol §4) is read from the claimed user message, not
 * inferred from the model's own text. A message that carries only approval
 * ("批准", "A", "可以") changes nothing. L5 keeps a second, separate user
 * confirmation after the ticket exists.
 *
 * `dualConfirm` adds an optional structured confirmation on top of the text
 * check; it can only make authorization harder, never easier.
 */

import { detectAuthorization, detectSecondConfirmation, extractMessageText } from './detect.js'

/**
 * Create the `agent/inbox/claimed` listener body.
 * @param {{
 *   state: object,
 *   config: { dualConfirm: boolean },
 *   logger: { info: (message: string) => void, warn: (message: string) => void },
 *   userQuestions?: { ask: (request: object) => Promise<object> },
 * }} deps - policy inputs; `userQuestions` is absent in profiles without it.
 * @returns {(payload: { agent?: { id?: string }, message?: unknown }) => Promise<void>} the listener.
 */
export function createAuthorizationHandler(deps) {
  return async function handleClaimed(payload) {
    try {
      const agent = payload?.agent
      const agentId = agent?.id
      if (typeof agentId !== 'string' || agentId === '') return

      const text = extractMessageText(payload?.message)
      if (text === '') return

      const current = deps.state.get(agentId)
      if (current === undefined) return

      // L5 second confirmation: only a later user message can provide it.
      if (current.phase === 'authorized' && current.level === 'L5') {
        if (detectSecondConfirmation(text) && deps.state.confirmSecond(agentId, text)) {
          deps.logger.info(`devmentor: L5 二次确认已记录（会话 ${agentId}）`)
        }
        return
      }

      if (current.phase !== 'awaiting') return

      const verdict = detectAuthorization(text)
      if (!verdict.granted) {
        if (verdict.hasApproval && !verdict.hasImplementation) {
          deps.logger.info('devmentor: 用户表达了批准，但缺少「可以写代码/开始实现」，授权未生效（协议 §4）')
        }
        return
      }

      if (deps.config.dualConfirm) {
        const confirmed = await confirmWithUser(deps, agent)
        if (!confirmed) {
          deps.logger.info('devmentor: 文本授权已出现，但结构化确认未通过，保持等待授权')
          return
        }
      }

      if (deps.state.authorize(agentId, { text })) {
        deps.logger.info(`devmentor: 授权已生效（会话 ${agentId}）`)
      }
    } catch (error) {
      deps.logger.warn(`devmentor: 处理用户消息失败：${error instanceof Error ? error.message : String(error)}`)
    }
  }
}

/**
 * Ask the optional structured confirmation used by `dualConfirm`.
 * @param {{ userQuestions?: object, logger: object }} deps - plugin deps.
 * @param {object} agent - the live agent.
 * @returns {Promise<boolean>} whether the user approved.
 */
async function confirmWithUser(deps, agent) {
  if (deps.userQuestions === undefined) {
    deps.logger.warn('devmentor: dualConfirm 已开启，但当前 profile 没有 userQuestions 服务；本次不建立授权')
    return false
  }
  try {
    const answer = await deps.userQuestions.ask({
      agent,
      questions: [{
        id: 'devmentor-dual-confirm',
        header: '授权确认',
        question: '检测到双条件授权文本。是否授权按已登记方案改动所列文件？',
        options: [
          { label: '批准', description: '按方案与文件范围执行' },
          { label: '拒绝', description: '保持未授权' },
        ],
        intent: { kind: 'approval', approve: '批准', reject: '拒绝', subject: { name: 'DevMentor' } },
      }],
    })
    const item = answer?.answers?.find((entry) => entry.id === 'devmentor-dual-confirm')
    return item?.selected?.[0] === '批准'
  } catch (error) {
    deps.logger.warn(`devmentor: 结构化确认失败（${error instanceof Error ? error.message : String(error)}）；保持未授权`)
    return false
  }
}
