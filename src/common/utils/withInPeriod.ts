import { and, gte, isNull, lte, or, sql } from 'drizzle-orm';
import { AnyPgColumn } from 'drizzle-orm/pg-core';

// Catalogue dianggap tersedia jika sekarang berada di dalam periode berlakunya
export const withinPeriod = (validFrom: AnyPgColumn, validUntil: AnyPgColumn) =>
  and(
    or(isNull(validFrom), lte(validFrom, sql`now()`)),
    or(isNull(validUntil), gte(validUntil, sql`now()`)),
  );
