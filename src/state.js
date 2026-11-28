/**
 * Per-agent collaboration state.
 *
 * The state lives in memory on purpose: the running DSH version gives plugins no
 * supported way to append their own durable session event, and the projection API
 * needed for a log-derived fold was not verified. Losing the state on reload is
 * the safe direction — an unknown session is un-authorized, never pre-authorized.
 */

import { createHash } from 'node:crypto'
import { normalizePath } from './paths.js'

/** Task levels of the protocol. */
export const TASK_LEVELS = ['L0', 'L1', 'L2', 'L3', 'L4', 'L5']

/** Phases a task can be in. */
export const PHASES = ['idle', 'notified', 'awaiting', 'authorized', 'stop']

/** Levels that need an environment change ticket. */
const DEFAULT_TICKET_LEVELS = ['L4', 'L5']

/**
 * Canonical hash of a plan, used to bind an authorization to one plan version.
 * @param {{ level: string, summary: string, files: string[] }} plan - normalized plan.
 * @returns {string} lowercase hex SHA-256.
 */
export function planHash(plan) {
  const canonical = JSON.stringify({
    level: plan.level,
    summary: plan.summary,
    files: plan.files.map((file) => normalizePath(file)).sort(),
  })
  return createHash('sha256').update(canonical, 'utf8').digest('hex')
}

/**
 * Create an empty state record.
 * @param {string} agentId - owning session/agent id.
 * @returns {object} the record.
 */
function emptyState(agentId) {
  return {
    agentId,
    phase: 'idle',
    level: null,
    plan: null,
    authorization: null,
    tickets: [],
    verifications: [],
    receipt: null,
    planApproval: null,
    amendments: [],
    pendingAmendments: [],
    violations: 0,
    disabled: false,
    stopReason: null,
    lastRejection: null,
  }
}

/**
 * Create the state store.
 * @param {{ ticketLevels?: string[] }} [options] - levels that require a ticket.
 * @returns {ReturnType<typeof createStoreApi>} the store API.
 */
export function createStateStore(options = {}) {
  const ticketLevels = options.ticketLevels ?? DEFAULT_TICKET_LEVELS
  const states = new Map()

  const get = (agentId) => (typeof agentId === 'string' ? states.get(agentId) : undefined)

  const ensure = (agentId) => {
    if (typeof agentId !== 'string' || agentId === '') throw new Error('devmentor: 缺少会话标识')
    let state = states.get(agentId)
    if (state === undefined) {
      state = emptyState(agentId)
      states.set(agentId, state)
    }
    return state
  }

  const recordPlan = (agentId, input) => {
    const state = ensure(agentId)
    const level = String(input.level).toUpperCase()
    if (!TASK_LEVELS.includes(level)) throw new Error(`devmentor: 未知任务级别 ${input.level}`)

    const files = Array.isArray(input.files) ? input.files.filter((file) => typeof file === 'string' && file.trim() !== '') : []
    if (level !== 'L0' && files.length === 0) {
      throw new Error(`devmentor: ${level} 方案必须列出将改动的文件（files）`)
    }
    if (['L3', 'L4', 'L5'].includes(level) && files.length === 0) {
      throw new Error('devmentor: L3 及以上方案必须列出改动文件')
    }

    const questions = Array.isArray(input.questions) ? input.questions : []
    if (questions.length > 3) throw new Error('devmentor: 待确认问题不得超过 3 个（协议 §3）')

    const plan = {
      level,
      summary: String(input.summary ?? '').trim(),
      notDoing: String(input.notDoing ?? '').trim(),
      files: [...new Set(files.map((file) => file.trim()))],
      evidence: Array.isArray(input.evidence) ? input.evidence.map(String) : [],
      verification: Array.isArray(input.verification) ? input.verification.map(String) : [],
      risks: Array.isArray(input.risks) ? input.risks.map(String) : [],
      rollback: String(input.rollback ?? '').trim(),
      questions: questions.map(String),
      createdAt: new Date().toISOString(),
    }
    plan.hash = planHash(plan)

    state.plan = plan
    state.level = level
    // A new plan version always drops the previous authorization (protocol §4:
    // the authorization covers one plan version only).
    state.authorization = null
    state.phase = level === 'L0' ? 'idle' : level === 'L1' || level === 'L2' ? 'notified' : 'awaiting'
    state.lastRejection = null
    return { state, plan }
  }

  const authorize = (agentId, detail) => {
    const state = get(agentId)
    if (state === undefined || state.phase !== 'awaiting' || state.plan === null) return false
    const merged = [...new Set([...state.plan.files, ...state.pendingAmendments])]
    state.pendingAmendments = []
    state.phase = 'authorized'
    state.authorization = {
      planHash: state.plan.hash,
      level: state.plan.level,
      files: merged,
      text: String(detail?.text ?? ''),
      source: String(detail?.source ?? 'text'),
      at: new Date().toISOString(),
    }
    for (const amendment of state.amendments) {
      if (amendment.applied === false && merged.includes(amendment.files[0])) amendment.applied = true
    }
    return true
  }

  const recordPlanApproval = (agentId, detail) => {
    const state = ensure(agentId)
    state.planApproval = {
      label: String(detail?.label ?? ''),
      source: String(detail?.source ?? 'card'),
      planHash: state.plan?.hash ?? null,
      at: new Date().toISOString(),
    }
    return state.planApproval
  }

  const confirmTicketByCard = (agentId, ticketId, detail) => {
    const state = get(agentId)
    if (state === undefined) return false
    const ticket = state.tickets.find((entry) => entry.id === ticketId)
    if (ticket === undefined) return false
    ticket.cardConfirmedAt = new Date().toISOString()
    ticket.cardLabel = String(detail?.label ?? '')
    if (state.level !== 'L5' || detail?.authorizes === true) {
      ticket.confirmedAt = ticket.cardConfirmedAt
    }
    return ticket.confirmedAt !== null && ticket.confirmedAt !== undefined
  }

  const extendAuthorization = (agentId, files) => {
    const state = get(agentId)
    if (state === undefined || state.authorization === null) return false
    state.authorization.files = [...new Set([...state.authorization.files, ...files])]
    state.amendments.push({ files: [...files], applied: true, at: new Date().toISOString() })
    return true
  }

  const queueAmendment = (agentId, files) => {
    const state = ensure(agentId)
    state.pendingAmendments = [...new Set([...state.pendingAmendments, ...files])]
    state.amendments.push({ files: [...files], applied: false, at: new Date().toISOString() })
    return state.pendingAmendments.length
  }

  const addTicket = (agentId, ticket) => {
    const state = ensure(agentId)
    if (state.plan === null) throw new Error('devmentor: 必须先登记方案才能创建环境变更单')
    if (!ticketLevels.includes(state.level)) {
      throw new Error(`devmentor: ${state.level} 不需要环境变更单（需要的是 ${ticketLevels.join('/')}）`)
    }
    const record = {
      id: `T${state.tickets.length + 1}`,
      planHash: state.plan.hash,
      level: state.level,
      target: String(ticket.target ?? '').trim(),
      command: String(ticket.command ?? '').trim(),
      impact: String(ticket.impact ?? '').trim(),
      duration: String(ticket.duration ?? '').trim(),
      rollback: String(ticket.rollback ?? '').trim(),
      rollbackVerify: String(ticket.rollbackVerify ?? '').trim(),
      confirmedAt: null,
      createdAt: new Date().toISOString(),
    }
    for (const key of ['target', 'command', 'impact', 'rollback']) {
      if (record[key] === '') throw new Error(`devmentor: 变更单缺少字段 ${key}`)
    }
    state.tickets.push(record)
    return record
  }

  const activeTicket = (agentId) => {
    const state = get(agentId)
    if (state === undefined || state.plan === null) return undefined
    return state.tickets.find((ticket) => ticket.planHash === state.plan.hash)
  }

  const confirmSecond = (agentId, text) => {
    const state = get(agentId)
    if (state === undefined || state.phase !== 'authorized' || state.level !== 'L5') return false
    const ticket = activeTicket(agentId)
    if (ticket === undefined || ticket.confirmedAt !== null) return false
    ticket.confirmedAt = new Date().toISOString()
    ticket.confirmText = String(text ?? '')
    return true
  }

  const stop = (agentId, reason) => {
    const state = ensure(agentId)
    state.phase = 'stop'
    state.stopReason = String(reason ?? '').trim() || '未说明原因'
  }

  const reset = (agentId) => {
    const state = get(agentId)
    if (state === undefined) return
    state.phase = 'idle'
    state.level = null
    state.plan = null
    state.authorization = null
    state.tickets = []
    state.verifications = []
    state.receipt = null
    state.planApproval = null
    state.amendments = []
    state.pendingAmendments = []
    state.stopReason = null
    state.lastRejection = null
  }

  const setDisabled = (agentId, disabled) => {
    ensure(agentId).disabled = disabled === true
  }

  const recordViolation = (agentId, detail) => {
    const state = ensure(agentId)
    state.violations += 1
    state.lastRejection = detail ?? state.lastRejection
  }

  const addVerification = (agentId, item) => {
    const state = ensure(agentId)
    const record = { id: `V${state.verifications.length + 1}`, at: new Date().toISOString(), ...item }
    state.verifications.push(record)
    return record
  }

  const setReceipt = (agentId, receipt) => {
    ensure(agentId).receipt = receipt
  }

  return {
    get,
    ensure,
    recordPlan,
    authorize,
    addTicket,
    activeTicket,
    confirmSecond,
    stop,
    reset,
    setDisabled,
    recordViolation,
    addVerification,
    setReceipt,
    recordPlanApproval,
    confirmTicketByCard,
    extendAuthorization,
    queueAmendment,
    ticketLevels,
    size: () => states.size,
  }
}
