/**
 * Teaching intensity policy.
 *
 * The configured value is the profile default; a `/devmentor teaching` command
 * can override it for one agent (one session scope) without touching the profile
 * config, because a config write restarts the plugin and would drop the session's
 * collaboration state later on. Overrides live in memory only and are keyed by
 * the agent scope object, so they disappear with the agent.
 */

/** Supported teaching intensities, weakest to strongest. */
export const TEACHING_LEVELS = ['off', 'light', 'standard', 'deep']

/**
 * Create the teaching policy for one plugin activation.
 * @param {{ teachingIntensity: string }} config - normalized config.
 * @returns {{
 *   fallback: string,
 *   intensityFor: (scope?: object) => string,
 *   setIntensity: (scope: object | undefined, level: string) => boolean,
 *   clear: (scope: object | undefined) => void,
 *   describe: (scope?: object) => { effective: string, fallback: string, overridden: boolean },
 * }} the policy.
 */
export function createTeachingPolicy(config) {
  const fallback = config.teachingIntensity
  const overrides = new WeakMap()

  const readable = (scope) => typeof scope === 'object' && scope !== null

  return {
    fallback,

    intensityFor(scope) {
      if (readable(scope)) {
        const override = overrides.get(scope)
        if (override !== undefined) return override
      }
      return fallback
    },

    setIntensity(scope, level) {
      if (!readable(scope) || !TEACHING_LEVELS.includes(level)) return false
      overrides.set(scope, level)
      return true
    },

    clear(scope) {
      if (readable(scope)) overrides.delete(scope)
    },

    describe(scope) {
      const overridden = readable(scope) && overrides.has(scope)
      return { effective: this.intensityFor(scope), fallback, overridden }
    },
  }
}
