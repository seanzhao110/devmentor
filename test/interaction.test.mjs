import test from 'node:test'
import assert from 'node:assert/strict'

import { classifyAnswer, classifyError, createCards, planDetail } from '../src/interaction.js'

test('an approval label authorizes the card outcome', () => {
  const answer = { answers: [{ id: 'q', selected: ['批准'] }] }
  assert.equal(classifyAnswer(answer).outcome, 'approved')
})

test('the reject label is a rejection, not a failure', () => {
  const answer = { answers: [{ id: 'q', selected: ['取消'] }] }
  assert.equal(classifyAnswer(answer).outcome, 'rejected')
})

test('a custom-only answer is not an approval', () => {
  const answer = { answers: [{ id: 'q', selected: [], custom: '改一下再做' }] }
  assert.equal(classifyAnswer(answer).outcome, 'unavailable')
})

test('an empty or malformed answer is unavailable', () => {
  assert.equal(classifyAnswer(undefined).outcome, 'unavailable')
  assert.equal(classifyAnswer({ answers: [] }).outcome, 'unavailable')
  assert.equal(classifyAnswer({ answers: [{ selected: ['随便'] }] }).outcome, 'unavailable')
})

test('custom labels are honoured', () => {
  const answer = { answers: [{ id: 'q', selected: ['追加'] }] }
  assert.equal(classifyAnswer(answer, { approve: '追加' }).outcome, 'approved')
})

test('ASK_CANCELLED means "request changes", not a crash', () => {
  const result = classifyError({ code: 'ASK_CANCELLED' })
  assert.equal(result.outcome, 'rejected')
  assert.match(result.reason, /请求修改/u)
})

test('a delegated caller degrades to text authorization', () => {
  const result = classifyError({ code: 'DELEGATED_CALLER' })
  assert.equal(result.outcome, 'unavailable')
  assert.match(result.reason, /子代理/u)
})

test('unknown errors stay unavailable', () => {
  assert.equal(classifyError(new Error('boom')).outcome, 'unavailable')
  assert.equal(classifyError(undefined).outcome, 'unavailable')
})

test('plan detail is bounded and carries the essential facts', () => {
  const detail = planDetail({
    level: 'L3',
    summary: '修一个并发 bug',
    files: ['a.js', 'b.js'],
    verification: ['看到 200 ⇒ 成立'],
    risks: ['重试重复扣减'],
  })
  assert.match(detail, /并发/u)
  assert.match(detail, /a\.js/u)
  assert.match(detail, /200/u)
  assert.ok(detail.length <= 1200)
})

test('cards can be disabled without touching the question service', () => {
  const cards = createCards({ config: { cardsEnabled: false }, logger: undefined, userQuestions: undefined })
  assert.equal(cards.enabled(), false)
})

test('a profile without the question service degrades instead of throwing', async () => {
  const cards = createCards({ config: { cardsEnabled: true }, logger: undefined, userQuestions: undefined })
  const result = await cards.askPlanApproval({ id: 'a' }, { callId: 'call-1' }, {
    level: 'L3', summary: 'x', files: [], verification: [], risks: [],
  })
  assert.equal(result.outcome, 'unavailable')
  assert.match(result.reason, /userQuestions/u)
})

test('a missing callId cannot mount a card', async () => {
  const asked = []
  const cards = createCards({
    config: { cardsEnabled: true },
    logger: undefined,
    userQuestions: { askTimed: async () => { asked.push(1); return { answers: [] } } },
  })
  const result = await cards.askPlanApproval({ id: 'a' }, {}, {
    level: 'L3', summary: 'x', files: [], verification: [], risks: [],
  })
  assert.equal(result.outcome, 'unavailable')
  assert.match(result.reason, /callId/u)
  assert.equal(asked.length, 0)
})

test('askTimed receives request, callId and timeout as three positional arguments', async () => {
  const calls = []
  const cards = createCards({
    config: { cardsEnabled: true, cardTimeoutMs: 1234 },
    logger: undefined,
    userQuestions: {
      askTimed: async (...args) => {
        calls.push(args)
        return { answers: [{ id: 'devmentor-plan-approval', selected: ['批准'] }] }
      },
    },
  })
  const result = await cards.askPlanApproval({ id: 'a' }, { callId: 'call-1' }, {
    level: 'L3', summary: 'x', files: ['a.js'], verification: ['看到 x ⇒ y'], risks: [],
  })
  assert.equal(result.outcome, 'approved')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].length, 3)
  assert.equal(calls[0][1], 'call-1')
  assert.equal(calls[0][2], 1234)
  assert.equal(calls[0][0].agent.id, 'a')
  assert.equal(Array.isArray(calls[0][0].questions), true)
})

/**
 * Every card is asked through a timed wait, so any question carrying
 * `intent: 'approval'` is rejected by the host before it can render
 * ("requires a blocking request without wait"). These two assertions are the
 * regression guard for that bug: only the plan card may carry an intent.
 */
function spyQuestions() {
  const requests = []
  return {
    requests,
    userQuestions: {
      askTimed: async (request) => {
        requests.push(request)
        return { answers: [{ id: request.questions[0].id, selected: ['批准'] }] }
      },
    },
  }
}

test('the plan card keeps its plan-review intent', async () => {
  const spy = spyQuestions()
  const cards = createCards({ config: { cardsEnabled: true }, logger: undefined, userQuestions: spy.userQuestions })
  await cards.askPlanApproval({ id: 'a' }, { callId: 'c' }, {
    level: 'L3', summary: 'x', files: [], verification: [], risks: [],
  })
  assert.equal(spy.requests[0].questions[0].intent?.kind, 'plan-review')
})

test('the ticket card must not carry an approval intent', async () => {
  const spy = spyQuestions()
  const cards = createCards({ config: { cardsEnabled: true }, logger: undefined, userQuestions: spy.userQuestions })
  await cards.askTicketConfirmation({ id: 'a' }, { callId: 'c' }, {
    id: 'T1', level: 'L4', target: 'svc', command: 'restart', impact: '30s', rollback: 'start',
  })
  assert.equal(spy.requests[0].questions[0].intent, undefined)
  assert.equal(spy.requests[0].questions[0].options.length, 2)
})

test('the amendment card must not carry an approval intent', async () => {
  const spy = spyQuestions()
  const cards = createCards({ config: { cardsEnabled: true }, logger: undefined, userQuestions: spy.userQuestions })
  await cards.askAmendment({ id: 'a' }, { callId: 'c' }, ['x.js'], '需要改')
  assert.equal(spy.requests[0].questions[0].intent, undefined)
  assert.equal(spy.requests[0].questions[0].options.length, 2)
})
