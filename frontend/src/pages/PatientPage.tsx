import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Mic, MicOff, Send, Upload, AlertTriangle, Download, Trash2, CheckCircle2, FileText } from 'lucide-react';
import { api, extractErrorMessage, getAccessToken } from '../services/api';
import { connectStompTopic } from '../services/ws';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import {
  AuthSession,
  ChatMessage,
  DoctorSummary,
  Hospital,
  PatientProfile,
  QueuePosition,
  ReminderItem,
  SuggestedTest,
  UploadedReport,
} from '../types';

type Step = 'LOGIN' | 'CONSENT' | 'BOOK' | 'PROFILE' | 'INTERVIEW' | 'QUEUE';

export const PatientPage: React.FC = () => {
  const { session, setSessionFromAuth, updateConsentState, logout } = useAuth();
  const { t, showToast } = usePreferences();

  const [tab, setTab] = useState<'VISIT' | 'TIMELINE'>('VISIT');
  const [step, setStep] = useState<Step>('LOGIN');

  // Login state
  const [phone, setPhone] = useState('+919876543210');
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // DPDP Consent
  const [consentChecked, setConsentChecked] = useState(false);

  // Hospital & Doctor selection
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [selectedHospitalId, setSelectedHospitalId] = useState<number>(1);
  const [departmentFilter, setDepartmentFilter] = useState<string>('ALL');
  const [doctors, setDoctors] = useState<DoctorSummary[]>([]);
  const [selectedDoctorId, setSelectedDoctorId] = useState<number | null>(null);
  const [interviewLang, setInterviewLang] = useState<'English' | 'Hindi' | 'Hinglish'>('Hinglish');

  // Patient Profile
  const [profile, setProfile] = useState<PatientProfile>({
    id: 0,
    name: '',
    gender: 'Male',
    dob: '1990-01-01',
    email: '',
    phone: '',
    allergies: '',
    chronicConditions: '',
    consentGiven: false,
  });

  // Active visit & interview
  const [visit, setVisit] = useState<QueuePosition | null>(null);
  const [transcript, setTranscript] = useState<ChatMessage[]>([]);
  const [quickReplies, setQuickReplies] = useState<string[]>([]);
  const [suggestedTests, setSuggestedTests] = useState<SuggestedTest[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [interviewComplete, setInterviewComplete] = useState(false);
  const [reports, setReports] = useState<UploadedReport[]>([]);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [wsConnected, setWsConnected] = useState(false);
  const [listening, setListening] = useState(false);

  // Timeline & reminders
  const [timeline, setTimeline] = useState<Array<Record<string, unknown>>>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    api.get<Hospital[]>('/api/hospitals').then((r) => {
      setHospitals(r.data);
      if (r.data.length > 0) setSelectedHospitalId(r.data[0].id);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedHospitalId) return;
    api
      .get<DoctorSummary[]>(`/api/hospitals/${selectedHospitalId}/doctors`)
      .then((r) => setDoctors(r.data))
      .catch(() => {});
  }, [selectedHospitalId]);

  useEffect(() => {
    if (!session || session.role !== 'PATIENT') {
      setStep('LOGIN');
      return;
    }
    api
      .get<PatientProfile>('/api/patient/profile')
      .then((r) => {
        setProfile(r.data);
        if (!r.data.consentGiven) {
          setStep('CONSENT');
        } else if (!visit) {
          setStep('BOOK');
        }
      })
      .catch(() => {});
    loadTimelineAndReminders();
  }, [session]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript]);

  useEffect(() => {
    if (!visit) return;
    const payload = JSON.stringify({ visitId: visit.visitId, tokenNo: visit.tokenNo });
    QRCode.toDataURL(payload, { width: 180, margin: 1 }).then(setQrDataUrl).catch(() => {});
  }, [visit?.visitId, visit?.tokenNo]);

  // Live WebSocket subscription for patient's own queue position
  useEffect(() => {
    if (!session || session.role !== 'PATIENT' || !profile.id) return;
    const handle = connectStompTopic(
      [`/topic/patient/${profile.id}/queue`],
      (_topic, data) => {
        const pos = data as QueuePosition;
        if (visit && pos.visitId === visit.visitId) {
          setVisit(pos);
        }
      },
      setWsConnected
    );
    return () => handle.disconnect();
  }, [session?.userId, profile.id, visit?.visitId]);

  const loadTimelineAndReminders = async () => {
    try {
      const [tRes, rRes] = await Promise.all([
        api.get('/api/patient/timeline'),
        api.get<ReminderItem[]>('/api/patient/reminders'),
      ]);
      setTimeline(tRes.data);
      setReminders(rRes.data);
    } catch {
      // ignore if consent not yet given
    }
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.post('/api/auth/patient/send-otp', { phone });
      const devOtp = res.headers['x-dev-otp'];
      if (devOtp) setDevOtpHint(devOtp);
      setOtpSent(true);
      showToast('6-digit OTP sent to your phone', 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.post<AuthSession>('/api/auth/patient/verify-otp', { phone, otp });
      setSessionFromAuth(res.data);
      showToast('Signed in successfully', 'success');
      setStep(res.data.consentGiven ? 'BOOK' : 'CONSENT');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptConsent = async () => {
    if (!consentChecked) {
      showToast('Please review and tick the DPDP consent box first', 'error');
      return;
    }
    setBusy(true);
    try {
      await api.post('/api/patient/consent', { accepted: true });
      updateConsentState(true);
      setProfile((p) => ({ ...p, consentGiven: true }));
      showToast('Consent recorded under India DPDP Act', 'success');
      setStep('BOOK');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleContinueFromDoctor = () => {
    if (!selectedDoctorId) {
      showToast('Please choose a doctor to continue', 'error');
      return;
    }
    setStep('PROFILE');
  };

  const handleSaveProfileAndStartVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDoctorId) return;
    setBusy(true);
    try {
      await api.put('/api/patient/profile', {
        name: profile.name,
        gender: profile.gender,
        dob: profile.dob,
        email: profile.email,
        allergies: profile.allergies,
        chronicConditions: profile.chronicConditions,
      });
      const visitRes = await api.post<QueuePosition>('/api/patient/visits', {
        hospitalId: selectedHospitalId,
        doctorId: selectedDoctorId,
        language: interviewLang,
      });
      setVisit(visitRes.data);
      const details = await api.get(`/api/patient/visits/${visitRes.data.visitId}`);
      setTranscript(details.data.interview?.transcript || []);
      setQuickReplies(
        interviewLang === 'Hinglish'
          ? ['2 din se bukhar hai', 'Sar dard aur kamzori hai', 'Pet mein dard hai']
          : interviewLang === 'Hindi'
          ? ['दो दिन से बुखार है', 'सिर दर्द और कमज़ोरी है', 'पेट में दर्द है']
          : ['Fever for 2 days', 'Headache and fatigue', 'Chest discomfort']
      );
      setStep('INTERVIEW');
      showToast(`Token #${visitRes.data.tokenNo} reserved`, 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const sendInterviewMessage = async (msgText: string) => {
    if (!visit || !msgText.trim()) return;
    const text = msgText.trim();
    setChatInput('');
    setTranscript((prev) => [...prev, { role: 'user', content: text }]);
    setBusy(true);
    try {
      const res = await api.post(`/api/patient/visits/${visit.visitId}/interview`, {
        message: text,
        language: interviewLang,
      });
      const d = res.data;
      setTranscript(d.transcript || []);
      setQuickReplies(d.quickReplies || []);
      setSuggestedTests(d.suggestedTests || []);
      setInterviewComplete(Boolean(d.interviewComplete));
      if (d.redFlag) {
        setVisit((prev) =>
          prev
            ? {
                ...prev,
                redFlag: true,
                redFlagReason: d.redFlagReason,
                priority: 'EMERGENCY',
              }
            : prev
        );
        showToast('EMERGENCY ALERT: Proceed to the hospital emergency desk immediately!', 'alert');
      }
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadReport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !visit) return;
    if (file.size > 10 * 1024 * 1024) {
      showToast('File exceeds 10 MB limit', 'error');
      return;
    }
    const form = new FormData();
    form.append('file', file);
    setBusy(true);
    try {
      const res = await api.post<UploadedReport>(`/api/patient/visits/${visit.visitId}/reports`, form);
      setReports((prev) => [res.data, ...prev]);
      showToast(`Report processed (${res.data.flaggedValues.length} flagged values)`, 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const toggleVoiceInput = () => {
    const SpeechRec = (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
      .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      showToast('Voice input is not supported in this browser', 'error');
      return;
    }

    const rec = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
    };
    rec.lang = interviewLang === 'Hindi' ? 'hi-IN' : 'en-IN';
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (event) => {
      const spoken = event.results[0]?.[0]?.transcript;
      if (spoken) setChatInput((prev) => (prev ? `${prev} ${spoken}` : spoken));
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  };

  const downloadPrescriptionPdf = async (visitId: number) => {
    try {
      const res = await api.get(`/api/patient/visits/${visitId}/prescription/pdf`, {
        responseType: 'blob',
        headers: { Authorization: `Bearer ${getAccessToken()}` },
      });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `prescription-${visitId}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const handleFeedback = async (reminderId: number, feedback: string) => {
    try {
      const res = await api.post(`/api/patient/reminders/${reminderId}/feedback`, { feedback });
      showToast(
        res.data.alertTriggered
          ? 'Doctor has been notified that you feel worse.'
          : 'Thank you for updating your care team.',
        res.data.alertTriggered ? 'alert' : 'success'
      );
      loadTimelineAndReminders();
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const handleExportData = async () => {
    try {
      const res = await api.get('/api/patient/export');
      const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `queueless-my-data.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const handleDeleteAccount = async () => {
    try {
      await api.delete('/api/patient/account');
      await logout();
      showToast('Your personal health data and account have been deleted.', 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const departments = ['ALL', ...Array.from(new Set(doctors.map((d) => d.department)))];
  const filteredDoctors =
    departmentFilter === 'ALL' ? doctors : doctors.filter((d) => d.department === departmentFilter);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Top Clinical Disclaimer */}
      <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs sm:text-sm text-sky-950">
        {t(
          'Medical Disclaimer: QueueLess AI only collects pre-visit history and suggests possible prep tests. It never diagnoses or prescribes; your doctor decides.',
          'चिकित्सा अस्वीकरण: QueueLess AI केवल डॉक्टर से पहले जानकारी एकत्र करता है। यह कभी निदान या दवा नहीं लिखता; अंतिम निर्णय डॉक्टर का होता है।'
        )}
      </div>

      {/* Mode Switcher if logged in */}
      {session?.role === 'PATIENT' && (
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 pb-3">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100">
            <button
              type="button"
              onClick={() => setTab('VISIT')}
              className={`px-4 py-2 text-xs sm:text-sm font-medium rounded-md transition-colors min-h-[40px] ${
                tab === 'VISIT' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t('Current Visit', 'वर्तमान विज़िट')}
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('TIMELINE');
                loadTimelineAndReminders();
              }}
              className={`px-4 py-2 text-xs sm:text-sm font-medium rounded-md transition-colors min-h-[40px] ${
                tab === 'TIMELINE' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t('Health Timeline & Data', 'स्वास्थ्य इतिहास')}
            </button>
          </div>
          <div className="text-xs text-slate-500 font-mono-tabular">
            {profile.phone}
          </div>
        </div>
      )}

      {/* TIMELINE TAB */}
      {session?.role === 'PATIENT' && tab === 'TIMELINE' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              {t('3-Day Follow-Up & Medicine Reminders', 'फॉलो-अप और दवा रिमाइंडर')}
            </h2>
            {reminders.length === 0 ? (
              <p className="text-sm text-slate-500">No reminders scheduled yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {reminders.map((r) => (
                  <div key={r.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-medium text-teal-800">{r.type.replace(/_/g, ' ')}</div>
                      <div className="text-sm text-slate-800 mt-0.5">{r.message}</div>
                      {r.patientFeedback && (
                        <div className="text-xs text-slate-500 mt-1">Your response: {r.patientFeedback}</div>
                      )}
                    </div>
                    {r.type === 'FOLLOW_UP_CHECKIN' && !r.patientFeedback && (
                      <div className="flex items-center gap-2 shrink-0">
                        {['Better', 'Same', 'Worse'].map((opt) => (
                          <button
                            key={opt}
                            onClick={() => handleFeedback(r.id, opt)}
                            className={`px-3 py-1.5 rounded-lg border text-xs font-medium min-h-[40px] ${
                              opt === 'Worse'
                                ? 'border-red-200 bg-red-50 text-red-800 hover:bg-red-100'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              {t('Past & Active Visits', 'पिछले और सक्रिय विज़िट')}
            </h2>
            {timeline.length === 0 ? (
              <p className="text-sm text-slate-500">No visits recorded yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {timeline.map((item) => {
                  const vid = Number(item.visitId);
                  return (
                    <div key={vid} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="text-sm font-semibold text-slate-900">
                          {String(item.doctorName)} · {String(item.department)}
                        </div>
                        <div className="text-xs text-slate-500">
                          {String(item.hospitalName)} · Token #{String(item.tokenNo)} · {String(item.status)}
                        </div>
                        {Boolean(item.summary) && (
                          <p className="text-xs text-slate-600 line-clamp-2 max-w-xl">{String(item.summary)}</p>
                        )}
                      </div>
                      {Boolean(item.hasPrescription) && (
                        <button
                          onClick={() => downloadPrescriptionPdf(vid)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 min-h-[40px] shrink-0"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Prescription PDF
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">India DPDP Act Data Controls</h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Download a complete JSON copy of your medical records or permanently erase your account.
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                onClick={handleExportData}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 min-h-[44px]"
              >
                <Download className="w-4 h-4" />
                Download My Data
              </button>
              <button
                onClick={handleDeleteAccount}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 min-h-[44px]"
              >
                <Trash2 className="w-4 h-4" />
                Delete Account
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VISIT WORKFLOW */}
      {tab === 'VISIT' && (
        <>
          {/* STEP 1: OTP LOGIN */}
          {step === 'LOGIN' && (
            <div className="max-w-md mx-auto rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
              <div>
                <h1 className="font-display text-xl font-bold text-slate-900">
                  {t('Patient Phone Verification', 'फ़ोन नंबर सत्यापन')}
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  {t('Sign in with your mobile number via 6-digit OTP.', '6-अंकों के OTP से सुरक्षित लॉगिन करें।')}
                </p>
              </div>

              {!otpSent ? (
                <form onSubmit={handleSendOtp} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Mobile Number</label>
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+919876543210"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono-tabular focus:outline-none focus:ring-2 focus:ring-teal-600 min-h-[44px]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full rounded-xl bg-teal-700 py-3 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 min-h-[44px]"
                  >
                    {busy ? 'Sending...' : t('Send 6-Digit OTP', 'OTP भेजें')}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleVerifyOtp} className="space-y-4">
                  {devOtpHint && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                      Dev Preview OTP: <strong className="font-mono-tabular text-sm">{devOtpHint}</strong>
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Enter 6-Digit OTP</label>
                    <input
                      type="text"
                      required
                      maxLength={6}
                      value={otp}
                      onChange={(e) => setOtp(e.target.value)}
                      placeholder="123456"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-center text-lg font-mono-tabular tracking-widest focus:outline-none focus:ring-2 focus:ring-teal-600 min-h-[48px]"
                    />
                  </div>
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setOtpSent(false);
                        setOtp('');
                      }}
                      className="w-1/3 rounded-xl border border-slate-300 py-3 text-sm font-medium text-slate-700 min-h-[44px]"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="w-2/3 rounded-xl bg-teal-700 py-3 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 min-h-[44px]"
                    >
                      {busy ? 'Verifying...' : t('Verify & Continue', 'सत्यापित करें')}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* STEP 2: DPDP CONSENT */}
          {step === 'CONSENT' && (
            <div className="max-w-2xl mx-auto rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
              <h1 className="font-display text-xl font-bold text-slate-900">
                {t('Digital Personal Data Protection (DPDP Act) Consent', 'डेटा सुरक्षा (DPDP अधिनियम) सहमति')}
              </h1>
              <div className="space-y-3 text-sm text-slate-700 leading-relaxed">
                <p>
                  <strong>What we collect:</strong> Your phone number, name, age/DOB, gender, allergies, chronic conditions, pre-visit symptom chat, and uploaded lab reports.
                </p>
                <p>
                  <strong>Why we collect it:</strong> Solely to prepare a structured one-page summary for your chosen doctor, predict clinic wait time, detect urgent red-flag symptoms, and deliver your prescription PDF.
                </p>
                <p>
                  <strong>Your rights:</strong> You may download a complete copy of your records or permanently delete your account at any time from the Health Timeline tab.
                </p>
              </div>
              <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(e) => setConsentChecked(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-teal-700"
                />
                <span className="text-sm text-slate-800">
                  I consent to QueueLess processing my health details for pre-visit triage and clinical consultation at my chosen hospital.
                </span>
              </label>
              <button
                onClick={handleAcceptConsent}
                disabled={busy}
                className="w-full rounded-xl bg-teal-700 py-3 text-sm font-semibold text-white hover:bg-teal-800 min-h-[44px]"
              >
                {busy ? 'Saving...' : t('Accept & Choose Hospital', 'सहमति दें और आगे बढ़ें')}
              </button>
            </div>
          )}

          {/* STEP 3: CHOOSE HOSPITAL & DOCTOR */}
          {step === 'BOOK' && (
            <div className="space-y-6">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  {t('1. Select Hospital & Department', '1. अस्पताल और विभाग चुनें')}
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {hospitals.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => {
                        setSelectedHospitalId(h.id);
                        setSelectedDoctorId(null);
                      }}
                      className={`text-left rounded-xl border p-4 transition-colors min-h-[44px] ${
                        selectedHospitalId === h.id
                          ? 'border-teal-700 bg-teal-50/50'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="font-semibold text-sm text-slate-900">{h.name}</div>
                      <div className="text-xs text-slate-600 mt-0.5">{h.address} · {h.city}</div>
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2">
                  {departments.map((dept) => (
                    <button
                      key={dept}
                      type="button"
                      onClick={() => setDepartmentFilter(dept)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors min-h-[36px] ${
                        departmentFilter === dept
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {dept}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h2 className="font-display text-lg font-semibold text-slate-900">
                    {t('2. Choose Doctor & Interview Language', '2. डॉक्टर और भाषा चुनें')}
                  </h2>
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 self-start">
                    {(['English', 'Hindi', 'Hinglish'] as const).map((l) => (
                      <button
                        key={l}
                        type="button"
                        onClick={() => setInterviewLang(l)}
                        className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                          interviewLang === l ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                        }`}
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {filteredDoctors.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setSelectedDoctorId(d.id)}
                      className={`text-left rounded-xl border p-4 transition-colors ${
                        selectedDoctorId === d.id
                          ? 'border-teal-700 bg-teal-50/60'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-sm font-semibold text-slate-900">{d.name}</div>
                      <div className="text-xs text-teal-800 mt-0.5">{d.department}</div>
                      <div className="mt-2 text-xs text-slate-600 font-mono-tabular">
                        Queue: {d.queueLength} waiting · ~{d.estimatedWaitMinutes} min wait
                      </div>
                      <div className="mt-1 text-xs text-slate-500">
                        {d.schedule?.slots || '09:00-14:00'}
                      </div>
                    </button>
                  ))}
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={handleContinueFromDoctor}
                    className="rounded-xl bg-teal-700 px-6 py-3 text-sm font-semibold text-white hover:bg-teal-800 min-h-[44px]"
                  >
                    {t('Continue to Patient Details →', 'आगे बढ़ें →')}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: REGISTRATION FORM */}
          {step === 'PROFILE' && (
            <form onSubmit={handleSaveProfileAndStartVisit} className="max-w-2xl mx-auto rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-slate-900">
                  {t('Patient Details', 'मरीज़ का विवरण')}
                </h2>
                <button type="button" onClick={() => setStep('BOOK')} className="text-xs text-slate-600 underline">
                  Change Doctor
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
                  <input
                    required
                    value={profile.name}
                    onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Gender *</label>
                  <select
                    value={profile.gender || 'Male'}
                    onChange={(e) => setProfile({ ...profile, gender: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm min-h-[44px] bg-white"
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date of Birth *</label>
                  <input
                    type="date"
                    required
                    value={profile.dob || '1990-01-01'}
                    onChange={(e) => setProfile({ ...profile, dob: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-mono-tabular min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email (for Prescription PDF)</label>
                  <input
                    type="email"
                    value={profile.email}
                    onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                    placeholder="patient@example.in"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Known Allergies</label>
                <input
                  value={profile.allergies}
                  onChange={(e) => setProfile({ ...profile, allergies: e.target.value })}
                  placeholder="e.g., Penicillin, Sulfa, None"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Chronic Conditions</label>
                <input
                  value={profile.chronicConditions}
                  onChange={(e) => setProfile({ ...profile, chronicConditions: e.target.value })}
                  placeholder="e.g., Type 2 Diabetes, Hypertension"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm min-h-[44px]"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-teal-700 py-3 text-sm font-semibold text-white hover:bg-teal-800 min-h-[44px]"
              >
                {busy ? 'Creating Token...' : t('Start Pre-Visit AI Interview →', 'AI स्वास्थ्य इंटरव्यू शुरू करें →')}
              </button>
            </form>
          )}

          {/* STEP 5 & 6: AI INTERVIEW + REPORT UPLOAD + SUBMIT TO LIVE QUEUE */}
          {(step === 'INTERVIEW' || step === 'QUEUE') && visit && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left: AI Interview + Report Upload */}
              <div className="lg:col-span-7 space-y-4">
                {visit.redFlag && (
                  <div className="rounded-2xl border border-red-300 bg-red-600 p-5 text-white space-y-2">
                    <div className="flex items-center gap-2 font-display text-base font-bold">
                      <AlertTriangle className="w-5 h-5" />
                      EMERGENCY: Go to the emergency desk now!
                    </div>
                    <p className="text-sm text-red-50">
                      Detected alert: {visit.redFlagReason}. Your visit has been pinned at the top of {visit.doctorName}'s queue and reception has been alerted.
                    </p>
                    <div className="text-sm font-mono-tabular font-semibold">
                      Hospital Emergency Desk: {visit.hospitalEmergencyContact}
                    </div>
                  </div>
                )}

                <div className="rounded-2xl border border-slate-200 bg-white flex flex-col h-[470px]">
                  <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-sm font-semibold text-slate-900">
                        Pre-Visit AI Interview · {interviewLang}
                      </h2>
                      <p className="text-xs text-slate-500">
                        {visit.doctorName} · {visit.department}
                      </p>
                    </div>
                    <select
                      value={interviewLang}
                      onChange={(e) => setInterviewLang(e.target.value as 'English' | 'Hindi' | 'Hinglish')}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs bg-white"
                    >
                      <option value="English">English</option>
                      <option value="Hindi">Hindi</option>
                      <option value="Hinglish">Hinglish</option>
                    </select>
                  </div>

                  <div className="flex-1 overflow-y-auto p-4 space-y-3">
                    {transcript.map((m, idx) => (
                      <div
                        key={idx}
                        className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                            m.role === 'user'
                              ? 'bg-teal-700 text-white'
                              : 'bg-slate-100 text-slate-900'
                          }`}
                        >
                          {m.content}
                        </div>
                      </div>
                    ))}
                    <div ref={chatEndRef} />
                  </div>

                  {quickReplies.length > 0 && !visit.redFlag && (
                    <div className="px-4 py-2 border-t border-slate-100 flex flex-wrap gap-2">
                      {quickReplies.map((qr) => (
                        <button
                          key={qr}
                          type="button"
                          disabled={busy}
                          onClick={() => sendInterviewMessage(qr)}
                          className="px-3 py-1.5 rounded-lg border border-teal-200 bg-teal-50 text-xs font-medium text-teal-800 hover:bg-teal-100 min-h-[36px]"
                        >
                          {qr}
                        </button>
                      ))}
                    </div>
                  )}

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      sendInterviewMessage(chatInput);
                    }}
                    className="p-3 border-t border-slate-200 flex items-center gap-2"
                  >
                    <button
                      type="button"
                      onClick={toggleVoiceInput}
                      title="Voice input"
                      className={`p-2.5 rounded-xl border min-h-[44px] min-w-[44px] flex items-center justify-center ${
                        listening ? 'border-red-400 bg-red-50 text-red-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    </button>
                    <input
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      disabled={busy || visit.redFlag}
                      placeholder={t('Describe your symptoms...', 'अपने लक्षण लिखें या बोलें...')}
                      className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                    />
                    <button
                      type="submit"
                      disabled={busy || !chatInput.trim() || visit.redFlag}
                      className="p-2.5 rounded-xl bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 min-h-[44px] min-w-[44px] flex items-center justify-center"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                </div>

                {/* Lab Report Upload */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-sm font-semibold text-slate-900">
                        Upload Prior Lab Reports (PDF / JPG / PNG, max 10 MB)
                      </h3>
                      <p className="text-xs text-slate-500">
                        OCR extracts key biomarkers and highlights abnormal values for your doctor.
                      </p>
                    </div>
                    <label className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer min-h-[44px] shrink-0">
                      <Upload className="w-4 h-4 text-teal-700" />
                      Upload Report
                      <input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={handleUploadReport} className="hidden" />
                    </label>
                  </div>

                  {reports.map((r) => (
                    <div key={r.id} className="border-t border-slate-100 pt-3 space-y-2">
                      <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
                        <FileText className="w-3.5 h-3.5" />
                        Report #{r.id} · {r.flaggedValues.length} abnormal parameter(s)
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 text-slate-500">
                              <th className="py-1.5 pr-3">Parameter</th>
                              <th className="py-1.5 pr-3">Value</th>
                              <th className="py-1.5 pr-3">Reference</th>
                              <th className="py-1.5">Flag</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 font-mono-tabular">
                            {r.extractedValues.map((m, i) => (
                              <tr key={i} className={m.status !== 'NORMAL' ? 'bg-red-50 text-red-900 font-semibold' : 'text-slate-700'}>
                                <td className="py-1.5 pr-3 font-sans">{m.name}</td>
                                <td className="py-1.5 pr-3">{m.value} {m.unit}</td>
                                <td className="py-1.5 pr-3">{m.range}</td>
                                <td className="py-1.5">{m.status}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Right: Live Digital Token, QR Check-in & Suggested Prep Tests */}
              <div className="lg:col-span-5 space-y-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs text-slate-500">Digital Queue Token</div>
                      <div className="font-mono-tabular text-3xl font-bold text-slate-900">
                        #{visit.tokenNo}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs text-slate-500">
                        {wsConnected ? 'Live Queue Sync' : 'Queue Status'}
                      </div>
                      <div className={`text-sm font-semibold ${visit.priority === 'EMERGENCY' ? 'text-red-700' : 'text-teal-700'}`}>
                        {visit.priority} · {visit.status}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                    <div>
                      <div className="text-xs text-slate-500">Queue Position</div>
                      <div className="font-mono-tabular text-xl font-bold text-slate-900">
                        {visit.positionInQueue || 1}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Est. Wait Time</div>
                      <div className="font-mono-tabular text-xl font-bold text-teal-700">
                        {visit.estimatedWaitMinutes} min
                      </div>
                    </div>
                  </div>

                  {visit.leaveNow && !visit.redFlag && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-900">
                      Leave Now: Your turn is approaching. Please head to {visit.hospitalName} reception for QR check-in.
                    </div>
                  )}

                  {qrDataUrl && (
                    <div className="pt-2 flex flex-col items-center gap-2 border-t border-slate-100">
                      <img src={qrDataUrl} alt="Visit Check-in QR Code" className="w-40 h-40 rounded-lg border border-slate-200" />
                      <div className="text-xs text-slate-500 font-mono-tabular">
                        Visit ID: {visit.visitId} · Show at reception desk
                      </div>
                    </div>
                  )}

                  {step === 'INTERVIEW' && (
                    <button
                      type="button"
                      onClick={() => setStep('QUEUE')}
                      className="w-full rounded-xl bg-slate-900 py-3 text-xs sm:text-sm font-semibold text-white hover:bg-slate-800 min-h-[44px]"
                    >
                      {interviewComplete ? 'Confirm & View Live Queue Ticket' : 'Proceed with Current Summary'}
                    </button>
                  )}
                </div>

                {suggestedTests.length > 0 && (
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                    <h3 className="font-display text-sm font-semibold text-slate-900">
                      Your doctor may ask for these tests
                    </h3>
                    <p className="text-xs text-slate-500">
                      Suggested pre-visit preparations only — not a medical diagnosis.
                    </p>
                    <ul className="divide-y divide-slate-100">
                      {suggestedTests.map((st, idx) => (
                        <li key={idx} className="py-2.5">
                          <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
                            <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
                            {st.test}
                          </div>
                          <p className="text-xs text-slate-600 mt-0.5 pl-6">{st.reason}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
