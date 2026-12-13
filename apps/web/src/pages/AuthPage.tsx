import React, { useState } from 'react';
import { Lock, ShieldCheck, User } from 'lucide-react';
import { api, ApiError } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.js';

export const AuthPage: React.FC = () => {
  const { status, refresh } = useAuth();
  const isSetup = status ? !status.initialized : false;

  const [username, setUsername] = useState(isSetup ? 'sandox' : '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isSetup && password !== confirmPassword) {
      setError('两次输入的密码不一致');
      return;
    }

    setSubmitting(true);
    try {
      if (isSetup) {
        await api.setup(username.trim(), password);
      } else {
        await api.login(username.trim(), password);
      }
      await refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('网络请求失败，请检查服务是否正常运行');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 bg-[#FAFAFA] dark:bg-[#0B0D10]">
      <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] p-7 shadow-sm">
        <div className="flex flex-col items-center text-center mb-6">
          <img src="/icon.svg" alt="Sandox Memo" className="w-12 h-12 rounded-2xl mb-3 shadow-sm" />
          <h1 className="text-lg font-semibold text-[#111827] dark:text-[#F3F4F6]">
            {isSetup ? '初始化管理员账号' : status?.siteName || 'Sandox Memo'}
          </h1>
          <p className="text-xs text-[#6B7280] dark:text-gray-400 mt-1">
            {isSetup
              ? '首次启动，请创建您的私密个人日记管理员账号'
              : '请登录以访问您的个人时光日记'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-300 mb-1.5">
              用户名
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="sandox"
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10] text-[#111827] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-300 mb-1.5">
              密码
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                autoComplete={isSetup ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isSetup ? '至少 8 位密码' : '输入登录密码'}
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10] text-[#111827] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500"
              />
            </div>
          </div>

          {isSetup && (
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-300 mb-1.5">
                确认密码
              </label>
              <div className="relative">
                <ShieldCheck className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="再次输入密码"
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10] text-[#111827] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500"
                />
              </div>
            </div>
          )}

          {error && (
            <div className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-sm font-medium transition shadow-xs cursor-pointer"
          >
            {submitting ? '请稍候...' : isSetup ? '完成初始化并进入' : '登录'}
          </button>
        </form>
      </div>
    </div>
  );
};
