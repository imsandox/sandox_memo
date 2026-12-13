import { z } from 'zod';

export const setupSchema = z.object({
  username: z
    .string()
    .trim()
    .min(2, '用户名至少 2 个字符')
    .max(32, '用户名最多 32 个字符')
    .regex(/^[a-zA-Z0-9_.-]+$/, '用户名仅支持字母、数字、下划线、连字符和点'),
  password: z.string().min(8, '密码至少 8 位').max(128, '密码最多 128 位'),
});

export const loginSchema = z.object({
  username: z.string().trim().min(1, '请输入用户名'),
  password: z.string().min(1, '请输入密码'),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, '请输入当前密码'),
  newPassword: z.string().min(8, '新密码至少 8 位').max(128, '新密码最多 128 位'),
});

export const createTokenSchema = z.object({
  name: z.string().trim().min(1, '请输入 Token 名称').max(64),
  scope: z.enum(['read', 'write', 'admin']).default('write'),
});

export const entriesQuerySchema = z.object({
  year: z.coerce.number().int().min(1970).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  tag: z.union([z.string(), z.array(z.string())]).optional(),
  tagMode: z.enum(['and', 'or']).default('and'),
  city: z.string().trim().optional(),
  hasMedia: z
    .enum(['true', 'false', '1', '0'])
    .transform((v) => v === 'true' || v === '1')
    .optional(),
  pinned: z
    .enum(['true', 'false', '1', '0'])
    .transform((v) => v === 'true' || v === '1')
    .optional(),
  deleted: z
    .enum(['true', 'false', '1', '0'])
    .transform((v) => v === 'true' || v === '1')
    .optional(),
  q: z.string().trim().optional(),
  cursor: z.string().optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const mapPointsQuerySchema = z.object({
  year: z.coerce.number().int().min(1970).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  tag: z.union([z.string(), z.array(z.string())]).optional(),
  city: z.string().trim().optional(),
});

export const geocodeRequestSchema = z.object({
  query: z.string().trim().min(1, '请输入地点名称').max(200),
  cityHint: z.string().trim().max(64).optional(),
  provider: z.enum(['amap', 'nominatim']).optional(),
});

export const mediaQuerySchema = z.object({
  year: z.coerce.number().int().min(1970).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  tag: z.string().trim().optional(),
  city: z.string().trim().optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(40),
});

export const onThisDayQuerySchema = z.object({
  monthDay: z
    .string()
    .regex(/^\d{2}-\d{2}$/)
    .optional(),
  windowDays: z.coerce.number().int().min(0).max(7).default(0),
});

export const randomEntriesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(20).default(5),
});

export const updateSettingsSchema = z.object({
  siteName: z.string().trim().min(1).max(64).optional(),
  mapTileProvider: z.enum(['amap', 'carto', 'osm']).optional(),
  geocoderProvider: z.enum(['amap', 'nominatim']).optional(),
  backupCron: z.string().trim().min(5).max(64).optional(),
  backupRetentionDays: z.coerce.number().int().min(1).max(365).optional(),
  defaultView: z.enum(['timeline', 'map', 'gallery']).optional(),
});
