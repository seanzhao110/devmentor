/**
 * Effective enforcement mode.
 *
 * `report` is never automatic. It exists only for a session that explicitly ran
 * `/devmentor observe`, because the previous "first session" window was claimed
 * by whichever agent first touched the guard — a subagent consumed it and the
 * user's own session went straight to enforcement. The persisted marker file and
 * its filesystem side effect are gone with that design.
 */

/**
 * Create the mode policy for one plugin activation.
 * @param {{ enforceMode: string }} config - normalized config.
 * @returns {{
 *   modeFor: (agentId?: string) => string,
 *   claim: (agentId?: string) => string,
 *   peek: (agentId?: string) => string,
 *   enable: (agentId?: string) => boolean,
 *   disable: (agentId?: string) => boolean,
 *   isObserving: (agentId?: string) => boolean,
 * }} the policy; `claim` and `peek` are kept as the guard/status entry points.
 */
export function createObservation(config) {
  const observing = new Set()

  const modeFor = (agentId) => {
    if (config.enforceMode === 'off') return 'off'
    if (typeof agentId === 'string' && observing.has(agentId)) return 'report'
    return config.enforceMode
  }

  return {
    modeFor,
    claim: modeFor,
    peek: modeFor,

    enable(agentId) {
      if (typeof agentId !== 'string' || agentId === '') return false
      observing.add(agentId)
      return true
    },

    disable(agentId) {
      if (typeof agentId !== 'string') return false
      return observing.delete(agentId)
    },

    isObserving(agentId) {
      return typeof agentId === 'string' && observing.has(agentId)
    },
  }
}
