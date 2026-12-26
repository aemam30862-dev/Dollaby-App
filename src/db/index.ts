import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env['SQL_HOST'],
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      max: 10,
      connectionTimeoutMillis: 15000,
      idleTimeoutMillis: 20000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
    });

    global._postgresPool.on('error', (err) => {
      const msg = err?.message || String(err);
      const code = (err as { code?: string })?.code || '';
      const isTransientIdleDrop =
        msg.includes('Connection terminated unexpectedly') ||
        msg.includes('terminating connection due to administrator command') ||
        code === 'ECONNRESET' ||
        code === '57P01' ||
        code === '57P02' ||
        code === '57P03';
      if (isTransientIdleDrop) {
        // Pool automatically evicts closed idle sockets and opens a fresh one on the next query
        console.warn(`SQL pool idle client closed (${code || 'idle-drop'}); reconnecting on next query.`);
        return;
      }
      console.error('Unexpected SQL pool error:', msg, code ? `(code: ${code})` : '');
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
