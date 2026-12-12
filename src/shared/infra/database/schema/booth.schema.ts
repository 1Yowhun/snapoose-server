import { sql } from 'drizzle-orm';
import {
  boolean,
  integer,
  pgSequence,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { tenants } from './tenant.schema.js';
import { locations } from './location.schema.js';
import { users } from './user.schema.js';

export const boothCodeSeq = pgSequence('booth_code_seq', {
  startWith: 1,
  increment: 1,
});
export const booths = pgTable('booths', {
  id: uuid('id').primaryKey().defaultRandom(),

  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),

  locationId: uuid('location_id')
    .notNull()
    .references(() => locations.id, { onDelete: 'cascade' }),

  code: varchar('code', { length: 100 })
    .notNull()
    .default(sql`'BTH-' || nextval('booth_code_seq')`),
  name: varchar('name', { length: 100 }).notNull(),
  serialNumber: varchar('serial_number', { length: 75 }).default(sql`NULL`),
  isActive: boolean('is_active').notNull().default(false),
  // jti device token yang aktif; null / berbeda = token device dicabut
  deviceTokenId: varchar('device_token_id', { length: 100 }).default(sql`NULL`),

  last_sync: timestamp('last_sync', {
    precision: 0,
    withTimezone: true,
  }).default(sql`NULL`),
  createdAt: timestamp('created_at', { precision: 0, withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { precision: 0, withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),

  createdBy: uuid('created_by').references(() => users.id, {
    onDelete: 'set null',
  }),
  updatedBy: uuid('updated_by').references(() => users.id, {
    onDelete: 'set null',
  }),
});

// TIDAK PENTINGSSSSSS
// export const boothSetting = pgTable(
//   'booth_setting',
//   {
//     id: uuid('id').primaryKey().defaultRandom(),
//     boothId: uuid('booth_id')
//       .notNull()
//       .references(() => booths.id, { onDelete: 'cascade' }),

// backgroundVideoUrl: text('background_video_url'),
// tutorialSeconds: integer('tutorial_seconds').notNull().default(60),
// packageSeconds: integer('package_seconds').notNull().default(60),
// voucherSeconds: integer('voucher_seconds').notNull().default(60),
// frameSeconds: integer('frame_seconds').notNull().default(90),
// cameraSeconds: integer('camera_seconds').notNull().default(180),
// filterSeconds: integer('filter_seconds').notNull().default(60),
// consentSeconds: integer('consent_seconds').notNull().default(30),
// finalSeconds: integer('final_seconds').notNull().default(90),
//

//     createdAt: timestamp('created_at', { withTimezone: true })
//       .notNull()
//       .defaultNow(),
//     updatedAt: timestamp('updated_at', { withTimezone: true })
//       .notNull()
//       .defaultNow()
//       .$onUpdate(() => new Date()),
//   },
//   (table) => [uniqueIndex('uq_booth_screen_timers_booth_id').on(table.boothId)],
// );

export type Booth = typeof booths.$inferSelect;
export type NewBooth = typeof booths.$inferInsert;
