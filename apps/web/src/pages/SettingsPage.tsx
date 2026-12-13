import React, { useEffect, useState } from 'react';
import {
  Archive,
  Check,
  Copy,
  KeyRound,
  Laptop,
  Lock,
  MapPin,
  Plus,
  Settings as SettingsIcon,
  Tag,
  Trash2,
} from 'lucide-react';
import type {
  ApiTokenDTO,
  AppSettingsDTO,
  GeocoderProvider,
  MapTileProvider,
  SessionDTO,
  TokenScope,
} from '@sandox-memo/shared';
import { api, ApiError } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.js';
import { useTheme, type ThemeMode } from '../context/ThemeContext.js';
import { TagsManagementSection } from '../components/settings/TagsManagementSection.js';
import { PlacesAndGeoSection } from '../components/settings/PlacesAndGeoSection.js';
import { BackupAndMediaSection } from '../components/settings/BackupAndMediaSection.js';
import { ApiSkillGuide } from '../components/settings/ApiSkillGuide.js';

type SettingsTab = 'general' | 'tags' | 'places' | 'backup';

export const SettingsPage: React.FC = () => {
  const { refresh: refreshAuth } = useAuth();
  const { mode: themeMode, setMode: setThemeMode } = useTheme();
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');

  const [settings, setSettings] = useState<AppSettingsDTO | null>(null);
  const [sessions, setSessions] = useState<SessionDTO[]>([]);
  const [tokens, setTokens] = useState<ApiTokenDTO[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Token creation form
  const [tokenName, setTokenName] = useState('');
  const [tokenScope, setTokenScope] = useState<TokenScope>('write');
  const [createdPlainToken, setCreatedPlainToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadAll = async () => {
    const [s, sess, toks] = await Promise.all([
      api.getSettings().catch(() => null),
      api.getSessions().catch(() => ({ items: [] })),
      api.getTokens().catch(() => ({ items: [] })),
    ]);
    if (s) setSettings(s);
    setSessions(sess.items);
    setTokens(toks.items);
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const flash = (message: string, isError = false) => {
    if (isError) {
      setErr(message);
      setMsg(null);
    } else {
      setMsg(message);
      setErr(null);
    }
    setTimeout(() => {
      setMsg(null);
      setErr(null);
    }, 4000);
  };

  const handleSaveSettings = async (patch: Partial<AppSettingsDTO>) => {
    try {
      const updated = await api.updateSettings(patch);
      setSettings(updated);
      await refreshAuth();
      flash('系统设置已保存');
    } catch (e) {
      flash(e instanceof ApiError ? e.message : '保存失败', true);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      await loadAll();
      flash('密码已更新，其他设备会话已自动注销');
    } catch (e) {
      flash(e instanceof ApiError ? e.message : '密码修改失败', true);
    }
  };

  const handleCreateToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenName.trim()) return;
    try {
      const res = await api.createToken(tokenName.trim(), tokenScope);
      setCreatedPlainToken(res.plainToken);
      setTokenName('');
      await loadAll();
      flash('API Token 创建成功，请立即复制保存');
    } catch (e) {
      flash(e instanceof ApiError ? e.message : 'Token 创建失败', true);
    }
  };

  const handleRevokeToken = async (id: string) => {
    try {
      await api.revokeToken(id);
      await loadAll();
      flash('Token 已吊销');
    } catch (e) {
      flash(e instanceof ApiError ? e.message : '吊销失败', true);
    }
  };

  const handleRevokeOthers = async () => {
    try {
      const res = await api.revokeOtherSessions();
      await loadAll();
      flash(`已注销 ${res.revokedCount} 个其他设备会话`);
    } catch (e) {
      flash(e instanceof ApiError ? e.message : '操作失败', true);
    }
  };

  const copyText = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="max-w-[880px] mx-auto px-4 sm:px-6 py-5 lg:py-7 space-y-5">
      <div>
        <h1 className="text-lg font-semibold tracking-tight flex items-center gap-2">
          <SettingsIcon className="w-5 h-5 text-teal-500" />
          设置、管理与备份
        </h1>
        <p className="text-xs text-[#526478] dark:text-gray-400 mt-0.5">
          外观偏好、标签与常用地点管理、安全令牌以及全量备份与恢复
        </p>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-[#DCEAE6] dark:border-[#1F2F36] text-xs">
        {(
          [
            ['general', '常规与安全', SettingsIcon],
            ['tags', '标签管理', Tag],
            ['places', '地点与地理', MapPin],
            ['backup', '备份与媒体', Archive],
          ] as Array<[SettingsTab, string, React.ComponentType<{ className?: string }>]>
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setActiveTab(key)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-t-lg font-medium shrink-0 border-b-2 transition ${
              activeTab === key
                ? 'border-teal-600 text-teal-600 dark:text-teal-400 bg-teal-50/50 dark:bg-teal-950/20'
                : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {msg && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          {err}
        </div>
      )}

      {activeTab === 'tags' && <TagsManagementSection onFlash={flash} />}
      {activeTab === 'places' && <PlacesAndGeoSection onFlash={flash} />}
      {activeTab === 'backup' && (
        <BackupAndMediaSection
          settings={settings}
          onSaveSettings={handleSaveSettings}
          onFlash={flash}
        />
      )}

      {activeTab === 'general' && (
        <div className="space-y-6">
      {/* Appearance & Map Preferences */}
      <section className="rounded-xl bg-white dark:bg-[#111B20] border border-[#DCEAE6] dark:border-[#1F2F36] p-5 space-y-4">
        <h2 className="text-sm font-semibold">界面与地图偏好</h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div>
            <label className="block text-gray-500 dark:text-gray-400 mb-1.5">外观主题</label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['system', '跟随系统'],
                  ['light', '浅色'],
                  ['dark', '深色'],
                ] as Array<[ThemeMode, string]>
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setThemeMode(m)}
                  className={`py-1.5 rounded-lg border font-medium transition ${
                    themeMode === m
                      ? 'bg-teal-600 border-teal-600 text-white'
                      : 'border-[#DCEAE6] dark:border-[#1F2F36] text-gray-600 dark:text-gray-300 hover:border-teal-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {settings && (
            <>
              <div>
                <label className="block text-gray-500 dark:text-gray-400 mb-1.5">
                  默认足迹地图底图（WGS-84）
                </label>
                <select
                  value={settings.mapTileProvider}
                  onChange={(e) =>
                    void handleSaveSettings({
                      mapTileProvider: e.target.value as MapTileProvider,
                    })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-[#DCEAE6] dark:border-[#1F2F36] bg-[#F4FAF8] dark:bg-[#0B1215] text-xs"
                >
                  <option value="amap">高德地图（国内高速）</option>
                  <option value="carto">CartoDB 极简</option>
                  <option value="osm">OpenStreetMap</option>
                </select>
              </div>
              <div>
                <label className="block text-gray-500 dark:text-gray-400 mb-1.5">
                  地理编码服务（地名解析）
                </label>
                <select
                  value={settings.geocoderProvider}
                  onChange={(e) =>
                    void handleSaveSettings({
                      geocoderProvider: e.target.value as GeocoderProvider,
                    })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-[#DCEAE6] dark:border-[#1F2F36] bg-[#F4FAF8] dark:bg-[#0B1215] text-xs"
                >
                  <option value="amap">高德地理编码（国内高精度）</option>
                  <option value="nominatim">OSM Nominatim（免 Key）</option>
                </select>
              </div>
            </>
          )}
        </div>
      </section>

      {/* API Token Management */}
      <section className="rounded-xl bg-white dark:bg-[#111B20] border border-[#DCEAE6] dark:border-[#1F2F36] p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold flex items-center gap-1.5">
            <KeyRound className="w-4 h-4 text-teal-500" />
            API Token（供 CLI / AI Agent Skill 调用）
          </h2>
          <p className="text-xs text-gray-400 mt-0.5">
            明文 Token 仅在创建时展示一次，服务端仅保存 SHA-256 哈希
          </p>
        </div>

        <form onSubmit={handleCreateToken} className="flex flex-col sm:flex-row gap-2 text-xs">
          <input
            type="text"
            value={tokenName}
            onChange={(e) => setTokenName(e.target.value)}
            placeholder="备注名称，如 MacBook CLI / Agent Skill"
            required
            className="flex-1 px-3 py-2 rounded-lg border border-[#DCEAE6] dark:border-[#1F2F36] bg-[#F4FAF8] dark:bg-[#0B1215] focus:outline-none focus:border-teal-500"
          />
          <select
            value={tokenScope}
            onChange={(e) => setTokenScope(e.target.value as TokenScope)}
            className="px-3 py-2 rounded-lg border border-[#DCEAE6] dark:border-[#1F2F36] bg-[#F4FAF8] dark:bg-[#0B1215]"
          >
            <option value="read">read（只读查询）</option>
            <option value="write">write（读写日记）</option>
            <option value="admin">admin（完全控制/备份）</option>
          </select>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1 px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-medium transition"
          >
            <Plus className="w-3.5 h-3.5" />
            创建 Token
          </button>
        </form>

        {createdPlainToken && (
          <div className="rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800/60 p-3.5 space-y-2 text-xs">
            <div className="font-semibold text-teal-900 dark:text-teal-200">
              新 Token 已生成（关闭页面后将无法再次查看明文）：
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 px-2.5 py-1.5 rounded bg-white dark:bg-[#0B1215] border border-teal-200/70 dark:border-teal-900 font-mono text-[11px] break-all">
                {createdPlainToken}
              </code>
              <button
                type="button"
                onClick={() => void copyText(createdPlainToken)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-600 text-white shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? '已复制' : '复制'}
              </button>
            </div>
            <div className="text-[11px] text-gray-600 dark:text-gray-400 font-mono">
              smemo config set --url {window.location.origin} --token {createdPlainToken}
            </div>
          </div>
        )}

        <div className="divide-y divide-[#DCEAE6] dark:divide-[#1F2F36]">
          {tokens.length === 0 ? (
            <div className="py-4 text-xs text-gray-400 text-center">尚未创建 API Token</div>
          ) : (
            tokens.map((tok) => (
              <div key={tok.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{tok.name}</span>
                    <code className="text-[11px] text-gray-400 font-mono">{tok.tokenPrefix}</code>
                    <span className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-white/[0.06] text-[10px] uppercase">
                      {tok.scope}
                    </span>
                    {tok.revokedAt && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 text-[10px]">
                        已吊销
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-gray-400 mt-0.5 tabular-nums">
                    创建于 {tok.createdAt.slice(0, 10)}
                    {tok.lastUsedAt ? ` · 最近使用 ${tok.lastUsedAt.slice(0, 16).replace('T', ' ')}` : ' · 从未使用'}
                  </div>
                </div>
                {!tok.revokedAt && (
                  <button
                    type="button"
                    onClick={() => void handleRevokeToken(tok.id)}
                    className="p-1.5 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition"
                    title="吊销 Token"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>

        <ApiSkillGuide plainToken={createdPlainToken} />
      </section>

      {/* Password & Active Sessions */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <section className="rounded-xl bg-white dark:bg-[#111B20] border border-[#DCEAE6] dark:border-[#1F2F36] p-5 space-y-3">
          <h2 className="text-sm font-semibold flex items-center gap-1.5">
            <Lock className="w-4 h-4 text-teal-500" />
            修改管理员密码
          </h2>
          <form onSubmit={handleChangePassword} className="space-y-3 text-xs">
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="当前密码"
              className="w-full px-3 py-2 rounded-lg border border-[#DCEAE6] dark:border-[#1F2F36] bg-[#F4FAF8] dark:bg-[#0B1215]"
            />
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="新密码（至少 8 位）"
              className="w-full px-3 py-2 rounded-lg border border-[#DCEAE6] dark:border-[#1F2F36] bg-[#F4FAF8] dark:bg-[#0B1215]"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-medium transition"
            >
              更新密码
            </button>
          </form>
        </section>

        <section className="rounded-xl bg-white dark:bg-[#111B20] border border-[#DCEAE6] dark:border-[#1F2F36] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <Laptop className="w-4 h-4 text-teal-500" />
              活跃登录设备（{sessions.length}）
            </h2>
            {sessions.length > 1 && (
              <button
                type="button"
                onClick={() => void handleRevokeOthers()}
                className="text-xs text-rose-600 dark:text-rose-400 hover:underline"
              >
                注销其他设备
              </button>
            )}
          </div>
          <div className="space-y-2 max-h-48 overflow-y-auto text-xs">
            {sessions.map((s) => (
              <div
                key={s.id}
                className="p-2.5 rounded-lg bg-[#F4FAF8] dark:bg-white/[0.03] border border-gray-100 dark:border-white/5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium truncate max-w-[200px]">
                    {s.userAgent?.slice(0, 48) || '未知浏览器'}
                  </span>
                  {s.isCurrent && (
                    <span className="px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-300 text-[10px]">
                      当前设备
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-gray-400 mt-1 tabular-nums">
                  登录于 {s.createdAt.slice(0, 16).replace('T', ' ')}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
        </div>
      )}
    </div>
  );
};
