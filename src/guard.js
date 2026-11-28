/**
 * Mutation guard.
 *
 * `decide` is the pure policy: it maps one tool execution to allow, report or
 * deny, and is unit-tested without DSH. `createGuard` adapts it to the
 * `ctx.tools.guard()` contract, which is synchronous, can only deny, and is
 * inherited by every agent scope.
 *
 * Two tool families are covered: file mutations (`write`/`edit`, with path-level
 * scope checks) and shell commands (`pwsh`/`bash`, with a heuristic read/write
 * classification and no path-level check). Everything else — MCP tools, PTC
 * inner calls — is out of reach and documented as such.
 */

import { classifyShell, resolveShellPolicy, SHELL_TOOLS } from './shell.js'
import { describePath, isWithinScope } from './paths.js'

/** Tools whose target path the guard can identify, mapped to their path key. */
export const MUTATION_TOOLS = Object.freeze({ write: 'file_path', edit: 'file_path' })

/**
 * Parse arguments that may arrive already parsed or as a JSON string.
 * @param {unknown} value - tool arguments.
 * @returns {Record<string, unknown>} the argument object, or an empty one.
 */
function parseArguments(value) {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    try {
      const parsed = JSON.parse(value)
      return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
    } catch {
      return {}
    }
  }
  return {}
}

const deny = (code, reason) => ({ code, kind: 'deny', reason })
const allow = (why) => ({ kind: 'allow', why })

const KIND_LABEL = { read: '只读', write: '写入/变更', unknown: '无法判定' }

/**
 * Decide what the guard does with one execution.
 * @param {{ name?: string, arguments?: unknown, agent?: { id?: string } }} exec - pending call.
 * @param {{
 *   modeFor: (agentId: string) => string,
 *   state: { get: (agentId: string) => object | undefined, ticketLevels: string[] },
 *   config?: { shellPolicy?: string },
 * }} policy - effective-mode resolver, state store and shell policy.
 * @returns {{ kind: 'allow', why: string }
 *   | { kind: 'report', reason: string }
 *   | { kind: 'deny', code: string, reason: string }} the decision.
 */
export function decide(exec, policy) {
  const name = typeof exec?.name === 'string' ? exec.name : ''
  const pathKey = MUTATION_TOOLS[name]
  const shellKey = SHELL_TOOLS[name]
  if (pathKey === undefined && shellKey === undefined) return allow('not-a-mutation')

  const agentId = exec?.agent?.id
  if (typeof agentId !== 'string' || agentId === '') return allow('no-agent')

  const mode = policy.modeFor(agentId)
  if (mode === 'off') return allow('mode-off')

  const args = parseArguments(exec.arguments)
  if (shellKey !== undefined) {
    return decideForShell({ agentId, command: args[shellKey], mode, name, policy })
  }
  return decideForAgent({ agentId, mode, name, pathKey, stateStore: policy.state, target: args[pathKey] })
}

/**
 * Shell decision: classify, then apply the same authorization gate as a mutation.
 * @param {{ agentId: string, command: unknown, mode: string, name: string, policy: object }} input
 * @returns {{ kind: 'allow', why: string } | { kind: 'report', reason: string } | { kind: 'deny', code: string, reason: string }}
 */
function decideForShell({ agentId, command, mode, name, policy }) {
  const shellPolicy = resolveShellPolicy(policy.config, agentId)
  if (shellPolicy === 'off') return allow('shell-policy-off')

  if (typeof command !== 'string' || command.trim() === '') {
    return deny('DEVMENTOR_BAD_TARGET', `${name} 缺少可解析的 command 文本；已拒绝（fail-closed）`)
  }

  const classification = classifyShell(command)
  const state = policy.state.get(agentId)
  if (state?.disabled === true) return allow('session-disabled')

  const phase = state?.phase ?? 'idle'
  const level = state?.level ?? null
  const label = KIND_LABEL[classification.kind]

  if (phase === 'stop') {
    return deny('DEVMENTOR_STOPPED', `硬停止中：${state.stopReason ?? '未说明原因'}。先整改，再由用户 /devmentor reset 解除`)
  }

  if (mode === 'report') {
    return { kind: 'report', reason: `shell 命令被判为 ${label}（${classification.rule}），会话阶段 ${phase}（report 仅记录）` }
  }

  if (shellPolicy === 'deny-uncovered' && classification.kind === 'read') {
    return allow(`shell-read:${classification.rule}`)
  }

  if (phase === 'idle') {
    return deny(
      'DEVMENTOR_NO_PLAN',
      `${name} 命令被判为 ${label}（规则 ${classification.rule}）：需要先按协议 §2 定级、§3 出方案`,
    )
  }
  if (phase === 'awaiting') {
    return deny(
      'DEVMENTOR_NOT_AUTHORIZED',
      `${name} 命令被判为 ${label}（规则 ${classification.rule}）：方案已登记，等待用户在同一条消息里给出双条件授权`,
    )
  }
  if (phase === 'notified') {
    return deny(
      'DEVMENTOR_SHELL_REQUIRES_AUTHORIZATION',
      `${name} 命令被判为 ${label}（规则 ${classification.rule}）：${level ?? 'L1/L2'} 只是报备，不能解锁 shell 变更`
        + '——shell 无法绑定文件路径。请把它升级为 L3 方案并取得授权',
    )
  }
  if (phase !== 'authorized') {
    return deny('DEVMENTOR_NO_STATE', `会话状态 ${phase} 不允许执行 ${label} 的 shell 命令`)
  }

  if (level !== null && policy.state.ticketLevels.includes(level)) {
    const ticket = state.tickets.find((entry) => entry.planHash === state.plan?.hash)
    if (ticket === undefined) {
      return deny(
        'DEVMENTOR_TICKET_REQUIRED',
        `${level} 的 shell 变更需要环境变更单：先调用 devmentor_ticket 登记目标、命令、影响与回滚`,
      )
    }
    if (level === 'L5' && ticket.confirmedAt === null) {
      return deny('DEVMENTOR_SECOND_CONFIRM_REQUIRED', 'L5 的 shell 变更需要二次确认：变更单已记录，等待用户再次明确确认')
    }
  }

  return allow(`shell-${classification.kind}`)
}

/**
 * Core decision for a file mutation.
 * @param {{
 *   agentId: string,
 *   mode: string,
 *   name: string,
 *   pathKey: string,
 *   target: unknown,
 *   stateStore: { get: (agentId: string) => object | undefined, ticketLevels: string[] },
 * }} input - resolved decision inputs.
 * @returns {object} the decision.
 */
function decideForAgent({ agentId, mode, name, pathKey, stateStore, target }) {
  if (typeof target !== 'string' || target.trim() === '') {
    return deny('DEVMENTOR_BAD_TARGET', `${name} 的目标路径 ${pathKey} 缺失或不可识别；已拒绝（fail-closed）`)
  }

  const state = stateStore.get(agentId)
  if (state === undefined) {
    return mode === 'report'
      ? { kind: 'report', reason: `未出方案就要写 ${describePath(target)}（report 模式仅记录，不拦截）` }
      : deny('DEVMENTOR_NO_PLAN', `未出方案：${describePath(target)} 的修改需要先按协议 §2 定级、§3 出方案`)
  }
  if (state.disabled === true) return allow('session-disabled')

  const phase = state.phase ?? 'idle'
  const level = state.level ?? null
  const files = phase === 'authorized' ? state.authorization?.files : state.plan?.files

  if (phase === 'stop') {
    return deny('DEVMENTOR_STOPPED', `硬停止中：${state.stopReason ?? '未说明原因'}。先整改，再由用户 /devmentor reset 解除`)
  }

  if (mode === 'report') {
    return { kind: 'report', reason: describeWouldBlock(phase, level, target, files) }
  }

  if (phase === 'idle') {
    return deny('DEVMENTOR_NO_PLAN', `未出方案：${describePath(target)} 的修改需要先按协议 §2 定级、§3 出方案`)
  }
  if (phase === 'awaiting') {
    return deny(
      'DEVMENTOR_NOT_AUTHORIZED',
      '方案已登记但尚未获得授权：需要用户在同一条消息里同时给出「方案通过 / 批准」与「可以写代码 / 开始实现」',
    )
  }
  if (phase !== 'authorized' && phase !== 'notified') {
    return deny('DEVMENTOR_NO_STATE', `会话状态 ${phase} 不允许改动`)
  }
  if (!isWithinScope(target, files ?? [])) {
    return deny(
      'DEVMENTOR_OUT_OF_SCOPE',
      `超出授权范围：${describePath(target)} 不在 [${(files ?? []).map(describePath).join(', ')}] 内；如确需改动，列入额外变更清单并重新授权`,
    )
  }
  if (level !== null && stateStore.ticketLevels.includes(level)) {
    const ticket = state.tickets.find((entry) => entry.planHash === state.plan?.hash)
    if (ticket === undefined) {
      return deny('DEVMENTOR_TICKET_REQUIRED', `${level} 需要环境变更单：先调用 devmentor_ticket 登记目标、命令、影响与回滚`)
    }
    if (level === 'L5' && ticket.confirmedAt === null) {
      return deny('DEVMENTOR_SECOND_CONFIRM_REQUIRED', 'L5 需要二次确认：变更单已记录，等待用户再次明确确认后才能执行')
    }
  }
  return allow(`${level ?? '?'}/${phase}`)
}

/**
 * Describe what enforcement would have done, for report mode.
 * @param {string} phase - session phase.
 * @param {string | null} level - task level.
 * @param {unknown} target - target path.
 * @param {readonly string[] | undefined} files - authorized files.
 * @returns {string} one-line reason.
 */
function describeWouldBlock(phase, level, target, files) {
  if (phase === 'stop') return `硬停止（${level ?? '?'}）下仍尝试写 ${describePath(target)}`
  if (phase === 'idle') return `未出方案（${level ?? '未定级'}）就写 ${describePath(target)}`
  if (phase === 'awaiting') return `未授权（${level ?? '?'}）就写 ${describePath(target)}`
  if (!isWithinScope(target, files ?? [])) return `超出范围（${level ?? '?'}）：${describePath(target)}`
  return `允许范围（${level ?? '?'}）：${describePath(target)}`
}

/**
 * Build the guard function handed to `ctx.tools.guard()`.
 * @param {{
 *   state: object,
 *   observation: { claim: (agentId: string) => string },
 *   config: { onGuardError: string, shellPolicy?: string },
 *   logger: { warn: (message: string) => void, info: (message: string) => void },
 * }} deps - plugin state and policy.
 * @returns {(exec: object) => string | undefined} the guard.
 */
export function createGuard(deps) {
  return (exec) => {
    let decision
    try {
      decision = decide(exec, {
        modeFor: (agentId) => deps.observation.claim(agentId),
        state: deps.state,
        config: deps.config,
      })
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      if (deps.config.onGuardError === 'allow') {
        deps.logger.warn(`devmentor: 守卫内部错误，已按 onGuardError=allow 放行：${detail}`)
        return undefined
      }
      deps.logger.warn(`devmentor: 守卫内部错误，已按 onGuardError=deny 拒绝：${detail}`)
      return `[DEVMENTOR_GUARD_ERROR] DevMentor 守卫内部错误（fail-closed）：${detail}。可执行 /devmentor off 关闭本会话守卫`
    }

    if (decision.kind === 'allow') return undefined

    const agentId = exec?.agent?.id
    if (decision.kind === 'report') {
      if (typeof agentId === 'string') deps.state.recordViolation(agentId, `[REPORT] ${decision.reason}`)
      deps.logger.info(`devmentor[report]: ${decision.reason}`)
      return undefined
    }

    if (typeof agentId === 'string') deps.state.recordViolation(agentId, `[${decision.code}] ${decision.reason}`)
    deps.logger.info(`devmentor[deny]: ${decision.code} ${decision.reason}`)
    return `[${decision.code}] ${decision.reason}`
  }
}
