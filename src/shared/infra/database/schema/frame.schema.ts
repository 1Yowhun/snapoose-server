import {
  pgTable,
  varchar,
  integer,
  text,
  jsonb,
  uuid,
  pgSequence,
  timestamp,
  boolean,
  primaryKey,
  index,
} from 'drizzle-orm/pg-core';
import { tenants } from './tenant.schema.js';
import { sql } from 'drizzle-orm';
import { users } from './user.schema.js';
import { products } from './product.schema.js';
export const frameCodeSeq = pgSequence('frame_code_seq', {
  startWith: 1,
  increment: 1,
});
export type SlotPoint = {
  x: number;
  y: number;
  width: number;
  height: number;
  photoIndex: number;
  color: string;
  rotation: number;
};

export const frames = pgTable('frames', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  code: varchar('code', { length: 100 })
    .notNull()
    .default(sql`'FRM-' || nextval('frame_code_seq')`),
  name: varchar('name', { length: 255 }).notNull(),
  frameType: varchar('frame_type', { length: 100 }).notNull(),
  canvasWidth: integer('canvas_width').notNull(),
  canvasHeight: integer('canvas_height').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  overlayUrl: text('overlay_url').notNull(),
  slots: jsonb('slots').$type<SlotPoint[]>().notNull().default([]),
  captureCount: integer('capture_count').notNull().default(1),
  validFrom: timestamp('valid_from', { precision: 0, withTimezone: true }),
  validUntil: timestamp('valid_untill', {
    precision: 0,
    withTimezone: true,
  }),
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

export const productFrames = pgTable(
  'product_frames',
  {
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    frameId: uuid('frame_id')
      .notNull()
      .references(() => frames.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.frameId] }),
    index('product_frames_frame_id_idx').on(t.frameId),
  ],
);
export type Frame = typeof frames.$inferSelect;
export type NewFrame = typeof frames.$inferInsert;
