/**
 * DevMentor plugin entry.
 *
 * Host-plane plugin. It contributes the engineering-collaboration protocol as a
 * runtime skill and a system-prompt core, registers the four collaboration
 * tools, and installs a synchronous mutation guard over `write` and `edit`.
 *
 * What it does not do (and must never claim): it does not gate shell commands,
 * MCP tools, PTC `run_code` inner calls, or child sessions that never registered
 * a plan. Every registration is a Cordis effect, so disabling the row removes
 * the skills, the prompt sections, the tools and the guard together.
 */

import { normalizeConfig } from './src/config.js'
import { loadProtocol } from './src/protocol.js'
import { registerPrompt } from './src/prompt.js'
import { registerSkills } from './src/skills.js'
import { registerCommands } from './src/commands.js'
import { createTeachingPolicy } from './src/teaching.js'
import { createStateStore } from './src/state.js'
import { createObservation } from './src/observe.js'
import { createGuard } from './src/guard.js'
import { registerTools } from './src/tools/index.js'
import { createAuthorizationHandler } from './src/authorization.js'

/** Cordis plugin identity. */
export const name = 'devmentor'

/** Host services this plugin cannot work without. */
export const inject = ['skills', 'systemPrompt', 'tools']

/**
 * Activate DevMentor on the calling context.
 * @param {import('@deepseek-ai/cordis').Context} ctx - owning Cordis context.
 * @param {unknown} rawConfig - the Loader row's `config`, unvalidated.
 */
export function apply(ctx, rawConfig) {
  const logger = ctx.logger
  const { config, warnings } = normalizeConfig(rawConfig)
  for (const warning of warnings) logger.warn(`devmentor: config ${warning}`)

  const protocol = loadProtocol(config, (message) => logger.warn(`devmentor: ${message}`))
  const teaching = createTeachingPolicy(config)
  const state = createStateStore({ ticketLevels: config.ticketLevels })
  const observation = createObservation(config, logger)
  const userQuestions = ctx.get('userQuestions')

  ctx.effect(() => registerSkills(ctx, { config, protocol }))
  ctx.effect(() => registerPrompt(ctx, { config, protocol, teaching }))
  ctx.effect(() => registerTools(ctx, { state, observation, config, teaching }))
  ctx.effect(() => ctx.tools.guard(createGuard({ state, observation, config, logger })))

  const handler = createAuthorizationHandler({ state, config, logger, userQuestions })
  ctx.on('agent/inbox/claimed', (payload) => handler(payload))

  const commands = ctx.get('commands')
  if (commands === undefined) {
    logger.warn('devmentor: commands service unavailable; /devmentor is not registered')
  } else {
    ctx.effect(() => registerCommands(ctx, { config, protocol, teaching, commands, state, observation }))
  }

  const kept = protocol.sections.length === 0 ? 'sections-unavailable' : `${protocol.sections.length} sections`
  logger.info(
    `devmentor: protocol source=${protocol.source} sha256=${protocol.sha256.slice(0, 12)}`
    + ` bytes=${protocol.bytes} ${kept}`
    + ` enforce=${config.enforceMode} observe=${config.observeFirstSession}`
    + ` teaching=${config.teachingIntensity} dualConfirm=${config.dualConfirm}`
    + ' guard=write,edit',
  )
}
