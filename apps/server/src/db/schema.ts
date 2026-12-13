import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userAgent: text('user_agent'),
    expiresAt: text('expires_at').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_sessions_user_id').on(table.userId)]
);

export const apiTokens = sqliteTable('api_tokens', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  tokenPrefix: text('token_prefix').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  scope: text('scope').notNull(), // 'read' | 'write' | 'admin'
  lastUsedAt: text('last_used_at'),
  revokedAt: text('revoked_at'),
  createdAt: text('created_at').notNull(),
});

export const entries = sqliteTable(
  'entries',
  {
    id: text('id').primaryKey(),
    entryDate: text('entry_date').notNull(), // YYYY-MM-DD
    entryMonthDay: text('entry_month_day').notNull(), // MM-DD
    entryTime: text('entry_time'), // HH:MM
    title: text('title'),
    contentMd: text('content_md').notNull(),
    contentPlain: text('content_plain').notNull(),
    weather: text('weather'),
    location: text('location'),
    placeName: text('place_name'),
    country: text('country'),
    province: text('province'),
    city: text('city'),
    district: text('district'),
    latitude: real('latitude'), // WGS-84
    longitude: real('longitude'), // WGS-84
    geocodeStatus: text('geocode_status').notNull().default('none'),
    source: text('source').notNull(),
    clientId: text('client_id').unique(),
    legacyMetaJson: text('legacy_meta_json'),
    pinned: integer('pinned').notNull().default(0),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
  },
  (table) => [
    index('idx_entries_date').on(table.entryDate),
    index('idx_entries_month_day').on(table.entryMonthDay),
    index('idx_entries_city').on(table.city),
    index('idx_entries_coords').on(table.latitude, table.longitude),
    index('idx_entries_deleted_date').on(table.deletedAt, table.entryDate),
  ]
);

export const tags = sqliteTable('tags', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
  color: text('color'),
  icon: text('icon'),
  isPinned: integer('is_pinned').notNull().default(0),
  createdAt: text('created_at').notNull(),
});

export const entryTags = sqliteTable(
  'entry_tags',
  {
    entryId: text('entry_id')
      .notNull()
      .references(() => entries.id, { onDelete: 'cascade' }),
    tagId: integer('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.entryId, table.tagId] }),
    index('idx_entry_tags_tag').on(table.tagId),
  ]
);

export const media = sqliteTable(
  'media',
  {
    id: text('id').primaryKey(),
    sha256: text('sha256').notNull().unique(),
    filename: text('filename').notNull(),
    storagePath: text('storage_path').notNull(),
    thumbPath: text('thumb_path'),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    width: integer('width'),
    height: integer('height'),
    originalUrl: text('original_url'),
    takenAt: text('taken_at'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_media_original_url').on(table.originalUrl)]
);

export const entryMedia = sqliteTable(
  'entry_media',
  {
    entryId: text('entry_id')
      .notNull()
      .references(() => entries.id, { onDelete: 'cascade' }),
    mediaId: text('media_id')
      .notNull()
      .references(() => media.id, { onDelete: 'cascade' }),
    caption: text('caption'),
    displayWidth: integer('display_width'),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.entryId, table.mediaId] }),
    index('idx_entry_media_media').on(table.mediaId),
  ]
);

export const geocodeCache = sqliteTable('geocode_cache', {
  queryNormalized: text('query_normalized').primaryKey(),
  provider: text('provider').notNull(),
  latitude: real('latitude'),
  longitude: real('longitude'),
  placeName: text('place_name'),
  country: text('country'),
  province: text('province'),
  city: text('city'),
  district: text('district'),
  rawJson: text('raw_json'),
  createdAt: text('created_at').notNull(),
});

export const savedPlaces = sqliteTable('saved_places', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  alias: text('alias').notNull().unique(),
  keywordsJson: text('keywords_json'),
  placeName: text('place_name'),
  location: text('location'),
  country: text('country'),
  province: text('province'),
  city: text('city'),
  district: text('district'),
  latitude: real('latitude').notNull(),
  longitude: real('longitude').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const backups = sqliteTable('backups', {
  id: text('id').primaryKey(),
  filename: text('filename').notNull(),
  kind: text('kind').notNull(), // 'manual' | 'scheduled' | 'pre_restore'
  sizeBytes: integer('size_bytes'),
  sha256: text('sha256'),
  entryCount: integer('entry_count'),
  mediaCount: integer('media_count'),
  status: text('status').notNull(), // 'ready' | 'failed'
  note: text('note'),
  createdAt: text('created_at').notNull(),
});

export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  valueJson: text('value_json').notNull(),
  updatedAt: text('updated_at').notNull(),
});
