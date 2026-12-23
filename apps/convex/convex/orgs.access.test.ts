import { describe, expect, it, vi } from 'vitest'
import { every, filter, find, keys, map, some } from 'lodash'
import * as orgs from './orgs'
import { TEAM_MEMBER_LINKS_MIGRATION_KEY } from './lib/teamMemberLinks'

type Registered = {
  isPublic?: boolean
  isInternal?: boolean
  _handler: (ctx: unknown, args: unknown) => Promise<unknown>
}

const fn = (name: keyof typeof orgs) => orgs[name] as unknown as Registered

const ctxWithDocs = (docs: Record<string, { table: string; doc: Record<string, unknown> }>) => {
  const patch = vi.fn()
  return {
    patch,
    ctx: {
      db: {
        normalizeId: (table: string, id: string) => (docs[id]?.table === table ? id : null),
        get: async (id: string) => docs[id]?.doc ?? null,
        patch,
      },
      scheduler: { runAfter: vi.fn() },
    },
  }
}

describe('org admin functions', () => {
  it('cannot be called by clients, only by the admin backend', () => {
    for (const name of ['upsert', 'getById', 'update', 'listByOwner', 'softDelete'] as const) {
      expect(fn(name).isInternal, name).toBe(true)
      expect(fn(name).isPublic, name).not.toBe(true)
    }
  })

  it('stay public for the signed-in user entry points', () => {
    expect(fn('listForCurrentUser').isPublic).toBe(true)
    expect(fn('createForCurrentUser').isPublic).toBe(true)
  })

  it('never read or write a row from another table', async () => {
    const team = { _id: 'team_1', name: 'Team', ownerIds: ['victim'], isActive: true }
    const { ctx, patch } = ctxWithDocs({ team_1: { table: 'teams', doc: team } })

    expect(await fn('getById')._handler(ctx, { id: 'team_1' })).toBeNull()
    expect(await fn('update')._handler(ctx, { id: 'team_1', ownerIds: ['attacker'] })).toBeNull()
    expect(await fn('softDelete')._handler(ctx, { id: 'team_1' })).toBeNull()
    expect(patch).not.toHaveBeenCalled()
  })

  it('still reads an org by id', async () => {
    const org = { _id: 'org_1', name: 'Org', ownerIds: ['u'], isActive: true }
    const { ctx } = ctxWithDocs({ org_1: { table: 'orgs', doc: org } })
    expect(await fn('getById')._handler(ctx, { id: 'org_1' })).toEqual(org)
  })
})

const memoryCtx = (clerkId: string, userId: string) => {
  const tables: Record<string, Record<string, unknown>[]> = {
    users: [{ _id: userId, clerkId }],
    migrationFlags: [{ _id: 'flag', key: TEAM_MEMBER_LINKS_MIGRATION_KEY, done: true }],
    orgs: [],
    teams: [],
    teamMemberLinks: [],
  }
  let seq = 0
  const tableOf = (id: string) => find(keys(tables), (t) => some(tables[t], { _id: id }))
  const query = (table: string) => {
    const rows = () => tables[table]
    return {
      withIndex: (_name: string, indexFn: (q: { eq: (f: string, v: unknown) => unknown }) => unknown) => {
        const constraints: [string, unknown][] = []
        const q = {
          eq: (f: string, v: unknown) => {
            constraints.push([f, v])
            return q
          },
        }
        indexFn(q)
        const hits = () => filter(rows(), (row) => every(constraints, ([f, v]) => row[f] === v))
        return { collect: async () => hits(), unique: async () => hits()[0] ?? null }
      },
      collect: async () => {
        throw new Error(`full scan of ${table}`)
      },
    }
  }
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: clerkId }) },
    scheduler: { runAfter: vi.fn() },
    db: {
      query,
      normalizeId: (table: string, id: string) => (tableOf(id) === table ? id : null),
      get: async (id: string) => find(tables[tableOf(id) ?? ''] ?? [], { _id: id }) ?? null,
      insert: async (table: string, doc: Record<string, unknown>) => {
        const _id = `${table}_${(seq += 1)}`
        tables[table].push({ ...doc, _id })
        return _id
      },
      patch: async (id: string, patch: Record<string, unknown>) => {
        Object.assign(find(tables[tableOf(id) ?? ''] ?? [], { _id: id }) ?? {}, patch)
      },
      delete: async (id: string) => {
        const table = tableOf(id)
        if (table) tables[table] = filter(tables[table], (row) => row._id !== id)
      },
    },
  }
  return { ctx, tables }
}

describe('org list and creation for the signed-in user', () => {
  it('lists the orgs the user owns without scanning every org', async () => {
    const { ctx, tables } = memoryCtx('clerk_a', 'user_a')
    tables.orgs.push({ _id: 'org_other', name: 'Not mine', ownerIds: ['user_b'], isActive: true })
    await fn('createForCurrentUser')._handler(ctx, { name: 'Mine' })

    const listed = (await fn('listForCurrentUser')._handler(ctx, {})) as Array<{ name: string }>
    expect(map(listed, 'name')).toEqual(['Mine'])
  })

  it(`refuses a new org once the user owns ${orgs.MAX_OWNED_ORGS} active ones`, async () => {
    const { ctx } = memoryCtx('clerk_a', 'user_a')
    for (let i = 0; i < orgs.MAX_OWNED_ORGS; i += 1) {
      await fn('createForCurrentUser')._handler(ctx, { name: `Org ${i}` })
    }
    await expect(fn('createForCurrentUser')._handler(ctx, { name: 'One more' })).rejects.toThrow(
      `at most ${orgs.MAX_OWNED_ORGS}`,
    )
  })
})
