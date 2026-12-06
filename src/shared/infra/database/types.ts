import { PgAsyncDatabase } from 'drizzle-orm/pg-core';
import { NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';

export type DbOrTx = PgAsyncDatabase<NodePgQueryResultHKT>;
