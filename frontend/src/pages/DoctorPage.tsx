import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, Clock, Download, FileText, Plus, Trash2, UserCheck, XCircle } from 'lucide-react';
import { api, extractErrorMessage, getAccessToken } from '../services/api';
import { connectStompTopic } from '../services/ws';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import { AuthSession, Hospital, MedicineItem, QueueEntry, UploadedReport } from '../types';

export const DoctorPage: React.FC = () => {
  const { session, setSessionFromAuth } = useAuth();
  const { showToast } = usePreferences();

  // Auth / Registration
  const [authTab, setAuthTab] = useState<'LOGIN' | 'REGISTER'>('LOGIN');
  const [email, setEmail] = useState('dr.patel@queueless.in');
  const [password, setPassword] = useState('QueueLess@2026');
  const [otpStep, setOtpStep] = useState(false);
  const [otp, setOtp] = useState('');
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [regForm, setRegForm] = useState({
    name: '',
    email: '',
    password: '',
    hospitalId: 1,
    department: 'General Medicine',
    registrationNumber: '',
  });
  const [busy, setBusy] = useState(false);

  // Dashboard state
  const [doctorInfo, setDoctorInfo] = useState<{
    doctorId: number;
    doctorName: string;
    department: string;
    hospitalName: string;
    avgConsultMinutes: number;
  } | null>(null);
  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [stats, setStats] = useState({ waitingCount: 0, completedCount: 0, emergencyCount: 0, avgConsultMinutes: 8 });
  const [selectedVisitId, setSelectedVisitId] = useState<number | null>(null);
  const [reports, setReports] = useState<UploadedReport[]>([]);
  const [history, setHistory] = useState<Array<Record<string, unknown>>>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [liveAlert, setLiveAlert] = useState<{ patientName: string; reason: string; tokenNo: number } | null>(null);

  // Summary edit & consultation notes
  const [summaryEdited, setSummaryEdited] = useState('');
  const [consultationNotes, setConsultationNotes] = useState('');

  // Prescription builder
  const [medicines, setMedicines] = useState<MedicineItem[]>([
    { name: 'Paracetamol 500mg', dose: '500 mg', frequency: 'SOS (max 3/day)', duration: '3 days', instructions: 'After food' },
  ]);
  const [advice, setAdvice] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [allergyWarnings, setAllergyWarnings] = useState<string[]>([]);
  const [rxSaved, setRxSaved] = useState(false);

  useEffect(() => {
    api.get<Hospital[]>('/api/hospitals').then((r) => setHospitals(r.data)).catch(() => {});
  }, []);

  const loadQueueAndStats = async () => {
    try {
      const [qRes, sRes] = await Promise.all([api.get('/api/doctor/queue'), api.get('/api/doctor/stats')]);
      setDoctorInfo({
        doctorId: qRes.data.doctorId,
        doctorName: qRes.data.doctorName,
        department: qRes.data.department,
        hospitalName: qRes.data.hospitalName,
        avgConsultMinutes: qRes.data.avgConsultMinutes,
      });
      const list = (qRes.data.queue || []) as QueueEntry[];
      setQueue(list);
      setStats(sRes.data);
      if (list.length > 0 && (!selectedVisitId || !list.some((v) => v.visitId === selectedVisitId))) {
        setSelectedVisitId(list[0].visitId);
      }
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  useEffect(() => {
    if (session?.role === 'DOCTOR') {
      loadQueueAndStats();
    }
  }, [session?.userId, session?.role]);

  useEffect(() => {
    if (!session || session.role !== 'DOCTOR' || !doctorInfo?.doctorId) return;
    const handle = connectStompTopic(
      [`/topic/doctor/${doctorInfo.doctorId}/queue`, `/topic/doctor/${doctorInfo.doctorId}/alerts`],
      (topic, data) => {
        if (topic.endsWith('/queue')) {
          setQueue(data as QueueEntry[]);
        } else if (topic.endsWith('/alerts')) {
          const alert = data as { patientName: string; reason: string; tokenNo: number };
          setLiveAlert(alert);
          showToast(`RED ALERT Token #${alert.tokenNo}: ${alert.patientName} — ${alert.reason}`, 'alert');
          loadQueueAndStats();
        }
      },
      setWsConnected
    );
    return () => handle.disconnect();
  }, [session?.userId, doctorInfo?.doctorId]);

  const selectedVisit = queue.find((v) => v.visitId === selectedVisitId) || null;

  useEffect(() => {
    if (!selectedVisit) return;
    setSummaryEdited(selectedVisit.summaryEdited || selectedVisit.aiSummary || '');
    setConsultationNotes(selectedVisit.consultationNotes || '');
    setAllergyWarnings([]);
    setRxSaved(false);
    Promise.all([
      api.get<UploadedReport[]>(`/api/doctor/visits/${selectedVisit.visitId}/reports`),
      api.get(`/api/doctor/patients/${selectedVisit.patientId}/history`),
    ])
      .then(([repRes, histRes]) => {
        setReports(repRes.data);
        setHistory(histRes.data);
      })
      .catch(() => {});
  }, [selectedVisit?.visitId]);

  const handleLoginStep1 = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.post('/api/auth/doctor/login', { email, password });
      const devOtp = res.headers['x-dev-otp'];
      if (devOtp) setDevOtpHint(devOtp);
      setOtpStep(true);
      showToast('2FA code sent to your email', 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleLoginStep2 = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.post<AuthSession>('/api/auth/doctor/verify-otp', { email, otp });
      setSessionFromAuth(res.data);
      setOtpStep(false);
      showToast('Signed in to Doctor Console', 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post('/api/auth/doctor/register', regForm);
      showToast('Registration submitted! Pending Hospital Admin approval.', 'success');
      setAuthTab('LOGIN');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const performVisitAction = async (action: 'start' | 'done' | 'no-show' | 'emergency') => {
    if (!selectedVisit) return;
    setBusy(true);
    try {
      await api.post(`/api/doctor/visits/${selectedVisit.visitId}/${action}`,
        action === 'emergency' ? { reason: 'Escalated by attending doctor' } : {});
      showToast(`Visit #${selectedVisit.tokenNo} updated (${action})`, 'success');
      await loadQueueAndStats();
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSummary = async () => {
    if (!selectedVisit) return;
    setBusy(true);
    try {
      await api.put(`/api/doctor/visits/${selectedVisit.visitId}/summary`, {
        summaryEdited,
        consultationNotes,
      });
      showToast('Summary correction saved (original AI summary preserved)', 'success');
      await loadQueueAndStats();
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleIssuePrescription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVisit) return;
    setBusy(true);
    try {
      const res = await api.post(`/api/doctor/visits/${selectedVisit.visitId}/prescription`, {
        medicines,
        advice,
        followUpDate: followUpDate || null,
      });
      setAllergyWarnings(res.data.allergyWarnings || []);
      setRxSaved(true);
      showToast('Prescription PDF generated & emailed to patient', 'success');
      await loadQueueAndStats();
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const downloadPdf = async (visitId: number) => {
    try {
      const res = await api.get(`/api/doctor/visits/${visitId}/prescription/pdf`, {
        responseType: 'blob',
        headers: { Authorization: `Bearer ${getAccessToken()}` },
      });
      const url = URL.createObjectURL(res.data);
      window.open(url, '_blank');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  if (!session || session.role !== 'DOCTOR') {
    return (
      <div className="max-w-md mx-auto px-4 py-10">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100">
            <button
              type="button"
              onClick={() => setAuthTab('LOGIN')}
              className={`flex-1 py-2 text-xs font-semibold rounded-md ${authTab === 'LOGIN' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
            >
              Doctor 2FA Sign In
            </button>
            <button
              type="button"
              onClick={() => setAuthTab('REGISTER')}
              className={`flex-1 py-2 text-xs font-semibold rounded-md ${authTab === 'REGISTER' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
            >
              Register Doctor
            </button>
          </div>

          {authTab === 'LOGIN' ? (
            !otpStep ? (
              <form onSubmit={handleLoginStep1} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Work Email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-xl bg-teal-700 py-3 text-sm font-semibold text-white hover:bg-teal-800 min-h-[44px]"
                >
                  {busy ? 'Checking...' : 'Continue to Email 2FA →'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleLoginStep2} className="space-y-4">
                {devOtpHint && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                    Dev 2FA OTP: <strong className="font-mono-tabular text-sm">{devOtpHint}</strong>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">6-Digit Email 2FA Code</label>
                  <input
                    required
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-center text-lg font-mono-tabular tracking-widest min-h-[48px]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-xl bg-teal-700 py-3 text-sm font-semibold text-white hover:bg-teal-800 min-h-[44px]"
                >
                  {busy ? 'Signing in...' : 'Verify 2FA & Open Console'}
                </button>
              </form>
            )
          ) : (
            <form onSubmit={handleRegister} className="space-y-3">
              <input
                required
                placeholder="Full Name (e.g., Dr. Ananya Sen)"
                value={regForm.name}
                onChange={(e) => setRegForm({ ...regForm, name: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[44px]"
              />
              <input
                required
                type="email"
                placeholder="Email"
                value={regForm.email}
                onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[44px]"
              />
              <input
                required
                type="password"
                placeholder="Password (10+ chars, upper/lower/digit/special)"
                value={regForm.password}
                onChange={(e) => setRegForm({ ...regForm, password: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[44px]"
              />
              <select
                value={regForm.hospitalId}
                onChange={(e) => setRegForm({ ...regForm, hospitalId: Number(e.target.value) })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[44px] bg-white"
              >
                {hospitals.map((h) => (
                  <option key={h.id} value={h.id}>{h.name}</option>
                ))}
              </select>
              <input
                required
                placeholder="Department (e.g., Cardiology)"
                value={regForm.department}
                onChange={(e) => setRegForm({ ...regForm, department: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[44px]"
              />
              <input
                required
                placeholder="Medical Registration No. (e.g., KMC-2024-88120)"
                value={regForm.registrationNumber}
                onChange={(e) => setRegForm({ ...regForm, registrationNumber: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[44px]"
              />
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-teal-700 py-3 text-sm font-semibold text-white hover:bg-teal-800 min-h-[44px]"
              >
                Submit for Admin Approval
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header & Daily Stats */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            {doctorInfo?.doctorName || session.displayName} · {doctorInfo?.department}
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            {doctorInfo?.hospitalName} · {wsConnected ? 'WebSocket Live' : 'Polling Sync'}
          </p>
        </div>

        <div className="grid grid-cols-4 gap-4 font-mono-tabular text-center">
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
            <div className="text-lg font-bold text-slate-900">{stats.waitingCount}</div>
            <div className="text-[11px] font-sans text-slate-500">Waiting</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
            <div className="text-lg font-bold text-emerald-700">{stats.completedCount}</div>
            <div className="text-[11px] font-sans text-slate-500">Done</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
            <div className="text-lg font-bold text-red-700">{stats.emergencyCount}</div>
            <div className="text-[11px] font-sans text-slate-500">Red Flags</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
            <div className="text-lg font-bold text-teal-700">{stats.avgConsultMinutes}m</div>
            <div className="text-[11px] font-sans text-slate-500">Avg Consult</div>
          </div>
        </div>
      </div>

      {liveAlert && (
        <div className="rounded-xl border border-red-300 bg-red-600 px-4 py-3 text-white flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            RED ALERT — Token #{liveAlert.tokenNo} ({liveAlert.patientName}): {liveAlert.reason}
          </div>
          <button onClick={() => setLiveAlert(null)} className="text-xs underline shrink-0">Dismiss</button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Live Queue */}
        <aside className="lg:col-span-4 rounded-2xl border border-slate-200 bg-white overflow-hidden flex flex-col max-h-[760px]">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-slate-900">Active Queue ({queue.length})</h2>
            <button onClick={loadQueueAndStats} className="text-xs text-teal-700 font-medium hover:underline">Refresh</button>
          </div>

          <div className="divide-y divide-slate-100 overflow-y-auto">
            {queue.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">No patients currently waiting.</div>
            ) : (
              queue.map((item) => (
                <button
                  key={item.visitId}
                  onClick={() => setSelectedVisitId(item.visitId)}
                  className={`w-full text-left px-4 py-3.5 transition-colors ${
                    item.redFlag
                      ? 'bg-red-50 hover:bg-red-100/80'
                      : selectedVisitId === item.visitId
                      ? 'bg-teal-50/70'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-tabular text-sm font-bold text-slate-900">
                      #{item.tokenNo} · {item.patientName}
                    </span>
                    <span className={`text-xs font-semibold ${item.redFlag ? 'text-red-700' : 'text-teal-700'}`}>
                      {item.redFlag ? 'EMERGENCY' : item.status}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-slate-600">
                    {item.patientAge ? `${item.patientAge}y` : ''} {item.patientGender || ''} · Wait ~{item.estimatedWaitMinutes}m
                  </div>
                  {item.redFlag && item.redFlagReason && (
                    <div className="mt-1 text-xs font-medium text-red-800">{item.redFlagReason}</div>
                  )}
                </button>
              ))
            )}
          </div>
        </aside>

        {/* Right: Selected Patient One-Page Summary + Reports + Prescription */}
        <main className="lg:col-span-8 space-y-5">
          {!selectedVisit ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              Select a patient from the live queue to review their pre-visit AI summary and reports.
            </div>
          ) : (
            <>
              {/* Action Bar */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-base font-bold text-slate-900">
                    Token #{selectedVisit.tokenNo} · {selectedVisit.patientName}
                  </div>
                  <div className="text-xs text-slate-600">
                    Allergies: <strong>{selectedVisit.allergies || 'None'}</strong> · Chronic:{' '}
                    <strong>{selectedVisit.chronicConditions || 'None'}</strong>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => performVisitAction('start')}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-800 min-h-[38px]"
                  >
                    <Clock className="w-3.5 h-3.5" /> Start Consult
                  </button>
                  <button
                    onClick={() => performVisitAction('done')}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 min-h-[38px]"
                  >
                    <Check className="w-3.5 h-3.5" /> Mark Done
                  </button>
                  <button
                    onClick={() => performVisitAction('no-show')}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[38px]"
                  >
                    <XCircle className="w-3.5 h-3.5" /> No-Show
                  </button>
                  <button
                    onClick={() => performVisitAction('emergency')}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700 min-h-[38px]"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" /> Emergency
                  </button>
                </div>
              </div>

              {/* One-Page AI Summary + Correction */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  One-Page Pre-Visit Clinical Summary
                </h3>
                {selectedVisit.aiSummary && (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 whitespace-pre-wrap">
                    <div className="font-semibold text-slate-900 mb-1">Original AI Intake Summary:</div>
                    {selectedVisit.aiSummary}
                  </div>
                )}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Doctor-Edited Summary</label>
                    <textarea
                      rows={4}
                      value={summaryEdited}
                      onChange={(e) => setSummaryEdited(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 p-3 text-xs sm:text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Consultation Notes</label>
                    <textarea
                      rows={4}
                      value={consultationNotes}
                      onChange={(e) => setConsultationNotes(e.target.value)}
                      placeholder="Physical exam findings, clinical assessment..."
                      className="w-full rounded-xl border border-slate-300 p-3 text-xs sm:text-sm"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSaveSummary}
                  disabled={busy}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 min-h-[40px]"
                >
                  Save Summary Correction
                </button>
              </div>

              {/* Uploaded Lab Reports */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                <h3 className="font-display text-sm font-semibold text-slate-900">Uploaded Lab Reports</h3>
                {reports.length === 0 ? (
                  <p className="text-xs text-slate-500">No lab reports uploaded for this visit.</p>
                ) : (
                  reports.map((r) => (
                    <div key={r.id} className="border-t border-slate-100 pt-3 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-700 flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5" /> Report #{r.id}
                        </span>
                        <span className="text-red-700 font-semibold">{r.flaggedValues.length} Abnormal</span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left">
                          <thead>
                            <tr className="border-b border-slate-200 text-slate-500">
                              <th className="py-1 pr-3">Metric</th>
                              <th className="py-1 pr-3">Value</th>
                              <th className="py-1 pr-3">Range</th>
                              <th className="py-1">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 font-mono-tabular">
                            {r.extractedValues.map((m, idx) => (
                              <tr key={idx} className={m.status !== 'NORMAL' ? 'bg-red-50 text-red-900 font-semibold' : ''}>
                                <td className="py-1 pr-3 font-sans">{m.name}</td>
                                <td className="py-1 pr-3">{m.value} {m.unit}</td>
                                <td className="py-1 pr-3">{m.range}</td>
                                <td className="py-1">{m.status}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Prescription Builder */}
              <form onSubmit={handleIssuePrescription} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold text-slate-900">Prescription Builder & Email PDF</h3>
                  <button
                    type="button"
                    onClick={() =>
                      setMedicines((prev) => [
                        ...prev,
                        { name: '', dose: '', frequency: 'OD', duration: '5 days', instructions: '' },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Medicine
                  </button>
                </div>

                {allergyWarnings.length > 0 && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 space-y-1">
                    <div className="font-semibold">Allergy / Interaction Advisory (Doctor Decision):</div>
                    {allergyWarnings.map((w, i) => (
                      <div key={i}>• {w}</div>
                    ))}
                  </div>
                )}

                <div className="space-y-2">
                  {medicines.map((med, i) => (
                    <div key={i} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <input
                        required
                        placeholder="Medicine"
                        value={med.name}
                        onChange={(e) => {
                          const next = [...medicines];
                          next[i] = { ...next[i], name: e.target.value };
                          setMedicines(next);
                        }}
                        className="sm:col-span-3 rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                      />
                      <input
                        required
                        placeholder="Dose"
                        value={med.dose}
                        onChange={(e) => {
                          const next = [...medicines];
                          next[i] = { ...next[i], dose: e.target.value };
                          setMedicines(next);
                        }}
                        className="sm:col-span-2 rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                      />
                      <input
                        required
                        placeholder="Freq"
                        value={med.frequency}
                        onChange={(e) => {
                          const next = [...medicines];
                          next[i] = { ...next[i], frequency: e.target.value };
                          setMedicines(next);
                        }}
                        className="sm:col-span-2 rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                      />
                      <input
                        required
                        placeholder="Duration"
                        value={med.duration}
                        onChange={(e) => {
                          const next = [...medicines];
                          next[i] = { ...next[i], duration: e.target.value };
                          setMedicines(next);
                        }}
                        className="sm:col-span-2 rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                      />
                      <input
                        placeholder="Instructions"
                        value={med.instructions}
                        onChange={(e) => {
                          const next = [...medicines];
                          next[i] = { ...next[i], instructions: e.target.value };
                          setMedicines(next);
                        }}
                        className="sm:col-span-2 rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setMedicines((prev) => prev.filter((_, idx) => idx !== i))}
                        className="sm:col-span-1 p-2 text-slate-400 hover:text-red-600"
                        title="Remove"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Clinical Advice</label>
                    <input
                      value={advice}
                      onChange={(e) => setAdvice(e.target.value)}
                      placeholder="Hydration, diet, warning signs to watch..."
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs sm:text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Follow-Up Date</label>
                    <input
                      type="date"
                      value={followUpDate}
                      onChange={(e) => setFollowUpDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs sm:text-sm font-mono-tabular"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-teal-800 min-h-[44px]"
                  >
                    <UserCheck className="w-4 h-4" />
                    Issue Prescription, Email PDF & Schedule Reminders
                  </button>
                  {rxSaved && (
                    <button
                      type="button"
                      onClick={() => downloadPdf(selectedVisit.visitId)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 min-h-[44px]"
                    >
                      <Download className="w-4 h-4" />
                      View Prescription PDF
                    </button>
                  )}
                </div>
              </form>

              {/* Patient History */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                <h3 className="font-display text-sm font-semibold text-slate-900">Patient Visit History</h3>
                {history.length === 0 ? (
                  <p className="text-xs text-slate-500">No prior visits.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {history.map((h, i) => (
                      <div key={i} className="py-2.5 text-xs space-y-1">
                        <div className="font-semibold text-slate-800">
                          {String(h.doctorName)} ({String(h.department)}) · {String(h.status)}
                        </div>
                        {Boolean(h.summary) && <p className="text-slate-600">{String(h.summary)}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
};
