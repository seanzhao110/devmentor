/**
 * Latest workspace-change summary per session.
 *
 * `ctx.workspaceChanges.summary(sessionId, seq)` is keyed by the sequence number
 * of a `workspace/changes` Session event, and that event carries only `{ turn }`.
 * The summary therefore has to be located by the event's own seq, which this
 * tracker records as events are appended. A session that changed files before
 * DevMentor loaded has no entry, and the receipt degrades to a self-reported
 * list instead of inventing numbers.
 */

/**
 * Track `workspace/changes` events for every live session.
 * @param {import('@deepseek-ai/cordis').Context} ctx - owning context.
 * @returns {{ latest: (sessionId?: string) => { seq: number, turn: number | null } | undefined, size: () => number, dispose: () => void }}
 */
export function createChangeTracker(ctx) {
  const latest = new Map()

  const dispose = ctx.on('session/event', (session, event) => {
    try {
      if (event === null || typeof event !== 'object') return
      if (event.type !== 'workspace/changes') return
      const id = session?.id
      if (typeof id !== 'string' || id === '') return
      latest.set(id, { seq: event.seq, turn: typeof event.data?.turn === 'number' ? event.data.turn : null })
    } catch {
      // A tracker failure must never disturb the session event feed.
    }
  })

  return {
    latest(sessionId) {
      return typeof sessionId === 'string' ? latest.get(sessionId) : undefined
    },
    size() {
      return latest.size
    },
    dispose,
  }
}
