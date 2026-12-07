import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import { PWAInstallButton } from './PWAInstallButton';

export const Navbar: React.FC = () => {
  const { session, logout } = useAuth();
  const { lang, setLang, largeText, toggleLargeText, t } = usePreferences();
  const location = useLocation();

  const linkClass = (path: string) =>
    `whitespace-nowrap shrink-0 text-sm font-medium transition-colors ${
      location.pathname === path
        ? 'text-teal-700 underline underline-offset-4'
        : 'text-slate-600 hover:text-slate-900'
    }`;

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
        <Link
          to="/"
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          QueueLess
        </Link>

        <nav className="hidden md:flex items-center gap-6">
          <Link to="/patient" className={linkClass('/patient')}>
            {t('Patient', 'मरीज़')}
          </Link>
          <Link to="/doctor" className={linkClass('/doctor')}>
            {t('Doctor', 'डॉक्टर')}
          </Link>
          <Link to="/admin" className={linkClass('/admin')}>
            {t('Admin', 'प्रशासन')}
          </Link>
          <Link to="/demo" className={linkClass('/demo')}>
            {t('Live Demo', 'लाइव डेमो')}
          </Link>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {session ? (
            <button
              onClick={logout}
              className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              {t('Sign Out', 'लॉग आउट')}
            </button>
          ) : (
            <Link
              to="/patient"
              className="px-4 py-2 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 min-h-[40px] flex items-center"
            >
              {t('Book Visit', 'अपॉइंटमेंट लें')}
            </Link>
          )}
        </div>
      </div>

      {/* Compact mobile nav + accessibility utility strip */}
      <div className="border-t border-slate-100 bg-slate-50/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-1.5 flex items-center justify-between gap-4 overflow-x-auto">
          <div className="flex md:hidden items-center gap-4 text-xs">
            <Link to="/patient" className={linkClass('/patient')}>{t('Patient', 'मरीज़')}</Link>
            <Link to="/doctor" className={linkClass('/doctor')}>{t('Doctor', 'डॉक्टर')}</Link>
            <Link to="/admin" className={linkClass('/admin')}>{t('Admin', 'प्रशासन')}</Link>
            <Link to="/demo" className={linkClass('/demo')}>{t('Demo', 'डेमो')}</Link>
          </div>
          <div className="hidden md:flex items-center gap-2 text-xs text-slate-600">
            <span>{session ? `${session.displayName} · ${session.role}` : t('Pre-visit AI triage for Indian clinics', 'भारतीय अस्पतालों के लिए प्री-विज़िट AI क्लिनिक')}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={toggleLargeText}
              aria-pressed={largeText}
              className={`px-2.5 py-1 rounded-md border text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                largeText
                  ? 'bg-teal-700 border-teal-700 text-white'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {largeText ? 'A+ Large' : 'A+ Text'}
            </button>
            <div className="flex items-center rounded-md border border-slate-200 bg-white p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`px-2 py-0.5 text-xs font-medium rounded transition-colors ${
                  lang === 'en' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLang('hi')}
                className={`px-2 py-0.5 text-xs font-medium rounded transition-colors ${
                  lang === 'hi' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                हिं
              </button>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
};
