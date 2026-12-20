import { useEffect } from 'react';
import { Trophy } from 'lucide-react';
import { useGameStore } from './store/useGameStore';
import { StartScreen } from './components/layout/StartScreen';
import { CreationWizard } from './components/creation/CreationWizard';
import { AppShell } from './components/layout/AppShell';

export default function App() {
  const { game, creationDraft, theme, initialized, hydrateStorage } = useGameStore();

  useEffect(() => {
    void hydrateStorage();
  }, [hydrateStorage]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('light', 'stealth');
    if (theme === 'light') root.classList.add('light');
    if (theme === 'stealth') root.classList.add('stealth');
  }, [theme]);

  if (!initialized) {
    return (
      <div className="min-h-screen pitch-bg flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div
            className="w-12 h-12 rounded-2xl flex items-center justify-center border animate-pulse"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 14%, var(--bg-surface))',
              borderColor: 'color-mix(in srgb, var(--accent-emerald) 40%, transparent)',
              color: 'var(--accent-emerald)',
            }}
          >
            <Trophy className="w-6 h-6" />
          </div>
          <div className="text-base font-bold tracking-tight text-[var(--text-primary)]">
            绿茵生涯 · 职业足球生涯模拟器
          </div>
          <div className="text-xs text-[var(--text-muted)]">正在载入本地数据库...</div>
        </div>
      </div>
    );
  }

  if (game) {
    return <AppShell />;
  }

  if (creationDraft) {
    return <CreationWizard />;
  }

  return <StartScreen />;
}
