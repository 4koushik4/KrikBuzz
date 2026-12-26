import { randomUUID } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { Prisma } from '@prisma/client'
import { env } from './env'
import { DEMO_MATCH } from '../fixtures/demoMatch'

/**
 * In-memory mock PrismaClient for running Krikbuzz Live without PostgreSQL.
 * Pre-seeds the demo T6 match and the default admin/fan accounts so every
 * feature (live simulator, predictions, leaderboard, chat, admin panel) works
 * immediately on boot.
 */

type Row = Record<string, unknown>

interface ModelConfig {
  idField: string
  uniqueFields: string[]
  compositeUniques: Record<string, string[]>
  defaults: () => Row
  relations?: Record<string, { model: string; fk: string; isList?: boolean; listFk?: string }>
}

const stores: Record<string, Row[]> = {
  user: [],
  match: [],
  providerUpdate: [],
  providerSyncRun: [],
  providerStatus: [],
  ball: [],
  prediction: [],
  chatMessage: [],
  leaderboard: [],
  inningsSummary: [],
  simulatorLock: [],
  pushSubscription: [],
}

const modelConfigs: Record<string, ModelConfig> = {
  user: {
    idField: 'id',
    uniqueFields: ['id', 'email'],
    compositeUniques: {},
    defaults: () => ({ id: randomUUID(), role: 'fan', active: true, createdAt: new Date() }),
    relations: {
      predictions: { model: 'prediction', fk: 'userId', isList: true },
      chatMessages: { model: 'chatMessage', fk: 'userId', isList: true },
      leaderboards: { model: 'leaderboard', fk: 'userId', isList: true },
      pushSubscriptions: { model: 'pushSubscription', fk: 'userId', isList: true },
    },
  },
  match: {
    idField: 'id',
    uniqueFields: ['id', 'sourceMatchId'],
    compositeUniques: {},
    defaults: () => ({
      id: randomUUID(),
      kind: 'demo',
      sourceType: 'SIMULATOR',
      sourceMatchId: null,
      dataType: 'DELIVERY',
      totalOvers: 6,
      squadA: [],
      squadB: [],
      status: 'live',
      competition: null,
      matchType: null,
      startTime: null,
      statusText: null,
      teamAImage: null,
      teamBImage: null,
      providerSnapshot: null,
      providerScorecard: null,
      lastSyncedAt: null,
      visible: true,
      currentInnings: 1,
      currentCycle: 1,
      createdAt: new Date(),
    }),
    relations: {
      balls: { model: 'ball', fk: 'matchId', isList: true },
      predictions: { model: 'prediction', fk: 'matchId', isList: true },
      chatMessages: { model: 'chatMessage', fk: 'matchId', isList: true },
      leaderboards: { model: 'leaderboard', fk: 'matchId', isList: true },
      inningsSummaries: { model: 'inningsSummary', fk: 'matchId', isList: true },
      providerUpdates: { model: 'providerUpdate', fk: 'matchId', isList: true },
    },
  },
  providerUpdate: {
    idField: 'id',
    uniqueFields: ['id'],
    compositeUniques: {},
    defaults: () => ({ id: randomUUID(), at: new Date() }),
    relations: { match: { model: 'match', fk: 'matchId' } },
  },
  providerSyncRun: {
    idField: 'id',
    uniqueFields: ['id'],
    compositeUniques: {},
    defaults: () => ({
      id: randomUUID(),
      provider: 'cricbuzz',
      status: 'running',
      startedAt: new Date(),
      finishedAt: null,
      durationMs: null,
      matchesSeen: 0,
      matchesCreated: 0,
      matchesUpdated: 0,
      deliveriesNew: 0,
      deliveriesSkipped: 0,
      requestsMade: null,
      cacheHits: null,
      error: null,
    }),
  },
  providerStatus: {
    idField: 'provider',
    uniqueFields: ['provider'],
    compositeUniques: {},
    defaults: () => ({
      lastAttemptAt: null,
      lastSuccessAt: null,
      lastError: null,
      lastErrorAt: null,
      scraperState: null,
      scraperLimitation: null,
      discoveredActive: null,
      requestsMade: null,
      cacheHits: null,
      lockOwner: null,
      lockExpiresAt: null,
      updatedAt: new Date(),
    }),
  },
  ball: {
    idField: 'id',
    uniqueFields: ['id'],
    compositeUniques: {
      matchId_seq: ['matchId', 'seq'],
      matchId_sourceRecordKey: ['matchId', 'sourceRecordKey'],
    },
    defaults: () => ({
      id: randomUUID(),
      cycle: 1,
      batterRuns: 0,
      extras: 0,
      extraType: null,
      isWicket: false,
      wicketType: null,
      commentary: null,
      commentarySource: null,
      sourceRecordKey: null,
      sourceDescription: null,
      sourceTimestamp: null,
      dataType: 'DELIVERY',
      createdAt: new Date(),
    }),
    relations: { match: { model: 'match', fk: 'matchId' } },
  },
  prediction: {
    idField: 'id',
    uniqueFields: ['id'],
    compositeUniques: {
      userId_matchId_cycle_innings_over: ['userId', 'matchId', 'cycle', 'innings', 'over'],
    },
    defaults: () => ({
      id: randomUUID(),
      points: 0,
      status: 'pending',
      actualRuns: null,
      createdAt: new Date(),
      scoredAt: null,
    }),
    relations: {
      user: { model: 'user', fk: 'userId' },
      match: { model: 'match', fk: 'matchId' },
    },
  },
  chatMessage: {
    idField: 'id',
    uniqueFields: ['id'],
    compositeUniques: {},
    defaults: () => ({
      id: randomUUID(),
      flagged: false,
      flagReason: null,
      createdAt: new Date(),
    }),
    relations: {
      user: { model: 'user', fk: 'userId' },
      match: { model: 'match', fk: 'matchId' },
    },
  },
  leaderboard: {
    idField: 'id',
    uniqueFields: ['id'],
    compositeUniques: {
      userId_matchId: ['userId', 'matchId'],
    },
    defaults: () => ({
      id: randomUUID(),
      points: 0,
      correctPredictions: 0,
      predictionCount: 0,
      updatedAt: new Date(),
    }),
    relations: {
      user: { model: 'user', fk: 'userId' },
      match: { model: 'match', fk: 'matchId' },
    },
  },
  inningsSummary: {
    idField: 'id',
    uniqueFields: ['id'],
    compositeUniques: {
      matchId_cycle_innings: ['matchId', 'cycle', 'innings'],
    },
    defaults: () => ({
      id: randomUUID(),
      source: 'ai',
      createdAt: new Date(),
    }),
    relations: { match: { model: 'match', fk: 'matchId' } },
  },
  simulatorLock: {
    idField: 'id',
    uniqueFields: ['id'],
    compositeUniques: {},
    defaults: () => ({ updatedAt: new Date() }),
  },
  pushSubscription: {
    idField: 'id',
    uniqueFields: ['id', 'endpoint'],
    compositeUniques: {},
    defaults: () => ({ id: randomUUID(), userId: null, createdAt: new Date() }),
  },
}

function makeUniqueError(target: string[]): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(`Unique constraint failed on the fields: (${target.join(',')})`, {
    code: 'P2002',
    clientVersion: '6.16.2',
    meta: { target },
  })
}

function compareValues(a: unknown, b: unknown): number {
  if (a === b) return 0
  if (a === null || a === undefined) return -1
  if (b === null || b === undefined) return 1
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime()
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b)
  return String(a).localeCompare(String(b))
}

function expandWhere(config: ModelConfig, where?: Row): Row | undefined {
  if (!where) return undefined
  const out: Row = {}
  for (const [k, v] of Object.entries(where)) {
    if (k in config.compositeUniques && v && typeof v === 'object') {
      for (const [ck, cv] of Object.entries(v as Row)) out[ck] = cv
    } else {
      out[k] = v
    }
  }
  return out
}

function matchesValue(actual: unknown, cond: unknown): boolean {
  if (cond && typeof cond === 'object' && !(cond instanceof Date) && !Array.isArray(cond)) {
    const obj = cond as Row
    const insensitive = obj.mode === 'insensitive'
    if ('equals' in obj) {
      if (insensitive && typeof actual === 'string' && typeof obj.equals === 'string') {
        if (actual.toLowerCase() !== obj.equals.toLowerCase()) return false
      } else if (compareValues(actual, obj.equals) !== 0) {
        return false
      }
    }
    if ('not' in obj) {
      if (matchesValue(actual, obj.not)) return false
    }
    if ('in' in obj && Array.isArray(obj.in)) {
      if (!obj.in.some((item) => compareValues(actual, item) === 0)) return false
    }
    if ('notIn' in obj && Array.isArray(obj.notIn)) {
      if (obj.notIn.some((item) => compareValues(actual, item) === 0)) return false
    }
    if ('lt' in obj && !(actual !== null && actual !== undefined && compareValues(actual, obj.lt) < 0)) return false
    if ('lte' in obj && !(actual !== null && actual !== undefined && compareValues(actual, obj.lte) <= 0)) return false
    if ('gt' in obj && !(actual !== null && actual !== undefined && compareValues(actual, obj.gt) > 0)) return false
    if ('gte' in obj && !(actual !== null && actual !== undefined && compareValues(actual, obj.gte) >= 0)) return false
    if ('contains' in obj && typeof obj.contains === 'string') {
      if (typeof actual !== 'string') return false
      const hay = insensitive ? actual.toLowerCase() : actual
      const needle = insensitive ? obj.contains.toLowerCase() : obj.contains
      if (!hay.includes(needle)) return false
    }
    return true
  }
  if (cond === null) return actual === null || actual === undefined
  if (cond === undefined) return true
  return compareValues(actual, cond) === 0
}

function matchesWhere(row: Row, config: ModelConfig, where?: Row): boolean {
  const expanded = expandWhere(config, where)
  if (!expanded) return true
  for (const [key, cond] of Object.entries(expanded)) {
    if (cond === undefined) continue
    if (key === 'OR' && Array.isArray(cond)) {
      if (!cond.some((sub) => matchesWhere(row, config, sub as Row))) return false
      continue
    }
    if (key === 'AND' && Array.isArray(cond)) {
      if (!cond.every((sub) => matchesWhere(row, config, sub as Row))) return false
      continue
    }
    if (key === 'NOT') {
      const list = Array.isArray(cond) ? cond : [cond]
      if (list.some((sub) => matchesWhere(row, config, sub as Row))) return false
      continue
    }
    if (!matchesValue(row[key], cond)) return false
  }
  return true
}

function sortRows(rows: Row[], orderBy?: Row | Row[]): Row[] {
  if (!orderBy) return rows
  const specs = Array.isArray(orderBy) ? orderBy : [orderBy]
  return [...rows].sort((a, b) => {
    for (const spec of specs) {
      for (const [field, dir] of Object.entries(spec)) {
        const order = typeof dir === 'object' && dir !== null ? (dir as Row).sort : dir
        const cmp = compareValues(a[field], b[field])
        if (cmp !== 0) return order === 'desc' ? -cmp : cmp
      }
    }
    return 0
  })
}

function applyData(target: Row, data: Row): Row {
  const next = { ...target }
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue
    if (value && typeof value === 'object' && !(value instanceof Date) && !Array.isArray(value)) {
      const op = value as Row
      if ('increment' in op && typeof op.increment === 'number') {
        next[key] = (Number(next[key]) || 0) + op.increment
        continue
      }
      if ('decrement' in op && typeof op.decrement === 'number') {
        next[key] = (Number(next[key]) || 0) - op.decrement
        continue
      }
      if ('set' in op) {
        next[key] = op.set
        continue
      }
    }
    next[key] = value
  }
  return next
}

function checkUniques(modelName: string, config: ModelConfig, candidate: Row, ignoreId?: unknown): void {
  const rows = stores[modelName]
  for (const field of config.uniqueFields) {
    const val = candidate[field]
    if (val === null || val === undefined) continue
    const clash = rows.some((r) => r[config.idField] !== ignoreId && compareValues(r[field], val) === 0)
    if (clash) throw makeUniqueError([field])
  }
  for (const fields of Object.values(config.compositeUniques)) {
    const vals = fields.map((f) => candidate[f])
    if (vals.some((v) => v === null || v === undefined)) continue
    const clash = rows.some(
      (r) =>
        r[config.idField] !== ignoreId && fields.every((f, idx) => compareValues(r[f], vals[idx]) === 0),
    )
    if (clash) throw makeUniqueError(fields)
  }
}

function projectRow(modelName: string, row: Row, args?: { select?: Row; include?: Row }): Row {
  const config = modelConfigs[modelName]
  const resolveRelation = (relName: string, relSpec: unknown) => {
    const rel = config.relations?.[relName]
    if (!rel) return undefined
    const nestedArgs = typeof relSpec === 'object' && relSpec !== null ? (relSpec as { select?: Row; include?: Row }) : undefined
    if (rel.isList) {
      const children = stores[rel.model].filter((c) => compareValues(c[rel.fk], row[config.idField]) === 0)
      return children.map((c) => projectRow(rel.model, c, nestedArgs))
    }
    const parent = stores[rel.model].find((p) => compareValues(p[modelConfigs[rel.model].idField], row[rel.fk]) === 0)
    return parent ? projectRow(rel.model, parent, nestedArgs) : null
  }

  const resolveCount = (countSpec: unknown) => {
    const counts: Record<string, number> = {}
    const sel =
      typeof countSpec === 'object' && countSpec !== null && 'select' in (countSpec as Row)
        ? ((countSpec as Row).select as Row)
        : undefined
    for (const [relName, rel] of Object.entries(config.relations ?? {})) {
      if (!rel.isList) continue
      if (sel && !sel[relName]) continue
      counts[relName] = stores[rel.model].filter((c) => compareValues(c[rel.fk], row[config.idField]) === 0).length
    }
    return counts
  }

  if (args?.select) {
    const out: Row = {}
    for (const [key, spec] of Object.entries(args.select)) {
      if (!spec) continue
      if (key === '_count') {
        out._count = resolveCount(spec)
      } else if (config.relations?.[key]) {
        out[key] = resolveRelation(key, spec)
      } else {
        out[key] = row[key]
      }
    }
    return out
  }

  const out: Row = { ...row }
  if (args?.include) {
    for (const [key, spec] of Object.entries(args.include)) {
      if (!spec) continue
      if (key === '_count') {
        out._count = resolveCount(spec)
      } else if (config.relations?.[key]) {
        out[key] = resolveRelation(key, spec)
      }
    }
  }
  return out
}

function createModelDelegate(modelName: string) {
  const config = modelConfigs[modelName]
  const rows = () => stores[modelName]

  return {
    async findUnique(args: { where: Row; select?: Row; include?: Row }) {
      const found = rows().find((r) => matchesWhere(r, config, args.where))
      return found ? projectRow(modelName, found, args) : null
    },
    async findFirst(args?: { where?: Row; orderBy?: Row | Row[]; select?: Row; include?: Row; skip?: number }) {
      let list = rows().filter((r) => matchesWhere(r, config, args?.where))
      list = sortRows(list, args?.orderBy)
      if (args?.skip) list = list.slice(args.skip)
      return list[0] ? projectRow(modelName, list[0], args) : null
    },
    async findMany(args?: { where?: Row; orderBy?: Row | Row[]; take?: number; skip?: number; select?: Row; include?: Row }) {
      let list = rows().filter((r) => matchesWhere(r, config, args?.where))
      list = sortRows(list, args?.orderBy)
      if (args?.skip) list = list.slice(args.skip)
      if (args?.take !== undefined) list = list.slice(0, args.take)
      return list.map((r) => projectRow(modelName, r, args))
    },
    async create(args: { data: Row; select?: Row; include?: Row }) {
      const candidate: Row = { ...config.defaults(), ...args.data }
      if ('updatedAt' in config.defaults()) candidate.updatedAt = new Date()
      checkUniques(modelName, config, candidate)
      rows().push(candidate)
      return projectRow(modelName, candidate, args)
    },
    async update(args: { where: Row; data: Row; select?: Row; include?: Row }) {
      const idx = rows().findIndex((r) => matchesWhere(r, config, args.where))
      if (idx === -1) throw new Error(`Record not found in ${modelName}`)
      const current = rows()[idx]
      const updated = applyData(current, args.data)
      if ('updatedAt' in current) updated.updatedAt = new Date()
      checkUniques(modelName, config, updated, current[config.idField])
      rows()[idx] = updated
      return projectRow(modelName, updated, args)
    },
    async updateMany(args: { where?: Row; data: Row }) {
      let count = 0
      const list = rows()
      for (let i = 0; i < list.length; i += 1) {
        if (!matchesWhere(list[i], config, args.where)) continue
        const updated = applyData(list[i], args.data)
        if ('updatedAt' in list[i]) updated.updatedAt = new Date()
        list[i] = updated
        count += 1
      }
      return { count }
    },
    async upsert(args: { where: Row; create: Row; update: Row; select?: Row; include?: Row }) {
      const existing = rows().find((r) => matchesWhere(r, config, args.where))
      if (existing) {
        const idx = rows().indexOf(existing)
        const updated = applyData(existing, args.update)
        if ('updatedAt' in existing) updated.updatedAt = new Date()
        rows()[idx] = updated
        return projectRow(modelName, updated, args)
      }
      const candidate: Row = { ...config.defaults(), ...args.create }
      if ('updatedAt' in config.defaults()) candidate.updatedAt = new Date()
      checkUniques(modelName, config, candidate)
      rows().push(candidate)
      return projectRow(modelName, candidate, args)
    },
    async delete(args: { where: Row; select?: Row; include?: Row }) {
      const idx = rows().findIndex((r) => matchesWhere(r, config, args.where))
      if (idx === -1) throw new Error(`Record not found in ${modelName}`)
      const [removed] = rows().splice(idx, 1)
      return projectRow(modelName, removed, args)
    },
    async deleteMany(args?: { where?: Row }) {
      const before = rows().length
      stores[modelName] = rows().filter((r) => !matchesWhere(r, config, args?.where))
      return { count: before - stores[modelName].length }
    },
    async count(args?: { where?: Row }) {
      return rows().filter((r) => matchesWhere(r, config, args?.where)).length
    },
    async aggregate(args?: { where?: Row; _max?: Row; _min?: Row; _count?: Row | boolean }) {
      const list = rows().filter((r) => matchesWhere(r, config, args?.where))
      const out: Row = {}
      if (args?._count) {
        out._count = args._count === true ? list.length : { _all: list.length }
      }
      if (args?._max) {
        const maxOut: Row = {}
        for (const field of Object.keys(args._max)) {
          let maxVal: unknown = null
          for (const r of list) {
            if (r[field] === null || r[field] === undefined) continue
            if (maxVal === null || compareValues(r[field], maxVal) > 0) maxVal = r[field]
          }
          maxOut[field] = maxVal
        }
        out._max = maxOut
      }
      if (args?._min) {
        const minOut: Row = {}
        for (const field of Object.keys(args._min)) {
          let minVal: unknown = null
          for (const r of list) {
            if (r[field] === null || r[field] === undefined) continue
            if (minVal === null || compareValues(r[field], minVal) < 0) minVal = r[field]
          }
          minOut[field] = minVal
        }
        out._min = minOut
      }
      return out
    },
    async groupBy(args: { by: string[]; where?: Row; _count?: Row }) {
      const list = rows().filter((r) => matchesWhere(r, config, args.where))
      const groups = new Map<string, Row>()
      for (const r of list) {
        const key = args.by.map((f) => String(r[f])).join('::')
        let g = groups.get(key)
        if (!g) {
          g = { _count: { _all: 0 } }
          for (const f of args.by) g[f] = r[f]
          groups.set(key, g)
        }
        ;(g._count as { _all: number })._all += 1
      }
      return [...groups.values()]
    },
  }
}

function seedInMemoryDatabase(): void {
  const now = new Date()
  if (!stores.user.some((u) => u.email === env.ADMIN_EMAIL.toLowerCase())) {
    stores.user.push({
      id: 'seed-admin',
      name: 'Krikbuzz Admin',
      email: env.ADMIN_EMAIL.toLowerCase(),
      passwordHash: bcrypt.hashSync(env.ADMIN_PASSWORD, 10),
      role: 'admin',
      active: true,
      createdAt: now,
    })
  }
  if (!stores.user.some((u) => u.email === env.DEMO_FAN_EMAIL.toLowerCase())) {
    stores.user.push({
      id: 'seed-fan',
      name: 'Demo Fan',
      email: env.DEMO_FAN_EMAIL.toLowerCase(),
      passwordHash: bcrypt.hashSync(env.DEMO_FAN_PASSWORD, 10),
      role: 'fan',
      active: true,
      createdAt: now,
    })
  }
  if (!stores.match.some((m) => m.id === DEMO_MATCH.id)) {
    stores.match.push({
      id: DEMO_MATCH.id,
      kind: 'demo',
      sourceType: 'SIMULATOR',
      sourceMatchId: null,
      dataType: 'DELIVERY',
      name: DEMO_MATCH.name,
      teamA: DEMO_MATCH.teamA,
      teamB: DEMO_MATCH.teamB,
      teamAShort: DEMO_MATCH.teamAShort,
      teamBShort: DEMO_MATCH.teamBShort,
      venue: DEMO_MATCH.venue,
      totalOvers: DEMO_MATCH.totalOvers,
      squadA: [...DEMO_MATCH.squadA],
      squadB: [...DEMO_MATCH.squadB],
      status: 'live',
      competition: null,
      matchType: null,
      startTime: null,
      statusText: null,
      teamAImage: null,
      teamBImage: null,
      providerSnapshot: null,
      providerScorecard: null,
      lastSyncedAt: now,
      visible: true,
      currentInnings: 1,
      currentCycle: 1,
      createdAt: now,
    })
  }
}

seedInMemoryDatabase()

let txChain: Promise<unknown> = Promise.resolve()

const baseClient = {
  user: createModelDelegate('user'),
  match: createModelDelegate('match'),
  providerUpdate: createModelDelegate('providerUpdate'),
  providerSyncRun: createModelDelegate('providerSyncRun'),
  providerStatus: createModelDelegate('providerStatus'),
  ball: createModelDelegate('ball'),
  prediction: createModelDelegate('prediction'),
  chatMessage: createModelDelegate('chatMessage'),
  leaderboard: createModelDelegate('leaderboard'),
  inningsSummary: createModelDelegate('inningsSummary'),
  simulatorLock: createModelDelegate('simulatorLock'),
  pushSubscription: createModelDelegate('pushSubscription'),

  async $executeRaw(..._args: unknown[]) {
    return 0
  },

  async $queryRaw<T = unknown>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T> {
    const sql = strings.join(' ')
    if (sql.includes('simulator_locks')) {
      const id = String(values[0] ?? 'sim:demo')
      const ownerId = String(values[1] ?? 'local')
      const expiresAt = values[2] instanceof Date ? values[2] : new Date(Date.now() + 15_000)
      const now = values[3] instanceof Date ? values[3] : new Date()
      const existing = stores.simulatorLock.find((l) => l.id === id)
      if (!existing) {
        stores.simulatorLock.push({ id, ownerId, expiresAt, updatedAt: now })
        return [{ ownerId }] as T
      }
      if ((existing.expiresAt as Date) < now || existing.ownerId === ownerId) {
        existing.ownerId = ownerId
        existing.expiresAt = expiresAt
        existing.updatedAt = now
        return [{ ownerId }] as T
      }
      return [] as T
    }
    if (sql.includes('provider_status')) {
      const provider = String(values[0] ?? 'cricbuzz')
      const ownerId = String(values[1] ?? 'local')
      const expiresAt = values[2] instanceof Date ? values[2] : new Date(Date.now() + 60_000)
      const now = values[3] instanceof Date ? values[3] : new Date()
      const existing = stores.providerStatus.find((s) => s.provider === provider)
      if (!existing) {
        stores.providerStatus.push({
          ...modelConfigs.providerStatus.defaults(),
          provider,
          lockOwner: ownerId,
          lockExpiresAt: expiresAt,
          updatedAt: now,
        })
        return [{ provider }] as T
      }
      if (!existing.lockExpiresAt || (existing.lockExpiresAt as Date) < now || existing.lockOwner === ownerId) {
        existing.lockOwner = ownerId
        existing.lockExpiresAt = expiresAt
        existing.updatedAt = now
        return [{ provider }] as T
      }
      return [] as T
    }
    if (sql.toUpperCase().includes('SELECT 1')) {
      return [{ '?column?': 1 }] as T
    }
    return [] as T
  },

  async $disconnect() {
    // In-memory store needs no teardown.
  },
}

async function runTransaction<T>(fn: (tx: typeof baseClient) => Promise<T>, _opts?: unknown): Promise<T> {
  // Serialize transactions in-process to emulate advisory locks cleanly.
  let release!: () => void
  const prev = txChain
  txChain = new Promise<void>((resolve) => {
    release = resolve
  })
  await prev
  try {
    return await fn(baseClient)
  } finally {
    release()
  }
}

export const prisma = Object.assign(baseClient, {
  $transaction: runTransaction,
}) as unknown as import('@prisma/client').PrismaClient

export type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0]

export async function acquireAdvisoryLock(_tx: Tx, _key: string): Promise<void> {
  // Single-process mock serializes transactions via txChain above.
}
