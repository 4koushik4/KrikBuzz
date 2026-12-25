import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startServer } from '../../src/bootstrap'
import { authHeaders, createTestMatch, createTestUser, deleteTestMatches, deleteTestUsers, purgeOldTestData } from '../helpers'

let base: string
let closeServer: () => Promise<void>
let matchId: string
const matchIds: string[] = []
const userIds: string[] = []

beforeAll(async () => {
  await purgeOldTestData()
  const started = await startServer({ port: 0, simulator: false, host: '127.0.0.1' })
  base = `http://127.0.0.1:${started.port}`
  closeServer = started.close
  matchId = await createTestMatch()
  matchIds.push(matchId)
})

afterAll(async () => {
  await deleteTestMatches(matchIds)
  await deleteTestUsers(userIds)
  await closeServer()
})

async function api(path: string, init: RequestInit = {}) {
  const response = await fetch(`${base}${path}`, init)
  const text = await response.text()
  return { status: response.status, body: text ? JSON.parse(text) : null }
}

function post(token: string | undefined, text: string, target = matchId) {
  return api(`/api/matches/${target}/chat`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ text }),
  })
}

describe('fan chat', () => {
  it('requires registration, a real match and valid message text', async () => {
    const user = await createTestUser('fan', 'Chat Fan')
    userIds.push(user.id)

    const anonymous = await post(undefined, 'Hello from the stands')
    expect(anonymous.status).toBe(401)

    const ghostMatch = await post(user.token, 'Hello?', 'missing-match-id')
    expect(ghostMatch.status).toBe(404)

    expect((await post(user.token, '')).status).toBe(400)
    expect((await post(user.token, '    ')).status).toBe(400)
    expect((await post(user.token, '   \u0007\u200B  ')).status).toBe(400)
    const tooLong = await post(user.token, 'x'.repeat(281))
    expect(tooLong.status).toBe(400)
    expect(tooLong.body.error.code).toBe('VALIDATION_ERROR')

    const notString = await api(`/api/matches/${matchId}/chat`, {
      method: 'POST',
      headers: authHeaders(user.token),
      body: JSON.stringify({ text: { $ne: '' } }),
    })
    expect(notString.status).toBe(400)
  })

  it('stores trimmed messages, strips control characters and returns history in order', async () => {
    const user = await createTestUser('fan', 'Clean Chatter')
    userIds.push(user.id)

    const first = await post(user.token, '  Great shot by Arjun! \u0000 ')
    expect(first.status).toBe(201)
    expect(first.body.message).toMatchObject({ text: 'Great shot by Arjun!', name: 'Clean Chatter' })
    expect(first.body.message.userId).toBe(user.id)

    const second = await post(user.token, 'Chennai need boundaries here')
    expect(second.status).toBe(201)

    const history = await api(`/api/matches/${matchId}/chat`)
    expect(history.status).toBe(200)
    const texts = history.body.messages.map((message: { text: string }) => message.text)
    expect(texts).toEqual(['Great shot by Arjun!', 'Chennai need boundaries here'])
    expect(history.body.messages[0]).not.toHaveProperty('passwordHash')
  })

  it('blocks abusive, threatening and spammy messages without storing them', async () => {
    const user = await createTestUser('fan', 'Blocked Fan')
    userIds.push(user.id)

    const cases: Array<[string, string]> = [
      ['I will kill you after the match', 'Threats and harassment are not allowed.'],
      ['this is fucking rubbish', 'Please keep the chat respectful - no profanity.'],
      ['you are a f4ggot', 'Abusive or hateful language is not allowed.'],
      ['free stream at www.spam.com', 'Links and contact spam are not allowed in fan chat.'],
      ['call me on +91 98765 43210', 'Links and contact spam are not allowed in fan chat.'],
    ]
    for (const [text, reason] of cases) {
      const response = await post(user.token, text)
      expect(response.status, text).toBe(422)
      expect(response.body.error.code).toBe('MESSAGE_BLOCKED')
      expect(response.body.error.message).toBe(reason)
      expect(response.body.error.details).toMatchObject({ reason, source: 'filter' })
    }

    const history = await api(`/api/matches/${matchId}/chat`)
    expect(history.body.messages.some((message: { name: string }) => message.name === 'Blocked Fan')).toBe(false)

    // A blocked message must not burn the sender's rate-limit budget.
    const allowed = await post(user.token, 'Good luck Chennai!')
    expect(allowed.status).toBe(201)
  })

  it('rate limits each fan to 5 messages per 10 seconds without affecting others', async () => {
    const noisy = await createTestUser('fan', 'Noisy Fan')
    const quiet = await createTestUser('fan', 'Quiet Fan')
    userIds.push(noisy.id, quiet.id)

    for (let index = 1; index <= 5; index += 1) {
      const response = await post(noisy.token, `Message number ${index}`)
      expect(response.status, `message ${index}`).toBe(201)
    }
    const limited = await post(noisy.token, 'One message too many')
    expect(limited.status).toBe(429)
    expect(limited.body.error.code).toBe('CHAT_RATE_LIMITED')

    const other = await post(quiet.token, 'I can still talk')
    expect(other.status).toBe(201)
  })
})
