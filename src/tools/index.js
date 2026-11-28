/**
 * Register every DevMentor model-facing tool.
 *
 * Each registration is a Cordis effect, so disabling the plugin row removes the
 * tools together with the guard that made them meaningful. The card requester is
 * built here (not in index.js) because only these tools consume it, and every
 * card must be asked from inside a tool to get a timed wait.
 */

import { createChangeTracker } from '../changes.js'
import { createCards } from '../interaction.js'
import { registerAmendTool } from './amend.js'
import { registerPlanTool } from './plan.js'
import { registerReceiptTool } from './receipt.js'
import { registerRetroTool } from './retro.js'
import { registerStatusTool } from './status.js'
import { registerStopTool } from './stop.js'
import { registerTicketTool } from './ticket.js'
import { registerVerifyTool } from './verify.js'

/**
 * Register the eight tools.
 * @param {import('@deepseek-ai/cordis').Context} ctx - owning context.
 * @param {{ state: object, observation: object, config: object, teaching: object }} deps - plugin state.
 * @returns {() => void} the combined disposer.
 */
export function registerTools(ctx, deps) {
  const changes = createChangeTracker(ctx)
  const workspaceChanges = ctx.get('workspaceChanges')
  const cards = createCards({
    config: deps.config,
    logger: ctx.logger,
    userQuestions: ctx.get('userQuestions'),
  })

  if (!cards.enabled()) {
    ctx.logger.info('devmentor: 审批卡已关闭（cardsEnabled=false），全部决策改用文本')
  }
  if (deps.config.buttonAuthorizes === true) {
    ctx.logger.warn('devmentor: buttonAuthorizes=true —— 卡片“批准”即构成授权，等价于接受按钮版协议 §4')
  }

  const withCards = { ...deps, cards }
  const disposers = [
    registerPlanTool(ctx, withCards),
    registerTicketTool(ctx, withCards),
    registerAmendTool(ctx, withCards),
    registerStopTool(ctx, deps),
    registerStatusTool(ctx, deps),
    registerVerifyTool(ctx, deps),
    registerReceiptTool(ctx, { ...deps, changes, workspaceChanges }),
    registerRetroTool(ctx, { ...deps, logger: ctx.logger }),
  ]

  ctx.logger.info('devmentor: registered tools plan, ticket, stop, status, verify, receipt, retro, amend')

  return () => {
    for (const dispose of disposers.reverse()) dispose()
    changes.dispose()
  }
}
