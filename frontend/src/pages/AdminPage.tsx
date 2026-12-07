import React, { useEffect, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, LineChart, Line, CartesianGrid } from 'recharts';
import { AlertTriangle, CheckCircle2, QrCode, ShieldAlert } from 'lucide-react';
import { api, extractErrorMessage } from '../services/api';
import { connectStompTopic } from '../services/ws';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import { AdminDoctorRow, AuditLogRow, AuthSession } from '../types';

export const AdminPage: React.FC = () => {
  const { session, setSessionFromAuth } = useAuth();
  const { showToast } = usePreferences();

  const [email, setEmail] = useState('admin.blr@queueless.in');
  const [password, setPassword] = useState('QueueLess@2026');
  const [busy, setBusy] = useState(false);

  const [tab, setTab] = useState<'RECEPTION' | 'DOCTORS' | 'ANALYTICS' | 'AUDIT' | 'SUPER'>('RECEPTION');
  const [doctors, setDoctors] = useState<AdminDoctorRow[]>([]);
  const [analytics, setAnalytics] = useState<Record<string, unknown> | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [actionFilter, setActionFilter] = useState('');
  const [checkInVisitId, setCheckInVisitId] = useState('');
  const [liveAlerts, setLiveAlerts] = useState<Array<Record<string, unknown>>>([]);

  // Super Admin forms
  const [newHospital, setNewHospital] = useState({ name: '', address: '', city: '', emergencyContact: '' });
  const [newAdmin, setNewAdmin] = useState({ hospitalId: 1, email: '', password: '' });

  const loadAdminData = async () => {
    try {
      const [dRes, aRes, lRes] = await Promise.all([
        api.get<AdminDoctorRow[]>('/api/admin/doctors'),
        api.get('/api/admin/analytics'),
        api.get(`/api/admin/audit-logs${actionFilter ? `?action=${encodeURIComponent(actionFilter)}` : ''}`),
      ]);
      setDoctors(dRes.data);
      setAnalytics(aRes.data);
      setLiveAlerts((aRes.data.emergencyAlerts || []) as Array<Record<string, unknown>>);
      setAuditLogs((lRes.data.content || lRes.data) as AuditLogRow[]);
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  useEffect(() => {
    if (session && (session.role === 'HOSPITAL_ADMIN' || session.role === 'SUPER_ADMIN')) {
      loadAdminData();
    }
  }, [session?.userId, session?.role, actionFilter]);

  useEffect(() => {
    if (!session || (session.role !== 'HOSPITAL_ADMIN' && session.role !== 'SUPER_ADMIN')) return;
    const hospitalId = session.hospitalId || 1;
    const handle = connectStompTopic([`/topic/hospital/${hospitalId}/alerts`], (_t, data) => {
      const alert = data as Record<string, unknown>;
      setLiveAlerts((prev) => [alert, ...prev]);
      showToast(`Hospital Emergency Alert: Token #${alert.tokenNo} (${alert.patientName})`, 'alert');
    });
    return () => handle.disconnect();
  }, [session?.userId, session?.hospitalId]);

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.post<AuthSession>('/api/auth/admin/login', { email, password });
      setSessionFromAuth(res.data);
      showToast('Signed in to Admin Panel', 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDoctorAction = async (id: number, action: 'approve' | 'reject' | 'suspend') => {
    try {
      await api.post(`/api/admin/doctors/${id}/${action}`);
      showToast(`Doctor #${id} status updated (${action})`, 'success');
      loadAdminData();
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const handleQrCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkInVisitId.trim()) return;
    try {
      const res = await api.post(`/api/admin/visits/${checkInVisitId.trim()}/check-in`);
      showToast(`Token #${res.data.tokenNo} checked in!`, 'success');
      setCheckInVisitId('');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const handleCreateHospital = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/api/admin/hospitals', newHospital);
      showToast('Hospital created', 'success');
      setNewHospital({ name: '', address: '', city: '', emergencyContact: '' });
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const handleCreateHospitalAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/api/admin/hospital-admins', newAdmin);
      showToast('Hospital Admin created', 'success');
      setNewAdmin({ hospitalId: 1, email: '', password: '' });
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  if (!session || (session.role !== 'HOSPITAL_ADMIN' && session.role !== 'SUPER_ADMIN')) {
    return (
      <div className="max-w-md mx-auto px-4 py-10">
        <form onSubmit={handleAdminLogin} className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
          <h1 className="font-display text-xl font-bold text-slate-900">Hospital & Super Admin Sign In</h1>
          <p className="text-xs text-slate-600">
            Hospital Admin: <code className="font-mono-tabular">admin.blr@queueless.in</code> · Super Admin:{' '}
            <code className="font-mono-tabular">superadmin@queueless.in</code>
          </p>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Admin Email</label>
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
            {busy ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">Hospital Operations & Analytics</h1>
          <p className="text-xs text-slate-600">
            Signed in as {session.displayName} · {session.role}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100">
          {(['RECEPTION', 'DOCTORS', 'ANALYTICS', 'AUDIT'] as const).map((tKey) => (
            <button
              key={tKey}
              onClick={() => setTab(tKey)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                tab === tKey ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              {tKey}
            </button>
          ))}
          {session.role === 'SUPER_ADMIN' && (
            <button
              onClick={() => setTab('SUPER')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                tab === 'SUPER' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              PROVISION
            </button>
          )}
        </div>
      </div>

      {/* RECEPTION & ALERTS */}
      {tab === 'RECEPTION' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <QrCode className="w-4 h-4 text-teal-700" />
              Reception QR Check-In
            </h2>
            <p className="text-xs text-slate-600">
              Enter the Visit ID from the patient's digital QR ticket to mark them CHECKED_IN.
            </p>
            <form onSubmit={handleQrCheckIn} className="flex gap-2">
              <input
                required
                placeholder="Visit ID (e.g. 2)"
                value={checkInVisitId}
                onChange={(e) => setCheckInVisitId(e.target.value)}
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono-tabular min-h-[44px]"
              />
              <button
                type="submit"
                className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 min-h-[44px]"
              >
                Check In
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600" />
              Live Emergency Red-Flag Alerts
            </h2>
            {liveAlerts.length === 0 ? (
              <p className="text-sm text-slate-500">No emergency alerts recorded.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {liveAlerts.map((a, idx) => (
                  <div key={idx} className="py-3 flex items-start justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-red-800">
                        Token #{String(a.tokenNo)} · {String(a.patientName)}
                      </div>
                      <div className="text-xs text-slate-700 mt-0.5">{String(a.reason)}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {String(a.doctorName)} · {String(a.department)}
                      </div>
                    </div>
                    <span className="text-xs font-mono-tabular text-red-700 font-semibold">EMERGENCY</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* DOCTORS & SCHEDULES */}
      {tab === 'DOCTORS' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 overflow-x-auto">
          <h2 className="font-display text-base font-semibold text-slate-900 mb-4">
            Hospital Doctors (Same-Hospital Governance)
          </h2>
          <table className="w-full text-left text-xs sm:text-sm border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-4">Doctor</th>
                <th className="py-2 pr-4">Department</th>
                <th className="py-2 pr-4">Reg. No</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {doctors.map((d) => (
                <tr key={d.id}>
                  <td className="py-3 pr-4">
                    <div className="font-semibold text-slate-900">{d.name}</div>
                    <div className="text-xs text-slate-500">{d.email}</div>
                  </td>
                  <td className="py-3 pr-4 text-slate-700">{d.department}</td>
                  <td className="py-3 pr-4 font-mono-tabular text-slate-700">{d.registrationNumber}</td>
                  <td className="py-3 pr-4">
                    <span
                      className={`text-xs font-semibold ${
                        d.status === 'ACTIVE'
                          ? 'text-emerald-700'
                          : d.status === 'PENDING'
                          ? 'text-amber-700'
                          : 'text-red-700'
                      }`}
                    >
                      {d.status}
                    </span>
                  </td>
                  <td className="py-3 flex flex-wrap gap-2">
                    {d.status !== 'ACTIVE' && (
                      <button
                        onClick={() => handleDoctorAction(d.id, 'approve')}
                        className="px-2.5 py-1 rounded-md bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
                      >
                        Approve
                      </button>
                    )}
                    {d.status === 'PENDING' && (
                      <button
                        onClick={() => handleDoctorAction(d.id, 'reject')}
                        className="px-2.5 py-1 rounded-md border border-slate-300 text-xs font-medium text-slate-700"
                      >
                        Reject
                      </button>
                    )}
                    {d.status === 'ACTIVE' && (
                      <button
                        onClick={() => handleDoctorAction(d.id, 'suspend')}
                        className="px-2.5 py-1 rounded-md bg-red-600 text-white text-xs font-medium hover:bg-red-700"
                      >
                        Suspend
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ANALYTICS */}
      {tab === 'ANALYTICS' && analytics && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 font-mono-tabular">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-sans text-slate-500">30-Day Visits</div>
              <div className="text-2xl font-bold text-slate-900 mt-1">{String(analytics.totalVisits)}</div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-sans text-slate-500">No-Show Rate</div>
              <div className="text-2xl font-bold text-amber-700 mt-1">{String(analytics.noShowRate)}%</div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-sans text-slate-500">Emergency Alerts</div>
              <div className="text-2xl font-bold text-red-700 mt-1">{liveAlerts.length}</div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-sans text-slate-500">Active Doctors</div>
              <div className="text-2xl font-bold text-teal-700 mt-1">
                {doctors.filter((d) => d.status === 'ACTIVE').length}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900 mb-4">
                Average Consult Time per Doctor (min)
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={(analytics.avgWaitPerDoctor as Array<Record<string, unknown>>) || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="department" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="avgMinutes" fill="#0F766E" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900 mb-4">
                Peak Clinic Hours & Visits
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={(analytics.peakHours as Array<Record<string, unknown>>) || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="hour" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Line type="monotone" dataKey="visits" stroke="#0284C7" strokeWidth={2.5} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* AUDIT LOGS */}
      {tab === 'AUDIT' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-slate-700" />
              Immutable Security & Access Audit Log
            </h2>
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs bg-white"
            >
              <option value="">All Actions</option>
              <option value="RED_FLAG_ALERT">RED_FLAG_ALERT</option>
              <option value="RATE_LIMIT_429">RATE_LIMIT_429</option>
              <option value="PRESCRIPTION_ISSUED">PRESCRIPTION_ISSUED</option>
              <option value="DOCTOR_STATUS_SUSPENDED">DOCTOR_STATUS_SUSPENDED</option>
              <option value="REFRESH_TOKEN_REUSE">REFRESH_TOKEN_REUSE</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3">Timestamp</th>
                  <th className="py-2 pr-3">Action</th>
                  <th className="py-2 pr-3">Role</th>
                  <th className="py-2 pr-3">IP</th>
                  <th className="py-2">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono-tabular">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 pr-3 text-slate-500">{new Date(log.createdAt).toLocaleString()}</td>
                    <td className="py-2 pr-3 font-semibold text-slate-900">{log.action}</td>
                    <td className="py-2 pr-3">{log.role || '-'}</td>
                    <td className="py-2 pr-3">{log.ip || '-'}</td>
                    <td className="py-2 font-sans text-slate-700">{log.details || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUPER ADMIN PROVISIONING */}
      {tab === 'SUPER' && session.role === 'SUPER_ADMIN' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <form onSubmit={handleCreateHospital} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
            <h3 className="font-display text-base font-semibold text-slate-900">Create Hospital</h3>
            <input required placeholder="Hospital Name" value={newHospital.name} onChange={(e) => setNewHospital({ ...newHospital, name: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            <input required placeholder="Address" value={newHospital.address} onChange={(e) => setNewHospital({ ...newHospital, address: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            <input required placeholder="City" value={newHospital.city} onChange={(e) => setNewHospital({ ...newHospital, city: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            <input required placeholder="Emergency Contact" value={newHospital.emergencyContact} onChange={(e) => setNewHospital({ ...newHospital, emergencyContact: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            <button type="submit" className="rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white">Create Hospital</button>
          </form>

          <form onSubmit={handleCreateHospitalAdmin} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
            <h3 className="font-display text-base font-semibold text-slate-900">Create Hospital Admin</h3>
            <input required type="number" placeholder="Hospital ID" value={newAdmin.hospitalId} onChange={(e) => setNewAdmin({ ...newAdmin, hospitalId: Number(e.target.value) })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            <input required type="email" placeholder="Admin Email" value={newAdmin.email} onChange={(e) => setNewAdmin({ ...newAdmin, email: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            <input required type="password" placeholder="Password (10+ chars mixed)" value={newAdmin.password} onChange={(e) => setNewAdmin({ ...newAdmin, password: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            <button type="submit" className="rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" /> Create Admin
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
