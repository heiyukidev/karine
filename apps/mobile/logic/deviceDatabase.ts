/** How the Device copy's database is opened, set up and closed on this platform. */
export type DeviceDatabaseIo<Db> = {
  openAsync: () => Promise<Db>
  openSync: () => Db
  setUp: (db: Db) => Promise<void>
  close: (db: Db) => Promise<void>
}

export type DeviceDatabase<Db> = {
  /** Opens and sets up the database ahead of the first sync read. Calls share one setup. */
  prepare: () => Promise<void>
  /** The one connection: the prepared one, or a sync open when no setup has run or it failed. */
  get: () => Db
}

export const READ_DURING_SETUP = 'The Device copy was read before its database setup finished'

/**
 * Holds the Device copy's one database connection. Only one open can be in progress: a read
 * while setup runs is refused instead of opening a second connection. On web every open of
 * the file shares one worker connection, so closing a spare one would close the one in use.
 */
export const deviceDatabase = <Db>(io: DeviceDatabaseIo<Db>): DeviceDatabase<Db> => {
  let db: Db | null = null
  let setup: Promise<void> | null = null

  const runSetup = async (): Promise<void> => {
    const opened = await io.openAsync()
    try {
      await io.setUp(opened)
    } catch (err) {
      await io.close(opened).catch(() => {})
      throw err
    }
    db = opened
  }

  return {
    prepare: () => {
      if (db !== null) return Promise.resolve()
      setup ??= runSetup().finally(() => {
        setup = null
      })
      return setup
    },
    get: () => {
      if (db !== null) return db
      if (setup !== null) throw new Error(READ_DURING_SETUP)
      db = io.openSync()
      return db
    },
  }
}
