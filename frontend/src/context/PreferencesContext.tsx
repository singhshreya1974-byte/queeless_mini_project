import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

export type UiLanguage = 'en' | 'hi';

interface Toast {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error' | 'alert';
}

interface PreferencesContextValue {
  lang: UiLanguage;
  setLang: (lang: UiLanguage) => void;
  largeText: boolean;
  toggleLargeText: () => void;
  t: (en: string, hi: string) => string;
  showToast: (message: string, tone?: Toast['tone']) => void;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export const PreferencesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLang] = useState<UiLanguage>('en');
  const [largeText, setLargeText] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(() => {
    document.documentElement.classList.toggle('large-text', largeText);
  }, [largeText]);

  const toggleLargeText = useCallback(() => setLargeText((v) => !v), []);

  const t = useCallback((en: string, hi: string) => (lang === 'hi' ? hi : en), [lang]);

  const showToast = useCallback((message: string, tone: Toast['tone'] = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4200);
  }, []);

  return (
    <PreferencesContext.Provider value={{ lang, setLang, largeText, toggleLargeText, t, showToast }}>
      {children}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto rounded-xl border px-4 py-3 text-sm font-medium shadow-lg transition-transform ${
              toast.tone === 'alert'
                ? 'bg-red-600 border-red-700 text-white'
                : toast.tone === 'error'
                ? 'bg-red-50 border-red-200 text-red-800'
                : toast.tone === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            {toast.message}
          </div>
        ))}
      </div>
    </PreferencesContext.Provider>
  );
};

export function usePreferences() {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error('usePreferences must be used inside PreferencesProvider');
  return ctx;
}
