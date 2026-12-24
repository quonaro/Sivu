import { Capacitor } from '@capacitor/core'

/**
 * Minimal row store: JSON documents grouped in collections, keyed by id.
 * SQLite on native, IndexedDB in the browser, localStorage as the last
 * resort (jsdom, locked-down browsers).
 */
export interface RowStore {
  all<T extends { id: string }>(collection: string): Promise<T[]>
  put<T extends { id: string }>(collection: string, row: T): Promise<void>
  del(collection: string, id: string): Promise<void>
  clear(): Promise<void>
}

const PREFIX = 'bookshelf:'

class LocalRowStore implements RowStore {
  private read(collection: string): Record<string, unknown> {
    try {
      return JSON.parse(localStorage.getItem(`${PREFIX}rows:${collection}`) ?? '{}')
    } catch {
      return {}
    }
  }

  private write(collection: string, rows: Record<string, unknown>): void {
    localStorage.setItem(`${PREFIX}rows:${collection}`, JSON.stringify(rows))
  }

  async all<T extends { id: string }>(collection: string): Promise<T[]> {
    return Object.values(this.read(collection)) as T[]
  }

  async put<T extends { id: string }>(collection: string, row: T): Promise<void> {
    const rows = this.read(collection)
    rows[row.id] = row
    this.write(collection, rows)
  }

  async del(collection: string, id: string): Promise<void> {
    const rows = this.read(collection)
    delete rows[id]
    this.write(collection, rows)
  }

  async clear(): Promise<void> {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(PREFIX)) localStorage.removeItem(key)
    }
  }
}

interface IdbRow {
  key: string
  collection: string
  data: unknown
}

class IdbRowStore implements RowStore {
  private db: IDBDatabase | null = null

  constructor(
    private readonly name = 'bookshelf',
    private readonly dbVersion = 1,
  ) {}

  async init(): Promise<void> {
    this.db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(this.name, this.dbVersion)
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('rows')) {
          req.result.createObjectStore('rows', { keyPath: 'key' })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  }

  private run<T>(
    mode: IDBTransactionMode,
    fn: (rows: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const db = this.db
    if (!db) return Promise.reject(new Error('IDB not initialized'))
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction('rows', mode)
      const req = fn(tx.objectStore('rows'))
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  }

  async all<T extends { id: string }>(collection: string): Promise<T[]> {
    const rows = await this.run<IdbRow[]>(
      'readonly',
      (s) =>
        s.getAll(IDBKeyRange.bound(`${collection}:`, `${collection}:\uffff`)) as IDBRequest<
          IdbRow[]
        >,
    )
    return rows.map((r) => r.data as T)
  }

  async put<T extends { id: string }>(collection: string, row: T): Promise<void> {
    await this.run('readwrite', (s) =>
      s.put({ key: `${collection}:${row.id}`, collection, data: row } satisfies IdbRow),
    )
  }

  async del(collection: string, id: string): Promise<void> {
    await this.run('readwrite', (s) => s.delete(`${collection}:${id}`))
  }

  async clear(): Promise<void> {
    await this.run('readwrite', (s) => s.clear())
  }
}

class SqliteRowStore implements RowStore {
  private conn: import('@capacitor-community/sqlite').SQLiteDBConnection | null = null

  async init(): Promise<void> {
    const { CapacitorSQLite, SQLiteConnection } = await import('@capacitor-community/sqlite')
    const sqlite = new SQLiteConnection(CapacitorSQLite)
    const hasConn = await sqlite.isConnection('bookshelf', false).catch(() => ({ result: false }))
    this.conn = hasConn.result
      ? await sqlite.retrieveConnection('bookshelf', false)
      : await sqlite.createConnection('bookshelf', false, 'no-encryption', 1, false)
    await this.conn.open()
    await this.conn.execute(
      `CREATE TABLE IF NOT EXISTS rows (
         collection TEXT NOT NULL,
         id TEXT NOT NULL,
         data TEXT NOT NULL,
         PRIMARY KEY (collection, id)
       );`,
    )
  }

  private db() {
    if (!this.conn) throw new Error('SQLite not initialized')
    return this.conn
  }

  async all<T extends { id: string }>(collection: string): Promise<T[]> {
    const res = await this.db().query('SELECT data FROM rows WHERE collection = ?;', [collection])
    return (res.values ?? []).map((r: { data: string }) => JSON.parse(r.data) as T)
  }

  async put<T extends { id: string }>(collection: string, row: T): Promise<void> {
    await this.db().run('INSERT OR REPLACE INTO rows (collection, id, data) VALUES (?, ?, ?);', [
      collection,
      row.id,
      JSON.stringify(row),
    ])
  }

  async del(collection: string, id: string): Promise<void> {
    await this.db().run('DELETE FROM rows WHERE collection = ? AND id = ?;', [collection, id])
  }

  async clear(): Promise<void> {
    await this.db().execute('DELETE FROM rows;')
  }
}

let shared: Promise<RowStore> | null = null

export function openRowStore(): Promise<RowStore> {
  shared ??= (async () => {
    if (Capacitor.isNativePlatform()) {
      const s = new SqliteRowStore()
      await s.init()
      return s
    }
    if (typeof indexedDB !== 'undefined') {
      try {
        const s = new IdbRowStore()
        await s.init()
        return s
      } catch {
        /* IndexedDB can be unavailable (private mode, jsdom) - fall through */
      }
    }
    return new LocalRowStore()
  })()
  return shared
}

/** Test hook: forget the cached adapter. */
export function resetRowStore(): void {
  shared = null
}

export { IdbRowStore, LocalRowStore, SqliteRowStore }
