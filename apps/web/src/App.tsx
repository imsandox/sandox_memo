import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { ThemeProvider } from './context/ThemeContext.js';
import { AuthProvider, useAuth } from './context/AuthContext.js';
import { LightboxProvider } from './context/LightboxContext.js';
import { Layout } from './components/Layout.js';
import { AuthPage } from './pages/AuthPage.js';
import { TimelinePage } from './pages/TimelinePage.js';
import { OnThisDayPage } from './pages/OnThisDayPage.js';
import { GalleryPage } from './pages/GalleryPage.js';
import { MapPage } from './pages/MapPage.js';
import { InsightsPage } from './pages/InsightsPage.js';
import { TrashPage } from './pages/TrashPage.js';
import { SettingsPage } from './pages/SettingsPage.js';

const AppRoutes: React.FC = () => {
  const { status, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-2 text-gray-400 bg-[#FAFAFA] dark:bg-[#0B0D10]">
        <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
        <span className="text-xs">正在连接 Sandox Memo...</span>
      </div>
    );
  }

  if (!status || !status.initialized || !status.authenticated) {
    return <AuthPage />;
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<TimelinePage />} />
        <Route path="/on-this-day" element={<OnThisDayPage />} />
        <Route path="/gallery" element={<GalleryPage />} />
        <Route path="/map" element={<MapPage />} />
        <Route path="/insights" element={<InsightsPage />} />
        <Route path="/trash" element={<TrashPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
};

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <AuthProvider>
          <LightboxProvider>
            <AppRoutes />
          </LightboxProvider>
        </AuthProvider>
      </BrowserRouter>
    </ThemeProvider>
  );
};
