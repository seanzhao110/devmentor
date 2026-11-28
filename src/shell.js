/**
 * Shell command classification for the mutation guard.
 *
 * A shell command has no single target path, so the guard cannot answer "which
 * file does this write". It answers a weaker question instead: does this command
 * read, or does it (maybe) change something? The answer is a heuristic, and the
 * module is honest about it:
 *
 * - suspicious constructs (encoded commands, `cmd /c`, `Invoke-Expression`,
 *   piping into an interpreter) are never trusted — they classify as `unknown`,
 *   which requires authorization;
 * - a command is split on `;`, `&&`, `||`, `|` and newlines, and the worst
 *   segment decides the whole command;
 * - anything unrecognized is `unknown`, never `read`.
 *
 * Known bypasses that this cannot stop are listed in `docs/TEST-REPORT.md`.
 */

/** Tools whose command line the guard classifies, mapped to their argument key. */
export const SHELL_TOOLS = Object.freeze({ pwsh: 'command', bash: 'command' })

/** Supported shell policies. */
export const SHELL_POLICIES = ['off', 'deny-uncovered', 'deny-all']

const SUSPICIOUS = [
  { name: 'encoded-command', re: /-(?:enc|encodedcommand)\b/iu },
  { name: 'cmd-slash-c', re: /\bcmd(?:\.exe)?\s+\/c\b/iu },
  { name: 'invoke-expression', re: /\b(?:iex|invoke-expression)\b/iu },
  { name: 'from-base64', re: /\bfrombase64string\b/iu },
  { name: 'pipe-to-interpreter', re: /\|\s*(?:pwsh|powershell|cmd|bash|sh)\b/iu },
  { name: 'script-file-exec', re: /\b(?:pwsh|powershell)\s+-(?:file|f)\b/iu },
]

const WRITE = [
  { name: 'redirect', re: /(?:^|[^0-9&])>{1,2}(?!&)/u },
  { name: 'write-cmdlet', re: /\b(?:set-content|add-content|out-file|clear-content)\b/iu },
  { name: 'item-cmdlet', re: /\b(?:set-item|new-item|rename-item|copy-item|move-item|remove-item)\b/iu },
  { name: 'item-property', re: /\b(?:set-itemproperty|new-itemproperty|remove-itemproperty)\b/iu },
  { name: 'posix-write', re: /(?:^|[\s;|&])(?:rm|del|erase|rmdir|rd|mkdir|touch|mv|cp|chmod|chown|tee|ln|truncate)\s/iu },
  { name: 'sed-in-place', re: /\bsed\s+[^\n]*-i\b/iu },
  { name: 'git-mutating', re: /\bgit\s+(?:commit|push|reset|checkout|switch|merge|rebase|stash|clean|tag\s+-[dD]|branch\s+-[dD]|config|add|rm|mv|apply|cherry-pick|revert)\b/iu },
  { name: 'package-install', re: /\b(?:npm|pnpm|yarn)\s+(?:install|i|add|remove|uninstall|update|upgrade|link|unlink|publish)\b/iu },
  { name: 'python-install', re: /\b(?:pip3?|pipenv|poetry)\s+(?:install|add|remove|uninstall)\b/iu },
  { name: 'docker-mutating', re: /\b(?:docker|podman)\s+(?:run|rm|rmi|stop|kill|start|restart|build|push|pull|exec|compose|system)\b/iu },
  { name: 'k8s-mutating', re: /\b(?:kubectl|helm)\s+(?:apply|delete|scale|rollout|exec|create|patch|replace|install|upgrade)\b/iu },
  { name: 'service-control', re: /\b(?:systemctl|service|sc(?:\.exe)?)\s+(?:start|stop|restart|enable|disable|create|delete)\b/iu },
  { name: 'sql-client', re: /\b(?:mysql|psql|sqlcmd|mongo|mongosh|redis-cli)\b/iu },
  { name: 'sql-mutation', re: /\b(?:drop|delete|truncate|alter|update|insert|create)\s+(?:table|database|from|into|index|user|schema)\b/iu },
  { name: 'process-control', re: /\b(?:start-process|stop-process|taskkill|killall|kill)\s/iu },
  { name: 'registry-write', re: /\breg(?:\.exe)?\s+(?:add|delete|import)\b/iu },
  { name: 'os-package', re: /\b(?:choco|winget|scoop|apt-get|apt|yum|dnf|brew)\s+(?:install|remove|upgrade|uninstall)\b/iu },
  { name: 'redirect-out', re: /\b(?:write-output|write-host)\b[^\n]*(?:>|out-file)/iu },
]

const READ = [
  { name: 'powershell-read', re: /\b(?:get-content|get-childitem|get-item|get-location|get-process|get-service|get-help|get-command|get-module|get-date|test-path|resolve-path|select-string|select-object|where-object|measure-object|sort-object|compare-object|format-table|format-list|write-output|write-host|get-computerinfo|get-volume|get-filehash|set-location|push-location|pop-location)\b/iu },
  { name: 'posix-read', re: /(?:^|[\s;|&])(?:cat|ls|dir|pwd|cd|pushd|popd|head|tail|wc|find|type|echo|which|where|env|printenv|stat|file|du|df|uname|date|whoami|hostname|tree)\s?/iu },
  { name: 'git-read', re: /\bgit\s+(?:status|log|diff|show|branch|remote|blame|rev-parse|ls-files|describe|tag)\b/iu },
  { name: 'docker-read', re: /\b(?:docker|podman)\s+(?:ps|logs|images|inspect|version|info|stats|top)\b/iu },
  { name: 'test-runner', re: /\b(?:node\s+--test|npm\s+(?:test|run\s+test)|pnpm\s+test|yarn\s+test|pytest|mvn\s+(?:-q\s+)?test|gradle\s+test|go\s+test|dotnet\s+test)\b/iu },
  { name: 'version-check', re: /\b(?:node|npm|pnpm|yarn|git|docker|python|java|mvn)\s+(?:-v|--version)\b/iu },
  { name: 'type-check', re: /\btsc\s+--noEmit\b/iu },
  { name: 'curl-read', re: /\bcurl\s+(?:-s|-i|-I|--head)\b/iu },
]

const FIRST_MATCH = (rules, segment) => rules.find((rule) => rule.re.test(segment))

/**
 * Classify one shell segment.
 * @param {string} segment - one statement of the command.
 * @returns {{ kind: 'read'|'write'|'unknown', rule: string }} classification.
 */
function classifySegment(segment) {
  const suspicious = FIRST_MATCH(SUSPICIOUS, segment)
  if (suspicious !== undefined) return { kind: 'unknown', rule: `suspicious:${suspicious.name}` }

  const write = FIRST_MATCH(WRITE, segment)
  if (write !== undefined) return { kind: 'write', rule: write.name }

  const read = FIRST_MATCH(READ, segment)
  if (read !== undefined) return { kind: 'read', rule: read.name }

  return { kind: 'unknown', rule: 'unrecognized' }
}

/**
 * Classify a whole command line; the worst segment decides.
 * @param {unknown} command - the tool's command text.
 * @returns {{ kind: 'read'|'write'|'unknown', rule: string, segments: number }} classification.
 */
export function classifyShell(command) {
  if (typeof command !== 'string' || command.trim() === '') {
    return { kind: 'unknown', rule: 'empty-command', segments: 0 }
  }

  const segments = command
    .split(/\r?\n|;|\|\||&&|\|/u)
    .map((segment) => segment.trim())
    .filter((segment) => segment !== '')

  if (segments.length === 0) return { kind: 'unknown', rule: 'empty-command', segments: 0 }

  const results = segments.map(classifySegment)
  const write = results.find((result) => result.kind === 'write')
  if (write !== undefined) return { kind: 'write', rule: write.rule, segments: segments.length }

  const unknown = results.find((result) => result.kind === 'unknown')
  if (unknown !== undefined) return { kind: 'unknown', rule: unknown.rule, segments: segments.length }

  return { kind: 'read', rule: results[0].rule, segments: segments.length }
}

const sessionPolicies = new Map()

/**
 * Override the shell policy for one session.
 * @param {string} agentId - session id.
 * @param {string} policy - one of {@link SHELL_POLICIES}.
 * @returns {boolean} whether the value was accepted.
 */
export function setSessionShellPolicy(agentId, policy) {
  if (typeof agentId !== 'string' || !SHELL_POLICIES.includes(policy)) return false
  sessionPolicies.set(agentId, policy)
  return true
}

/**
 * Read one session's override.
 * @param {string} agentId - session id.
 * @returns {string | undefined} the override, if any.
 */
export function sessionShellPolicy(agentId) {
  return typeof agentId === 'string' ? sessionPolicies.get(agentId) : undefined
}

/**
 * Effective shell policy: session override, then config, then the conservative default.
 * @param {{ shellPolicy?: string }} config - normalized config.
 * @param {string} agentId - session id.
 * @returns {string} the effective policy.
 */
export function resolveShellPolicy(config, agentId) {
  const override = sessionShellPolicy(agentId)
  if (override !== undefined) return override
  const configured = config?.shellPolicy
  return SHELL_POLICIES.includes(configured) ? configured : 'deny-uncovered'
}
