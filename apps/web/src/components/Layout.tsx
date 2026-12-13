import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  CalendarHeart,
  Image as ImageIcon,
  LogOut,
  Map as MapIcon,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type { EntryDTO, TagDTO } from '@sandox-memo/shared';
import { useAuth } from '../context/AuthContext.js';
import { useTheme } from '../context/ThemeContext.js';
import { api } from '../lib/api.js';
import { GlobalSearchModal } from './GlobalSearchModal.js';
import { EntryComposerModal } from './EntryComposerModal.js';

const NAV_ITEMS = [
  { to: '/', label: '时间轴', icon: BookOpen, end: true },
  { to: '/on-this-day', label: '那年今日', icon: CalendarHeart, end: false },
  { to: '/gallery', label: '影像时光墙', icon: ImageIcon, end: false },
  { to: '/map', label: '足迹地图', icon: MapIcon, end: false },
  { to: '/insights', label: '数据看板', icon: BarChart3, end: false },
  { to: '/trash', label: '回收站', icon: Trash2, end: false },
  { to: '/settings', label: '设置与备份', icon: Settings, end: false },
];

export const Layout: React.FC = () => {
  const { status, logout } = useAuth();
  const { resolved, setMode } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<EntryDTO | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [tags, setTags] = useState<TagDTO[]>([]);

  const reloadTags = () => {
    api
      .getTags()
      .then((res) => setTags(res.items))
      .catch(() => {});
  };

  useEffect(() => {
    reloadTags();
    const onChanged = () => reloadTags();
    const onEditEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<EntryDTO>).detail;
      if (detail) {
        setEditingEntry(detail);
        setComposerOpen(true);
      }
    };
    window.addEventListener('smemo:entries-changed', onChanged);
    window.addEventListener('smemo:edit-entry', onEditEvent);
    return () => {
      window.removeEventListener('smemo:entries-changed', onChanged);
      window.removeEventListener('smemo:edit-entry', onEditEvent);
    };
  }, []);

  // Global Cmd/Ctrl + K and N shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }
      if (
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'n' &&
        !searchOpen &&
        !composerOpen
      ) {
        const activeTag = (document.activeElement?.tagName ?? '').toLowerCase();
        if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') return;
        e.preventDefault();
        setEditingEntry(null);
        setComposerOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchOpen, composerOpen]);

  const currentNav = NAV_ITEMS.find((item) =>
    item.end ? location.pathname === item.to : location.pathname.startsWith(item.to)
  );

  const toggleTheme = () => {
    setMode(resolved === 'dark' ? 'light' : 'dark');
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#FAFAFA] dark:bg-[#0B0D10] text-[#111827] dark:text-[#F3F4F6]">
      {/* Desktop Left Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 sticky top-0 h-screen border-r border-[#E5E7EB] dark:border-[#232830] bg-white/80 dark:bg-[#13161B]/90 backdrop-blur-md transition-all duration-200 ${
          collapsed ? 'w-[68px]' : 'w-[228px]'
        }`}
      >
        {/* Brand Header */}
        <div className="flex items-center justify-between px-3.5 h-14 border-b border-[#E5E7EB] dark:border-[#232830]">
          <Link to="/" className="flex items-center gap-2.5 min-w-0">
            <img src="/icon.svg" alt="Sandox Memo" className="w-7 h-7 rounded-lg shrink-0" />
            {!collapsed && (
              <span className="font-semibold text-sm tracking-tight truncate">
                {status?.siteName || 'Sandox Memo'}
              </span>
            )}
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-white/[0.06] transition"
            title={collapsed ? '展开侧栏' : '收起侧栏'}
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        {/* Quick Capture & Search Trigger */}
        <div className="px-3 pt-3 pb-2 space-y-2">
          <button
            type="button"
            onClick={() => {
              setEditingEntry(null);
              setComposerOpen(true);
            }}
            className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium shadow-xs transition ${
              collapsed ? 'justify-center' : 'justify-between'
            }`}
            title="写日记 (快捷键 N)"
          >
            <span className="flex items-center gap-2">
              <Plus className="w-3.5 h-3.5 shrink-0" />
              {!collapsed && <span>写日记</span>}
            </span>
            {!collapsed && (
              <kbd className="px-1.5 py-0.5 text-[10px] rounded bg-indigo-500/70 text-indigo-100">
                N
              </kbd>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10]/70 text-xs text-gray-500 hover:border-indigo-400 dark:hover:border-indigo-500 transition ${
              collapsed ? 'justify-center' : 'justify-between'
            }`}
            title="全局搜索 (Ctrl/Cmd + K)"
          >
            <span className="flex items-center gap-2">
              <Search className="w-3.5 h-3.5 shrink-0" />
              {!collapsed && <span>全局搜索...</span>}
            </span>
            {!collapsed && (
              <kbd className="px-1.5 py-0.5 text-[10px] rounded bg-white dark:bg-[#13161B] border border-gray-200 dark:border-gray-700 text-gray-400">
                ⌘K
              </kbd>
            )}
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="px-2.5 py-1 space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm font-medium transition ${
                    collapsed ? 'justify-center' : ''
                  } ${
                    isActive
                      ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                      : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100/80 dark:hover:bg-white/[0.05] hover:text-[#111827] dark:hover:text-[#F3F4F6]'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </NavLink>
            );
          })}
        </nav>

        {/* Popular Tags Quick Access */}
        {!collapsed && tags.length > 0 && (
          <div className="mt-4 px-3 flex-1 overflow-y-auto min-h-0">
            <div className="text-[11px] font-medium uppercase tracking-wider text-gray-400 dark:text-gray-500 px-1.5 mb-1.5">
              常用标签
            </div>
            <div className="space-y-0.5">
              {tags.slice(0, 12).map((tag) => (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => navigate(`/?tags=${encodeURIComponent(tag.name)}`)}
                  className="w-full flex items-center justify-between px-2 py-1.5 rounded-md text-xs text-gray-600 dark:text-gray-400 hover:bg-gray-100/80 dark:hover:bg-white/[0.05] hover:text-indigo-600 dark:hover:text-indigo-300 transition"
                >
                  <span className="truncate">
                    <span className="opacity-50 mr-1">#</span>
                    {tag.name}
                  </span>
                  <span className="text-[11px] text-gray-400 tabular-nums">{tag.entryCount ?? 0}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Footer Controls */}
        <div className="mt-auto p-2.5 border-t border-[#E5E7EB] dark:border-[#232830] flex items-center justify-between gap-1">
          <button
            type="button"
            onClick={toggleTheme}
            className="flex-1 flex items-center justify-center gap-2 py-1.5 px-2 rounded-lg text-xs text-gray-500 hover:bg-gray-100 dark:hover:bg-white/[0.06] transition"
            title="切换深浅色主题"
          >
            {resolved === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            {!collapsed && <span>{resolved === 'dark' ? '浅色模式' : '深色模式'}</span>}
          </button>
          {!collapsed && (
            <button
              type="button"
              onClick={() => void logout()}
              className="p-1.5 rounded-lg text-gray-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition"
              title="退出登录"
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="lg:hidden sticky top-0 z-30 h-13 px-4 flex items-center justify-between bg-white/90 dark:bg-[#13161B]/90 backdrop-blur-md border-b border-[#E5E7EB] dark:border-[#232830]">
        <div className="flex items-center gap-2">
          <img src="/icon.svg" alt="" className="w-6 h-6 rounded-md" />
          <span className="font-semibold text-sm">{currentNav?.label ?? 'Sandox Memo'}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="p-2 rounded-lg text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/[0.06]"
            aria-label="搜索"
          >
            <Search className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            className="p-2 rounded-lg text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/[0.06]"
            aria-label="切换主题"
          >
            {resolved === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-w-0 pb-16 lg:pb-0">
        <Outlet />
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-14 bg-white/95 dark:bg-[#13161B]/95 backdrop-blur-md border-t border-[#E5E7EB] dark:border-[#232830] grid grid-cols-5 items-center px-1">
        {[
          { to: '/', label: '时间轴', icon: BookOpen, end: true },
          { to: '/map', label: '足迹', icon: MapIcon, end: false },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-medium transition ${
                  isActive
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-gray-500 dark:text-gray-400'
                }`
              }
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}

        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={() => {
              setEditingEntry(null);
              setComposerOpen(true);
            }}
            className="w-10 h-10 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white shadow-md flex items-center justify-center transition active:scale-95"
            aria-label="写日记"
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>

        <NavLink
          to="/gallery"
          className={({ isActive }) =>
            `flex flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-medium transition ${
              isActive
                ? 'text-indigo-600 dark:text-indigo-400'
                : 'text-gray-500 dark:text-gray-400'
            }`
          }
        >
          <ImageIcon className="w-4 h-4" />
          <span>影像</span>
        </NavLink>

        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-medium text-gray-500 dark:text-gray-400"
        >
          <Menu className="w-4 h-4" />
          <span>更多</span>
        </button>
      </nav>

      {/* Mobile "More" Drawer */}
      {moreOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-black/40 backdrop-blur-[1px] flex items-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMoreOpen(false);
          }}
        >
          <div className="w-full rounded-t-2xl bg-white dark:bg-[#13161B] border-t border-[#E5E7EB] dark:border-[#232830] p-4 space-y-2">
            <div className="flex items-center justify-between pb-2 border-b border-[#E5E7EB] dark:border-[#232830]">
              <span className="text-sm font-semibold">更多功能</span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="p-1 text-gray-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <Link
              to="/on-this-day"
              onClick={() => setMoreOpen(false)}
              className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-gray-100 dark:hover:bg-white/[0.05] text-sm"
            >
              <CalendarHeart className="w-4 h-4 text-indigo-500" />
              那年今日
            </Link>
            <Link
              to="/insights"
              onClick={() => setMoreOpen(false)}
              className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-gray-100 dark:hover:bg-white/[0.05] text-sm"
            >
              <BarChart3 className="w-4 h-4 text-indigo-500" />
              数据洞察看板
            </Link>
            <Link
              to="/trash"
              onClick={() => setMoreOpen(false)}
              className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-gray-100 dark:hover:bg-white/[0.05] text-sm"
            >
              <Trash2 className="w-4 h-4 text-indigo-500" />
              回收站
            </Link>
            <Link
              to="/settings"
              onClick={() => setMoreOpen(false)}
              className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-gray-100 dark:hover:bg-white/[0.05] text-sm"
            >
              <Settings className="w-4 h-4 text-indigo-500" />
              设置与备份
            </Link>
            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                void logout();
              }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-rose-50 dark:hover:bg-rose-950/30 text-sm text-rose-600 dark:text-rose-400"
            >
              <LogOut className="w-4 h-4" />
              退出登录
            </button>
          </div>
        </div>
      )}

      {/* Global Search Modal */}
      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} tags={tags} />

      {/* Entry Composer Modal (Create / Edit) */}
      <EntryComposerModal
        open={composerOpen}
        editingEntry={editingEntry}
        allTags={tags}
        onClose={() => {
          setComposerOpen(false);
          setEditingEntry(null);
        }}
        onSaved={() => {
          window.dispatchEvent(new Event('smemo:entries-changed'));
        }}
      />
    </div>
  );
};
