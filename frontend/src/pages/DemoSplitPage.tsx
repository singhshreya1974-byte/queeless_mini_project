import React, { useState } from 'react';
import axios from 'axios';
import { AlertTriangle, Play, Send, ShieldCheck, Stethoscope, User } from 'lucide-react';
import { extractErrorMessage } from '../services/api';
import { ChatMessage, LabMetric, SuggestedTest } from '../types';
import { usePreferences } from '../context/PreferencesContext';

export const DemoSplitPage: React.FC = () => {
  const { showToast } = usePreferences();

  const [patientToken, setPatientToken] = useState<string | null>(null);
  const [visitId, setVisitId] = useState<number | null>(null);
  const [tokenNo, setTokenNo] = useState<number | null>(null);
  const [transcript, setTranscript] = useState<ChatMessage[]>([]);
  const [quickReplies, setQuickReplies] = useState<string[]>([]);
  const [input, setInput] = useState('');
  const [aiSummary, setAiSummary] = useState('');
  const [suggestedTests, setSuggestedTests] = useState<SuggestedTest[]>([]);
  const [redFlag, setRedFlag] = useState<{ triggered: boolean; reason: string | null }>({ triggered: false, reason: null });
  const [flaggedLabs, setFlaggedLabs] = useState<LabMetric[]>([]);
  const [securityResults, setSecurityResults] = useState<Array<{ label: string; status: number; detail: string }>>([]);
  const [busy, setBusy] = useState(false);

  const initDemoSession = async () => {
    setBusy(true);
    try {
      const otpRes = await axios.post('/api/auth/patient/send-otp', { phone: '+919876543210' });
      const devOtp = otpRes.headers['x-dev-otp'] || '123456';
      const verifyRes = await axios.post('/api/auth/patient/verify-otp', {
        phone: '+919876543210',
        otp: devOtp,
      });
      const jwt = verifyRes.data.accessToken as string;
      setPatientToken(jwt);

      await axios.post('/api/patient/consent', { accepted: true }, { headers: { Authorization: `Bearer ${jwt}` } });
      const visitRes = await axios.post(
        '/api/patient/visits',
        { hospitalId: 1, doctorId: 2, language: 'Hinglish' },
        { headers: { Authorization: `Bearer ${jwt}` } }
      );
      const vid = visitRes.data.visitId as number;
      setVisitId(vid);
      setTokenNo(visitRes.data.tokenNo);
      setRedFlag({ triggered: false, reason: null });
      setFlaggedLabs([]);
      setAiSummary('Waiting for patient intake responses...');
      setSuggestedTests([]);

      const details = await axios.get(`/api/patient/visits/${vid}`, {
        headers: { Authorization: `Bearer ${jwt}` },
      });
      setTranscript(details.data.interview?.transcript || []);
      setQuickReplies([
        '2 din se halka bukhar aur gala kharab hai',
        'Mujhe seene mein tez dard ho raha hai aur paseena aa raha hai',
      ]);
      showToast(`Split-screen session started (Visit #${vid}, Token #${visitRes.data.tokenNo})`, 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const sendDemoMessage = async (msg: string) => {
    if (!patientToken || !visitId || !msg.trim()) return;
    setInput('');
    setBusy(true);
    try {
      const res = await axios.post(
        `/api/patient/visits/${visitId}/interview`,
        { message: msg, language: 'Hinglish' },
        { headers: { Authorization: `Bearer ${patientToken}` } }
      );
      setTranscript(res.data.transcript || []);
      setQuickReplies(res.data.quickReplies || []);
      setAiSummary(res.data.aiSummary || '');
      setSuggestedTests(res.data.suggestedTests || []);
      if (res.data.redFlag) {
        setRedFlag({ triggered: true, reason: res.data.redFlagReason });
        showToast('RED ALERT escalated to Doctor & Reception immediately!', 'alert');
      }
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const simulateLabUpload = async () => {
    if (!patientToken || !visitId) return;
    setBusy(true);
    try {
      const blob = new Blob(['%PDF-1.4\nDemo Sample Cardiac Report'], { type: 'application/pdf' });
      const form = new FormData();
      form.append('file', blob, 'cardiac-lab-report.pdf');
      const res = await axios.post(`/api/patient/visits/${visitId}/reports`, form, {
        headers: { Authorization: `Bearer ${patientToken}` },
      });
      setFlaggedLabs(res.data.flaggedValues || []);
      showToast('Lab report OCR completed with abnormal markers highlighted', 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const runSecurityProofs = async () => {
    const out: Array<{ label: string; status: number; detail: string }> = [];
    // 1. No token -> 401
    try {
      await axios.get('/api/doctor/queue');
    } catch (e) {
      if (axios.isAxiosError(e) && e.response) {
        out.push({ label: 'Unauthenticated /api/doctor/queue', status: e.response.status, detail: e.response.data?.error || 'UNAUTHORIZED' });
      }
    }
    // 2. Patient on doctor API -> 403
    if (patientToken) {
      try {
        await axios.get('/api/doctor/queue', { headers: { Authorization: `Bearer ${patientToken}` } });
      } catch (e) {
        if (axios.isAxiosError(e) && e.response) {
          out.push({ label: 'Patient JWT on /api/doctor/queue', status: e.response.status, detail: e.response.data?.error || 'FORBIDDEN' });
        }
      }
    }
    // 3. OTP spam -> 429
    const testPhone = `+9199${Math.floor(10000000 + Math.random() * 89999999)}`;
    let spamStatus = 200;
    let retryAfter = '';
    for (let i = 0; i < 4; i++) {
      try {
        await axios.post('/api/auth/patient/send-otp', { phone: testPhone });
      } catch (e) {
        if (axios.isAxiosError(e) && e.response) {
          spamStatus = e.response.status;
          retryAfter = e.response.headers['retry-after'] || '';
        }
      }
    }
    out.push({ label: '4th OTP Request in 1h (Rate Limit)', status: spamStatus, detail: `Retry-After: ${retryAfter || '3600'}s` });
    setSecurityResults(out);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Split-Screen Live Hackathon Demo
          </h1>
          <p className="text-xs sm:text-sm text-slate-600">
            Patient Hinglish AI intake on the left updates Dr. Kavita Patel's live summary and red-alert queue on the right.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={initDemoSession}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-teal-800 min-h-[44px]"
          >
            <Play className="w-4 h-4" />
            {visitId ? 'Reset Demo Visit' : 'Start Live Demo Session'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* LEFT: PATIENT CHAT */}
        <section className="rounded-2xl border border-slate-200 bg-white flex flex-col h-[540px]">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <User className="w-4 h-4 text-teal-700" />
              Patient Mobile View (Hinglish)
            </div>
            {visitId && (
              <button
                type="button"
                onClick={simulateLabUpload}
                disabled={busy}
                className="text-xs font-semibold text-sky-700 hover:underline"
              >
                + Upload Sample Lab PDF
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {!visitId ? (
              <div className="h-full flex items-center justify-center text-sm text-slate-500 text-center px-6">
                Click "Start Live Demo Session" above to authenticate as Rahul Sharma and begin the Hinglish AI triage chat.
              </div>
            ) : (
              transcript.map((m, idx) => (
                <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm ${
                      m.role === 'user' ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-900'
                    }`}
                  >
                    {m.content}
                  </div>
                </div>
              ))
            )}
          </div>

          {quickReplies.length > 0 && !redFlag.triggered && (
            <div className="px-4 py-2 border-t border-slate-100 flex flex-wrap gap-2">
              {quickReplies.map((qr) => (
                <button
                  key={qr}
                  type="button"
                  disabled={busy}
                  onClick={() => sendDemoMessage(qr)}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-medium ${
                    qr.includes('seene')
                      ? 'border-red-200 bg-red-50 text-red-800 hover:bg-red-100'
                      : 'border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100'
                  }`}
                >
                  {qr}
                </button>
              ))}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendDemoMessage(input);
            }}
            className="p-3 border-t border-slate-200 flex gap-2"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={!visitId || busy}
              placeholder="Type Hinglish / Hindi / English symptoms..."
              className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[44px]"
            />
            <button
              type="submit"
              disabled={!visitId || busy || !input.trim()}
              className="px-4 rounded-xl bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 min-h-[44px]"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </section>

        {/* RIGHT: LIVE DOCTOR SUMMARY & RED ALERT */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 overflow-y-auto h-[540px]">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Stethoscope className="w-4 h-4 text-sky-700" />
              Doctor Live Summary (Dr. Kavita Patel · Cardiology)
            </div>
            {tokenNo && (
              <span className={`font-mono-tabular text-xs font-bold ${redFlag.triggered ? 'text-red-700' : 'text-teal-700'}`}>
                Token #{tokenNo} · {redFlag.triggered ? 'PINNED EMERGENCY' : 'NORMAL'}
              </span>
            )}
          </div>

          {redFlag.triggered && (
            <div className="rounded-xl bg-red-600 text-white p-4 space-y-1">
              <div className="flex items-center gap-2 text-sm font-bold">
                <AlertTriangle className="w-4 h-4" />
                INSTANT RED ALERT RECEIVED
              </div>
              <p className="text-xs text-red-50">
                Reason: {redFlag.reason}. Patient pinned to #1 in Doctor Queue & Hospital Reception notified.
              </p>
            </div>
          )}

          <div>
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">One-Page Summary (Live)</h3>
            <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs sm:text-sm text-slate-800 whitespace-pre-wrap min-h-[120px]">
              {aiSummary || 'Summary will build automatically as the patient responds...'}
            </div>
          </div>

          {flaggedLabs.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold text-red-700">Flagged Lab Values (OCR)</h3>
              <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                {flaggedLabs.map((m, idx) => (
                  <div key={idx} className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900 font-mono-tabular">
                    {m.name}: <strong>{m.value} {m.unit}</strong> ({m.status})
                  </div>
                ))}
              </div>
            </div>
          )}

          {suggestedTests.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold text-slate-500">Suggested Prep Tests</h3>
              <ul className="mt-1.5 space-y-1 text-xs text-slate-700">
                {suggestedTests.map((t, idx) => (
                  <li key={idx}>• <strong>{t.test}</strong> — {t.reason}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      {/* Security & Rate Limit Live Verification */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-teal-700" />
              Live Security & Rate-Limit Proof
            </h2>
            <p className="text-xs text-slate-600">
              Executes live HTTP requests against Spring Security & Redis Rate Limiter endpoints.
            </p>
          </div>
          <button
            onClick={runSecurityProofs}
            className="rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 min-h-[40px]"
          >
            Run Security Checks
          </button>
        </div>

        {securityResults.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {securityResults.map((res, idx) => (
              <div key={idx} className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1">
                <div className="font-mono-tabular text-lg font-bold text-slate-900">HTTP {res.status}</div>
                <div className="text-xs font-semibold text-slate-800">{res.label}</div>
                <div className="text-xs font-mono-tabular text-teal-800">{res.detail}</div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
