/**
 * DevMentor configuration normalization.
 *
 * The plugin deliberately does not export a `Config` schema: a schema failure
 * would prevent activation, and the product requirement is the opposite — a bad
 * value must never make DevMentor unloadable. Every field is therefore read
 * defensively, an invalid value falls back to its default, and one warning is
 * recorded per problem so the mistake stays visible in the log.
 */

import { isAbsolute } from 'node:path'

/** Defaults for every supported field; also the allow-list of known keys. */
export const DEFAULT_CONFIG = {
  protocolPath: '',
  locale: 'auto',
  enforceMode: 'plan',
  observeFirstSession: false,
  onGuardError: 'deny',
  shellPolicy: 'deny-uncovered',
  ticketLevels: ['L4', 'L5'],
  teachingIntensity: 'standard',
  teachingAutoRetro: true,
  teachingMaxOutputLines: 12,
  selfCheckInject: 'turn',
  recordsEnabled: false,
  recordsDir: '',
  dualConfirm: false,
  cardsEnabled: true,
  cardTimeoutMs: 300000,
  buttonAuthorizes: true,
}

/** Task levels used by the collaboration protocol. */
export const TASK_LEVELS = ['L0', 'L1', 'L2', 'L3', 'L4', 'L5']

const KNOWN_KEYS = new Set(Object.keys(DEFAULT_CONFIG))
const LOCALES = ['auto', 'en', 'zh']
const ENFORCE_MODES = ['plan', 'report', 'off']
const ON_GUARD_ERROR = ['deny', 'allow']
const SHELL_POLICIES = ['off', 'deny-uncovered', 'deny-all']
const TEACHING_LEVELS = ['off', 'light', 'standard', 'deep']
const SELF_CHECK_MODES = ['off', 'turn', 'step']

/**
 * Render a configuration value for a warning message.
 * @param {unknown} value - the rejected value.
 * @returns {string} a short, log-safe rendering.
 */
function describe(value) {
  if (typeof value === 'string') return JSON.stringify(value.length > 80 ? `${value.slice(0, 80)}…` : value)
  if (Array.isArray(value)) return `[${value.map(describe).join(', ')}]`
  if (value === null) return 'null'
  if (typeof value === 'object') return 'an object'
  return String(value)
}

/**
 * Normalize the Loader row's config.
 * @param {unknown} raw - unvalidated config from the profile patch.
 * @param {(message: string) => void} [warn] - sink for the first warning of each problem.
 * @returns {{ config: typeof DEFAULT_CONFIG, warnings: string[] }} resolved values and every warning.
 */
export function normalizeConfig(raw, warn = () => {}) {
  const warnings = []
  const report = (message) => {
    warnings.push(message)
    warn(message)
  }

  const source = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  if (raw !== undefined && raw !== null && source !== raw) {
    report(`expected an object, received ${describe(raw)}; using defaults`)
  }

  for (const key of Object.keys(source)) {
    if (!KNOWN_KEYS.has(key)) report(`unknown key "${key}" ignored`)
  }

  const readString = (key, { absolute = false } = {}) => {
    const value = source[key]
    if (value === undefined) return DEFAULT_CONFIG[key]
    if (typeof value !== 'string') {
      report(`${key}: expected a string, received ${describe(value)}; using ${describe(DEFAULT_CONFIG[key])}`)
      return DEFAULT_CONFIG[key]
    }
    const trimmed = value.trim()
    if (absolute && trimmed !== '' && !isAbsolute(trimmed)) {
      report(`${key}: expected an absolute path, received ${describe(trimmed)}; using ${describe(DEFAULT_CONFIG[key])}`)
      return DEFAULT_CONFIG[key]
    }
    return trimmed
  }

  const readEnum = (key, allowed) => {
    const value = source[key]
    if (value === undefined) return DEFAULT_CONFIG[key]
    if (typeof value !== 'string' || !allowed.includes(value)) {
      report(`${key}: expected one of ${allowed.join(' | ')}, received ${describe(value)}; using ${describe(DEFAULT_CONFIG[key])}`)
      return DEFAULT_CONFIG[key]
    }
    return value
  }

  const readBoolean = (key) => {
    const value = source[key]
    if (value === undefined) return DEFAULT_CONFIG[key]
    if (value === true || value === false) return value
    if (typeof value === 'string' && (value === 'true' || value === 'false')) return value === 'true'
    report(`${key}: expected a boolean, received ${describe(value)}; using ${describe(DEFAULT_CONFIG[key])}`)
    return DEFAULT_CONFIG[key]
  }

  const readInteger = (key, minimum, maximum) => {
    const value = source[key]
    if (value === undefined) return DEFAULT_CONFIG[key]
    const numeric = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN
    if (!Number.isInteger(numeric) || numeric < minimum || numeric > maximum) {
      report(`${key}: expected an integer in ${minimum}..${maximum}, received ${describe(value)}; using ${describe(DEFAULT_CONFIG[key])}`)
      return DEFAULT_CONFIG[key]
    }
    return numeric
  }

  const readLevels = (key) => {
    const value = source[key]
    if (value === undefined) return [...DEFAULT_CONFIG[key]]
    if (!Array.isArray(value) || value.length === 0) {
      report(`${key}: expected a non-empty array of ${TASK_LEVELS.join(' | ')}, received ${describe(value)}; using ${describe(DEFAULT_CONFIG[key])}`)
      return [...DEFAULT_CONFIG[key]]
    }
    const levels = []
    for (const entry of value) {
      const level = typeof entry === 'string' ? entry.trim().toUpperCase() : undefined
      if (level === undefined || !TASK_LEVELS.includes(level)) {
        report(`${key}: unknown level ${describe(entry)}; using ${describe(DEFAULT_CONFIG[key])}`)
        return [...DEFAULT_CONFIG[key]]
      }
      if (!levels.includes(level)) levels.push(level)
    }
    return levels
  }

  const config = {
    protocolPath: readString('protocolPath', { absolute: true }),
    locale: readEnum('locale', LOCALES),
    enforceMode: readEnum('enforceMode', ENFORCE_MODES),
    observeFirstSession: readBoolean('observeFirstSession'),
    onGuardError: readEnum('onGuardError', ON_GUARD_ERROR),
    shellPolicy: readEnum('shellPolicy', SHELL_POLICIES),
    ticketLevels: readLevels('ticketLevels'),
    teachingIntensity: readEnum('teachingIntensity', TEACHING_LEVELS),
    teachingAutoRetro: readBoolean('teachingAutoRetro'),
    teachingMaxOutputLines: readInteger('teachingMaxOutputLines', 0, 200),
    selfCheckInject: readEnum('selfCheckInject', SELF_CHECK_MODES),
    recordsEnabled: readBoolean('recordsEnabled'),
    recordsDir: readString('recordsDir', { absolute: true }),
    dualConfirm: readBoolean('dualConfirm'),
    cardsEnabled: readBoolean('cardsEnabled'),
    cardTimeoutMs: readInteger('cardTimeoutMs', 30000, 1800000),
    buttonAuthorizes: readBoolean('buttonAuthorizes'),
  }

  if (source.observeFirstSession === true || source.observeFirstSession === 'true') {
    report('observeFirstSession 已废弃：观察期改为显式 /devmentor observe，本字段不再生效')
  }

  // Registered but not wired yet. Warn only when the value was actually changed
  // away from its default, so the shipped patch stays quiet.
  const UNWIRED = { locale: 'auto', selfCheckInject: 'turn', teachingAutoRetro: true }
  for (const [key, fallback] of Object.entries(UNWIRED)) {
    if (source[key] === undefined) continue
    if (JSON.stringify(source[key]) === JSON.stringify(fallback)) continue
    report(`${key} 已登记但当前版本未接入实现；改成非默认值也不会生效`)
  }

  return { config, warnings }
}
