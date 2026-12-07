import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ShieldCheck, Stethoscope, Building2, SplitSquareHorizontal, Clock } from 'lucide-react';
import { api } from '../services/api';
import { Hospital } from '../types';
import { usePreferences } from '../context/PreferencesContext';

export const LandingPage: React.FC = () => {
  const { t } = usePreferences();
  const [hospitals, setHospitals] = useState<Hospital[]>([]);

  useEffect(() => {
    api.get<Hospital[]>('/api/hospitals').then((r) => setHospitals(r.data)).catch(() => {});
  }, []);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-12">
      {/* Hero Section */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
          <div className="text-xs font-medium text-teal-800 tracking-wide">
            {t('Pre-Visit Clinical Intake · English · Hindi · Hinglish', 'प्री-विज़िट क्लिनिकल इनटेक · अंग्रेज़ी · हिंदी · हिंग्लिश')}
          </div>
          <h1 className="font-display text-3xl sm:text-5xl font-bold text-slate-900 tracking-tight leading-tight text-balance">
            {t(
              'Cut hospital waiting queues before patients leave home.',
              'अस्पताल पहुँचने से पहले ही अपनी जांच और नंबर तैयार रखें।'
            )}
          </h1>
          <p className="text-base sm:text-lg text-slate-600 max-w-2xl leading-relaxed">
            {t(
              'Patients complete an adaptive AI health interview and upload prior lab reports from their phone. Doctors receive a ready one-page summary, emergency red alerts surface immediately, and wait times update live.',
              'मरीज़ घर से ही AI स्वास्थ्य इंटरव्यू और पुरानी रिपोर्ट अपलोड करते हैं। डॉक्टर को एक पेज का सारांश मिलता है और आपातकालीन लक्षणों पर तुरंत अलर्ट जाता है।'
            )}
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              to="/patient"
              className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-800 transition-colors min-h-[44px] whitespace-nowrap shrink-0"
            >
              {t('Patient Check-In', 'मरीज़ चेक-इन')}
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              to="/demo"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 transition-colors min-h-[44px] whitespace-nowrap shrink-0"
            >
              <SplitSquareHorizontal className="w-4 h-4 text-teal-700" />
              {t('Open Split-Screen Demo', 'स्प्लिट-स्क्रीन डेमो देखें')}
            </Link>
          </div>

          <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-xs sm:text-sm text-sky-950">
            <strong>{t('Clinical Safety Notice:', 'क्लिनिकल सुरक्षा सूचना:')}</strong>{' '}
            {t(
              'QueueLess AI never diagnoses or prescribes. It collects pre-visit history and suggests prep tests for your doctor; all medical decisions belong strictly to your licensed physician.',
              'QueueLess AI कभी निदान या दवा नहीं लिखता। यह केवल डॉक्टर के लिए प्रारंभिक जानकारी एकत्र करता है; अंतिम निर्णय डॉक्टर का होता है।'
            )}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-6 flex flex-col justify-between space-y-6">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              {t('Live Participating Hospitals', 'पंजीकृत अस्पताल')}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {t('Select a facility inside Patient Check-In to view real-time doctor queues.', 'रियल-टाइम कतार देखने के लिए मरीज़ चेक-इन खोलें।')}
            </p>
            <div className="mt-4 divide-y divide-slate-100">
              {hospitals.length === 0 ? (
                <div className="py-6 text-sm text-slate-500">Loading hospitals...</div>
              ) : (
                hospitals.map((h) => (
                  <div key={h.id} className="py-3.5 space-y-1">
                    <div className="text-sm font-semibold text-slate-900">{h.name}</div>
                    <div className="text-xs text-slate-600">
                      {h.address} · {h.city}
                    </div>
                    <div className="text-xs font-mono-tabular text-red-700">
                      Emergency: {h.emergencyContact}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 pt-4 border-t border-slate-100 text-center">
            <div>
              <div className="font-mono-tabular text-xl font-bold text-slate-900">15 min</div>
              <div className="text-xs text-slate-500">JWT Access</div>
            </div>
            <div>
              <div className="font-mono-tabular text-xl font-bold text-teal-700">3 Langs</div>
              <div className="text-xs text-slate-500">EN / HI / Hinglish</div>
            </div>
            <div>
              <div className="font-mono-tabular text-xl font-bold text-slate-900">DPDP</div>
              <div className="text-xs text-slate-500">Consent & Export</div>
            </div>
          </div>
        </div>
      </section>

      {/* Portals Grid */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        <Link to="/patient" className="group rounded-2xl border border-slate-200 bg-white p-5 hover:border-teal-600 transition-colors flex flex-col justify-between">
          <div>
            <Clock className="w-5 h-5 text-teal-700" />
            <h3 className="mt-3 font-display text-base font-semibold text-slate-900">Patient PWA</h3>
            <p className="mt-1.5 text-sm text-slate-600">
              OTP login, DPDP consent, AI voice/text intake, lab OCR, QR token, and prescription PDFs.
            </p>
          </div>
          <span className="mt-4 text-xs font-semibold text-teal-700 group-hover:underline">Open Patient Flow →</span>
        </Link>

        <Link to="/doctor" className="group rounded-2xl border border-slate-200 bg-white p-5 hover:border-teal-600 transition-colors flex flex-col justify-between">
          <div>
            <Stethoscope className="w-5 h-5 text-sky-700" />
            <h3 className="mt-3 font-display text-base font-semibold text-slate-900">Doctor Console</h3>
            <p className="mt-1.5 text-sm text-slate-600">
              2FA sign-in, emergency-pinned queue, editable one-page summaries, allergy-checked e-Rx.
            </p>
          </div>
          <span className="mt-4 text-xs font-semibold text-sky-700 group-hover:underline">Open Doctor Portal →</span>
        </Link>

        <Link to="/admin" className="group rounded-2xl border border-slate-200 bg-white p-5 hover:border-teal-600 transition-colors flex flex-col justify-between">
          <div>
            <Building2 className="w-5 h-5 text-slate-700" />
            <h3 className="mt-3 font-display text-base font-semibold text-slate-900">Hospital Admin</h3>
            <p className="mt-1.5 text-sm text-slate-600">
              Doctor verification, reception QR check-in, emergency alert feed, analytics, and audit logs.
            </p>
          </div>
          <span className="mt-4 text-xs font-semibold text-slate-800 group-hover:underline">Open Admin Panel →</span>
        </Link>

        <Link to="/demo" className="group rounded-2xl border border-slate-200 bg-white p-5 hover:border-teal-600 transition-colors flex flex-col justify-between">
          <div>
            <ShieldCheck className="w-5 h-5 text-red-600" />
            <h3 className="mt-3 font-display text-base font-semibold text-slate-900">Live Split Demo</h3>
            <p className="mt-1.5 text-sm text-slate-600">
              Side-by-side Hinglish patient chat, live doctor summary, red-flag trigger, and security proof.
            </p>
          </div>
          <span className="mt-4 text-xs font-semibold text-red-700 group-hover:underline">Launch Split Demo →</span>
        </Link>
      </section>

      {/* Demo Credentials Reference */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="font-display text-base font-semibold text-slate-900">Demo Credentials (Seeded Environment)</h2>
        <p className="mt-1 text-xs text-slate-500">
          In dev mode, OTP codes appear in the UI helper banner (from <code className="font-mono-tabular">X-Dev-Otp</code>) and backend logs.
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-4 font-medium">Role</th>
                <th className="py-2 pr-4 font-medium">Identifier</th>
                <th className="py-2 pr-4 font-medium">Credential</th>
                <th className="py-2 font-medium">Scope</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono-tabular text-slate-800">
              <tr>
                <td className="py-2.5 pr-4 font-sans font-medium">Patient</td>
                <td className="py-2.5 pr-4">+919876543210</td>
                <td className="py-2.5 pr-4">6-digit OTP</td>
                <td className="py-2.5 font-sans text-slate-600">Rahul Sharma (Penicillin allergy, Diabetes)</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-sans font-medium">Doctor (Cardiology)</td>
                <td className="py-2.5 pr-4">dr.patel@queueless.in</td>
                <td className="py-2.5 pr-4">QueueLess@2026 + OTP</td>
                <td className="py-2.5 font-sans text-slate-600">Apex Care Hospital, Bengaluru</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-sans font-medium">Doctor (General Med)</td>
                <td className="py-2.5 pr-4">dr.sharma@queueless.in</td>
                <td className="py-2.5 pr-4">QueueLess@2026 + OTP</td>
                <td className="py-2.5 font-sans text-slate-600">Apex Care Hospital, Bengaluru</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-sans font-medium">Hospital Admin</td>
                <td className="py-2.5 pr-4">admin.blr@queueless.in</td>
                <td className="py-2.5 pr-4">QueueLess@2026</td>
                <td className="py-2.5 font-sans text-slate-600">Apex Care Hospital, Bengaluru</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-sans font-medium">Super Admin</td>
                <td className="py-2.5 pr-4">superadmin@queueless.in</td>
                <td className="py-2.5 pr-4">QueueLess@2026</td>
                <td className="py-2.5 font-sans text-slate-600">All hospitals & admins</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
