/**
 * `devmentor_amend`: request an authorization-scope extension with a card.
 *
 * The guard rejects a write outside `files[]`. Instead of forcing the user to
 * redo the whole plan, the model calls this tool: the card lists exactly the
 * extra files, and the answer decides what happens next.
 *
 * With `buttonAuthorizes: true` (the default) an approved amendment takes
 * effect immediately. Setting it to false turns the approval into a queued
 * confirmation that still needs the text authorization.
 */

import { optionalString, optionalStringArray, requireAgentId, textOutput } from './common.js'
import { normalizePath } from '../paths.js'

const DESCRIPTION = '请求把范围外的文件追加到本次授权。只允许在已授权状态下使用；会弹出确认卡列出要追加的文件。'
  + '默认（buttonAuthorizes: true）下用户点「追加」即生效；设为 false 时批准只算“同意追加”，仍需一条含双条件的文本授权才会进入范围。'

const PARAMETERS = {
  type: 'object',
  properties: {
    files: { type: 'array', items: { type: 'string' }, description: '希望追加的文件路径（与写入时写法一致）。' },
    reason: { type: 'string', description: '为什么要追加，用一句话说明。' },
  },
  required: ['files'],
}

/**
 * Register the scope-amendment tool.
 * @param {import('@deepseek-ai/cordis').Context} ctx - owning context.
 * @param {{ state: object, config: object, cards?: object }} deps - plugin state and card requester.
 * @returns {() => void} the disposer.
 */
export function registerAmendTool(ctx, deps) {
  return ctx.tools.register({
    name: 'devmentor_amend',
    description: DESCRIPTION,
    parameters: PARAMETERS,
    output: textOutput(),
    async execute(args, exec) {
      const agentId = requireAgentId(exec)
      const state = deps.state.get(agentId)
      if (state === undefined || state.phase !== 'authorized' || state.authorization === null) {
        throw new Error('devmentor: 只有已授权状态才能追加范围；请先登记方案并取得授权')
      }

      const requested = optionalStringArray(args, 'files')
      if (requested.length === 0) throw new Error('devmentor: files 不能为空')

      const current = state.authorization.files.map((file) => normalizePath(file))
      const extra = requested.filter((file) => !current.includes(normalizePath(file)))
      if (extra.length === 0) {
        return { text: `这些文件已在授权范围内，无需追加。当前范围：${state.authorization.files.join(', ')}` }
      }

      const reason = optionalString(args, 'reason') || '模型发现需要改动范围外文件'
      const result = deps.cards?.enabled?.() === true
        ? await deps.cards.askAmendment(exec.agent, exec, extra, reason)
        : { outcome: 'unavailable', reason: 'cardsEnabled=false' }

      if (result.outcome !== 'approved') {
        const why = result.outcome === 'rejected'
          ? '用户取消'
          : result.outcome === 'timeout'
            ? '等待超时（卡片稍后仍可作答）'
            : (result.reason ?? '无法弹卡')
        return { text: `未追加：${why}。授权范围仍是：${state.authorization.files.join(', ')}` }
      }

      if (deps.config.buttonAuthorizes === true) {
        deps.state.extendAuthorization(agentId, extra)
        const next = deps.state.get(agentId)?.authorization?.files ?? []
        return { text: `已追加并立即生效（buttonAuthorizes=true）：${extra.join(', ')}\n当前范围：${next.join(', ')}` }
      }

      deps.state.queueAmendment(agentId, extra)
      return {
        text: `用户同意追加：${extra.join(', ')}\n但协议 §4 要求文本授权——已暂存，下一次「方案通过 + 可以写代码」授权时自动并入范围。`,
      }
    },
  })
}
