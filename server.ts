import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import http from 'http';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import PDFDocument from 'pdfkit';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';

type Role = 'PATIENT' | 'DOCTOR' | 'HOSPITAL_ADMIN' | 'SUPER_ADMIN';
type DoctorStatus = 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'REJECTED';
type VisitStatus = 'BOOKED' | 'CHECKED_IN' | 'IN_CONSULT' | 'DONE' | 'NO_SHOW' | 'CANCELLED';
type VisitPriority = 'NORMAL' | 'EMERGENCY';

interface UserRec {
  id: number;
  email: string | null;
  phone: string | null;
  passwordHash: string | null;
  role: Role;
  hospitalId: number | null;
  enabled: boolean;
}

interface HospitalRec {
  id: number;
  name: string;
  address: string;
  city: string;
  emergencyContact: string;
}

interface DoctorRec {
  id: number;
  userId: number;
  hospitalId: number;
  name: string;
  department: string;
  registrationNumber: string;
  certificateUrl: string;
  status: DoctorStatus;
  avgConsultMinutes: number;
  schedule: { days: string[]; slots: string };
}

interface PatientRec {
  id: number;
  userId: number;
  name: string;
  gender: string;
  dob: string;
  email: string;
  phone: string;
  allergies: string;
  chronicConditions: string;
  consentGivenAt: string | null;
}

interface VisitRec {
  id: number;
  patientId: number;
  doctorId: number;
  hospitalId: number;
  status: VisitStatus;
  tokenNo: number;
  priority: VisitPriority;
  redFlag: boolean;
  redFlagReason: string | null;
  consultationNotes: string | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
}

interface InterviewRec {
  id: number;
  visitId: number;
  language: string;
  transcript: Array<{ role: 'assistant' | 'user'; content: string; timestamp?: string }>;
  structuredJson: Record<string, unknown>;
  aiSummary: string;
  summaryEdited: string | null;
  suggestedTests: Array<{ test: string; reason: string }>;
  turnsCount: number;
}

interface LabMetric {
  name: string;
  value: number;
  unit: string;
  range: string;
  status: 'NORMAL' | 'HIGH' | 'LOW';
}

interface ReportRec {
  id: number;
  visitId: number;
  patientId: number;
  mimeType: string;
  ocrText: string;
  extractedValues: LabMetric[];
  flaggedValues: LabMetric[];
  buffer: Buffer;
  createdAt: string;
}

interface MedicineItem {
  name: string;
  dose: string;
  frequency: string;
  duration: string;
  instructions: string;
}

interface PrescriptionRec {
  id: number;
  visitId: number;
  medicines: MedicineItem[];
  advice: string;
  followUpDate: string | null;
  emailedAt: string;
  createdAt: string;
}

interface ReminderRec {
  id: number;
  patientId: number;
  visitId: number;
  type: string;
  channel: string;
  message: string;
  sendAt: string;
  sent: boolean;
  patientFeedback: string;
}

interface RefreshTokenRec {
  id: number;
  userId: number;
  tokenHash: string;
  expiresAt: number;
  revoked: boolean;
}

interface AuditLogRec {
  id: number;
  userId: number | null;
  role: string | null;
  action: string;
  patientId: number | null;
  visitId: number | null;
  ip: string | null;
  details: string | null;
  createdAt: string;
}

interface AuthedRequest extends Request {
  user?: UserRec;
  clientIp?: string;
}

const PORT = Number(process.env.PORT || 3000);
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const COOKIE_NAME = 'ql_refresh_token';
const ACCESS_TTL_SECONDS = 900;
const REFRESH_TTL_SECONDS = 7 * 24 * 3600;
const SEEDED_HASH = bcrypt.hashSync('QueueLess@2026', 12);

// --- In-memory stores (seeded to match V2__seed_data.sql) ---
const hospitals: HospitalRec[] = [
  { id: 1, name: 'Apex Care Multispeciality Hospital', address: '14 MG Road, Indiranagar', city: 'Bengaluru', emergencyContact: '+91-80-4100-1080' },
  { id: 2, name: 'Sahyadri Metro Health Center', address: '28 FC Road, Shivajinagar', city: 'Pune', emergencyContact: '+91-20-6720-1080' },
];

const users: UserRec[] = [
  { id: 1, email: 'superadmin@queueless.in', phone: null, passwordHash: SEEDED_HASH, role: 'SUPER_ADMIN', hospitalId: null, enabled: true },
  { id: 2, email: 'admin.blr@queueless.in', phone: null, passwordHash: SEEDED_HASH, role: 'HOSPITAL_ADMIN', hospitalId: 1, enabled: true },
  { id: 3, email: 'admin.pune@queueless.in', phone: null, passwordHash: SEEDED_HASH, role: 'HOSPITAL_ADMIN', hospitalId: 2, enabled: true },
  { id: 4, email: 'dr.sharma@queueless.in', phone: null, passwordHash: SEEDED_HASH, role: 'DOCTOR', hospitalId: 1, enabled: true },
  { id: 5, email: 'dr.patel@queueless.in', phone: null, passwordHash: SEEDED_HASH, role: 'DOCTOR', hospitalId: 1, enabled: true },
  { id: 6, email: 'dr.nair@queueless.in', phone: null, passwordHash: SEEDED_HASH, role: 'DOCTOR', hospitalId: 1, enabled: true },
  { id: 7, email: 'dr.verma@queueless.in', phone: null, passwordHash: SEEDED_HASH, role: 'DOCTOR', hospitalId: 1, enabled: true },
  { id: 8, email: 'dr.iyer@queueless.in', phone: null, passwordHash: SEEDED_HASH, role: 'DOCTOR', hospitalId: 1, enabled: true },
  { id: 9, email: 'dr.kulkarni@queueless.in', phone: null, passwordHash: SEEDED_HASH, role: 'DOCTOR', hospitalId: 1, enabled: true },
  { id: 10, email: 'dr.deshmukh@queueless.in', phone: null, passwordHash: SEEDED_HASH, role: 'DOCTOR', hospitalId: 2, enabled: true },
  { id: 11, email: 'dr.joshi@queueless.in', phone: null, passwordHash: SEEDED_HASH, role: 'DOCTOR', hospitalId: 2, enabled: true },
  { id: 12, email: 'dr.bose@queueless.in', phone: null, passwordHash: SEEDED_HASH, role: 'DOCTOR', hospitalId: 2, enabled: true },
  { id: 13, email: 'dr.mehta@queueless.in', phone: null, passwordHash: SEEDED_HASH, role: 'DOCTOR', hospitalId: 2, enabled: true },
  { id: 14, email: 'dr.rao@queueless.in', phone: null, passwordHash: SEEDED_HASH, role: 'DOCTOR', hospitalId: 2, enabled: true },
  { id: 15, email: 'dr.singh@queueless.in', phone: null, passwordHash: SEEDED_HASH, role: 'DOCTOR', hospitalId: 2, enabled: true },
  { id: 16, email: 'dr.pending@queueless.in', phone: null, passwordHash: SEEDED_HASH, role: 'DOCTOR', hospitalId: 1, enabled: false },
  { id: 17, email: 'rahul.sharma@example.in', phone: '+919876543210', passwordHash: null, role: 'PATIENT', hospitalId: null, enabled: true },
  { id: 18, email: 'ananya.gupta@example.in', phone: '+919811223344', passwordHash: null, role: 'PATIENT', hospitalId: null, enabled: true },
];

const doctors: DoctorRec[] = [
  { id: 1, userId: 4, hospitalId: 1, name: 'Dr. Arvind Sharma', department: 'General Medicine', registrationNumber: 'KMC-2016-44102', certificateUrl: 'verified/kmc-44102.pdf', status: 'ACTIVE', avgConsultMinutes: 8, schedule: { days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], slots: '09:00-14:00, 16:00-19:00' } },
  { id: 2, userId: 5, hospitalId: 1, name: 'Dr. Kavita Patel', department: 'Cardiology', registrationNumber: 'KMC-2014-31984', certificateUrl: 'verified/kmc-31984.pdf', status: 'ACTIVE', avgConsultMinutes: 12, schedule: { days: ['Mon', 'Tue', 'Thu', 'Fri'], slots: '10:00-16:00' } },
  { id: 3, userId: 6, hospitalId: 1, name: 'Dr. Meera Nair', department: 'Pediatrics', registrationNumber: 'KMC-2018-55210', certificateUrl: 'verified/kmc-55210.pdf', status: 'ACTIVE', avgConsultMinutes: 9, schedule: { days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], slots: '09:30-13:30' } },
  { id: 4, userId: 7, hospitalId: 1, name: 'Dr. Rajesh Verma', department: 'Orthopedics', registrationNumber: 'KMC-2015-28741', certificateUrl: 'verified/kmc-28741.pdf', status: 'ACTIVE', avgConsultMinutes: 10, schedule: { days: ['Mon', 'Wed', 'Fri', 'Sat'], slots: '11:00-17:00' } },
  { id: 5, userId: 8, hospitalId: 1, name: 'Dr. Sunita Iyer', department: 'Gynecology', registrationNumber: 'KMC-2017-49012', certificateUrl: 'verified/kmc-49012.pdf', status: 'ACTIVE', avgConsultMinutes: 11, schedule: { days: ['Tue', 'Thu', 'Fri', 'Sat'], slots: '10:00-15:00' } },
  { id: 6, userId: 9, hospitalId: 1, name: 'Dr. Vikram Kulkarni', department: 'ENT', registrationNumber: 'KMC-2019-61204', certificateUrl: 'verified/kmc-61204.pdf', status: 'ACTIVE', avgConsultMinutes: 7, schedule: { days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], slots: '09:00-13:00' } },
  { id: 7, userId: 10, hospitalId: 2, name: 'Dr. Sneha Deshmukh', department: 'General Medicine', registrationNumber: 'MMC-2015-77120', certificateUrl: 'verified/mmc-77120.pdf', status: 'ACTIVE', avgConsultMinutes: 8, schedule: { days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], slots: '09:00-14:00' } },
  { id: 8, userId: 11, hospitalId: 2, name: 'Dr. Sameer Joshi', department: 'Cardiology', registrationNumber: 'MMC-2013-66401', certificateUrl: 'verified/mmc-66401.pdf', status: 'ACTIVE', avgConsultMinutes: 12, schedule: { days: ['Mon', 'Wed', 'Fri'], slots: '10:00-16:00' } },
  { id: 9, userId: 12, hospitalId: 2, name: 'Dr. Ritu Bose', department: 'Pediatrics', registrationNumber: 'MMC-2019-82311', certificateUrl: 'verified/mmc-82311.pdf', status: 'ACTIVE', avgConsultMinutes: 9, schedule: { days: ['Mon', 'Tue', 'Thu', 'Fri', 'Sat'], slots: '09:30-14:30' } },
  { id: 10, userId: 13, hospitalId: 2, name: 'Dr. Kunal Mehta', department: 'Orthopedics', registrationNumber: 'MMC-2016-71904', certificateUrl: 'verified/mmc-71904.pdf', status: 'ACTIVE', avgConsultMinutes: 10, schedule: { days: ['Tue', 'Wed', 'Thu', 'Sat'], slots: '11:00-17:00' } },
  { id: 11, userId: 14, hospitalId: 2, name: 'Dr. Priya Rao', department: 'Gynecology', registrationNumber: 'MMC-2017-75890', certificateUrl: 'verified/mmc-75890.pdf', status: 'ACTIVE', avgConsultMinutes: 11, schedule: { days: ['Mon', 'Tue', 'Thu', 'Fri'], slots: '10:00-15:00' } },
  { id: 12, userId: 15, hospitalId: 2, name: 'Dr. Harpreet Singh', department: 'ENT', registrationNumber: 'MMC-2020-90122', certificateUrl: 'verified/mmc-90122.pdf', status: 'ACTIVE', avgConsultMinutes: 7, schedule: { days: ['Mon', 'Wed', 'Fri', 'Sat'], slots: '09:00-13:00' } },
  { id: 13, userId: 16, hospitalId: 1, name: 'Dr. Rohan Kapoor', department: 'General Medicine', registrationNumber: 'KMC-2022-99401', certificateUrl: 'pending/kmc-99401.pdf', status: 'PENDING', avgConsultMinutes: 8, schedule: { days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], slots: '09:00-14:00' } },
];

const patients: PatientRec[] = [
  { id: 1, userId: 17, name: 'Rahul Sharma', gender: 'Male', dob: '1988-05-14', email: 'rahul.sharma@example.in', phone: '+919876543210', allergies: 'Penicillin', chronicConditions: 'Type 2 Diabetes, Mild Hypertension', consentGivenAt: new Date(Date.now() - 14 * 86400_000).toISOString() },
  { id: 2, userId: 18, name: 'Ananya Gupta', gender: 'Female', dob: '1994-11-02', email: 'ananya.gupta@example.in', phone: '+919811223344', allergies: 'None known', chronicConditions: 'Seasonal Allergic Rhinitis', consentGivenAt: new Date(Date.now() - 3 * 86400_000).toISOString() },
];

const visits: VisitRec[] = [
  { id: 1, patientId: 1, doctorId: 1, hospitalId: 1, status: 'DONE', tokenNo: 1, priority: 'NORMAL', redFlag: false, redFlagReason: null, consultationNotes: 'Viral URI resolving. Advised hydration and paracetamol SOS.', createdAt: new Date(Date.now() - 14 * 86400_000).toISOString(), startedAt: new Date(Date.now() - 14 * 86400_000 + 600_000).toISOString(), endedAt: new Date(Date.now() - 14 * 86400_000 + 1080_000).toISOString() },
  { id: 2, patientId: 2, doctorId: 2, hospitalId: 1, status: 'CHECKED_IN', tokenNo: 1, priority: 'NORMAL', redFlag: false, redFlagReason: null, consultationNotes: null, createdAt: new Date(Date.now() - 25 * 60_000).toISOString(), startedAt: null, endedAt: null },
  { id: 3, patientId: 1, doctorId: 2, hospitalId: 1, status: 'DONE', tokenNo: 2, priority: 'NORMAL', redFlag: false, redFlagReason: null, consultationNotes: 'Routine diabetic cardiac checkup. Continue Metformin and Telmisartan.', createdAt: new Date(Date.now() - 3 * 86400_000).toISOString(), startedAt: new Date(Date.now() - 3 * 86400_000 + 720_000).toISOString(), endedAt: new Date(Date.now() - 3 * 86400_000 + 1440_000).toISOString() },
];

const interviews: InterviewRec[] = [
  {
    id: 1,
    visitId: 1,
    language: 'Hinglish',
    transcript: [
      { role: 'assistant', content: 'Namaste Rahul ji! Aaj aapko kya takleef ho rahi hai?' },
      { role: 'user', content: '3 din se halka bukhar aur gala kharab hai.' },
      { role: 'assistant', content: 'Bukhar kitne degree tak gaya aur kya khansi ya saans lene mein dikkat hai?' },
      { role: 'user', content: '100.4 F tak tha, sookhi khansi hai par saans normal hai.' },
    ],
    structuredJson: { chief_complaint: 'Low-grade fever and sore throat', onset: '3 days ago', severity: '4/10', associated: ['Dry cough'], red_flag: false },
    aiSummary: 'Chief Complaint: 3-day history of low-grade fever (100.4 F), sore throat, and dry cough.\nHPI: Gradual onset over 3 days without dyspnea or chest pain. Known Type 2 Diabetes and Penicillin allergy.\nFlagged Values: HbA1c 7.4% (Elevated).\nSuggested Pre-Visit Tests: CBC, Throat swab if exudative.',
    summaryEdited: null,
    suggestedTests: [
      { test: 'Complete Blood Count (CBC)', reason: 'Your doctor may ask for this to evaluate infection markers.' },
      { test: 'Fasting Blood Glucose / HbA1c', reason: 'Your doctor may ask for this given known Type 2 Diabetes during acute illness.' },
    ],
    turnsCount: 4,
  },
  {
    id: 2,
    visitId: 2,
    language: 'English',
    transcript: [
      { role: 'assistant', content: 'Hello Ananya! What brings you to Cardiology today?' },
      { role: 'user', content: 'Occasional palpitations after climbing stairs for 1 week.' },
    ],
    structuredJson: { chief_complaint: 'Occasional exertional palpitations', onset: '1 week', severity: '3/10', red_flag: false },
    aiSummary: 'Chief Complaint: 1-week history of occasional palpitations on exertion.\nHPI: No syncope, no chest pain, no radiating discomfort.\nSuggested Pre-Visit Tests: 12-lead ECG, Thyroid panel (TSH).',
    summaryEdited: null,
    suggestedTests: [{ test: '12-Lead ECG', reason: 'Your doctor may ask for this to check baseline cardiac rhythm.' }],
    turnsCount: 2,
  },
];

const reports: ReportRec[] = [
  {
    id: 1,
    visitId: 1,
    patientId: 1,
    mimeType: 'text/plain',
    ocrText: 'APEX DIAGNOSTICS LAB REPORT\nPatient: Rahul Sharma\nHemoglobin: 13.8 g/dL (Ref: 13.0-17.0)\nFasting Glucose: 148 mg/dL (Ref: 70-100) [HIGH]\nHbA1c: 7.4 % (Ref: 4.0-5.6) [HIGH]\nTotal Cholesterol: 215 mg/dL (Ref: <200) [HIGH]\nCreatinine: 0.9 mg/dL (Ref: 0.7-1.3)',
    extractedValues: [
      { name: 'Hemoglobin', value: 13.8, unit: 'g/dL', range: '13.0-17.0', status: 'NORMAL' },
      { name: 'Fasting Glucose', value: 148, unit: 'mg/dL', range: '70-100', status: 'HIGH' },
      { name: 'HbA1c', value: 7.4, unit: '%', range: '4.0-5.6', status: 'HIGH' },
      { name: 'Total Cholesterol', value: 215, unit: 'mg/dL', range: '<200', status: 'HIGH' },
      { name: 'Creatinine', value: 0.9, unit: 'mg/dL', range: '0.7-1.3', status: 'NORMAL' },
    ],
    flaggedValues: [
      { name: 'Fasting Glucose', value: 148, unit: 'mg/dL', range: '70-100', status: 'HIGH' },
      { name: 'HbA1c', value: 7.4, unit: '%', range: '4.0-5.6', status: 'HIGH' },
      { name: 'Total Cholesterol', value: 215, unit: 'mg/dL', range: '<200', status: 'HIGH' },
    ],
    buffer: Buffer.from('APEX DIAGNOSTICS LAB REPORT\nPatient: Rahul Sharma\nHemoglobin: 13.8 g/dL\nFasting Glucose: 148 mg/dL [HIGH]\nHbA1c: 7.4 % [HIGH]\n'),
    createdAt: new Date(Date.now() - 14 * 86400_000).toISOString(),
  },
];

const prescriptions: PrescriptionRec[] = [
  {
    id: 1,
    visitId: 1,
    medicines: [
      { name: 'Paracetamol 500mg', dose: '500 mg', frequency: 'SOS (max 3/day)', duration: '3 days', instructions: 'Take after food if fever > 100 F' },
      { name: 'Warm Saline Gargles', dose: '1 glass', frequency: 'Twice daily', duration: '5 days', instructions: 'Soothes throat irritation' },
    ],
    advice: 'Stay hydrated, monitor blood glucose twice daily during fever, avoid Penicillin-class antibiotics.',
    followUpDate: new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10),
    emailedAt: new Date(Date.now() - 14 * 86400_000).toISOString(),
    createdAt: new Date(Date.now() - 14 * 86400_000).toISOString(),
  },
];

const reminders: ReminderRec[] = [
  { id: 1, patientId: 1, visitId: 1, type: 'FOLLOW_UP_CHECKIN', channel: 'EMAIL', message: 'How are you feeling 3 days after your visit with Dr. Arvind Sharma?', sendAt: new Date(Date.now() - 11 * 86400_000).toISOString(), sent: true, patientFeedback: '' },
  { id: 2, patientId: 1, visitId: 3, type: 'FOLLOW_UP_CHECKIN', channel: 'EMAIL', message: 'How are you feeling after your Cardiology review with Dr. Kavita Patel?', sendAt: new Date().toISOString(), sent: false, patientFeedback: '' },
];

const refreshTokens: RefreshTokenRec[] = [];
const auditLogs: AuditLogRec[] = [];
const otpStore = new Map<string, { hash: string; expiresAt: number }>();
const rateCounters = new Map<string, { count: number; expiresAt: number }>();

let nextId = 100;
const genId = () => ++nextId;

// --- Security & Rate Limit Utilities ---
function sha256(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

function getClientIp(req: Request): string {
  const trustProxy = process.env.TRUST_PROXY === 'true';
  if (trustProxy) {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      return xff.split(',')[0].trim();
    }
  }
  return req.socket.remoteAddress || '127.0.0.1';
}

function logAudit(userId: number | null, role: string | null, action: string, patientId: number | null, visitId: number | null, ip: string | null, details: string | null) {
  auditLogs.unshift({
    id: genId(),
    userId,
    role,
    action,
    patientId,
    visitId,
    ip,
    details,
    createdAt: new Date().toISOString(),
  });
  if (auditLogs.length > 500) auditLogs.pop();
}

function checkRateLimit(key: string, limit: number, windowSeconds: number, ip: string, userId: number | null = null, role: string | null = null): { ok: true } | { ok: false; retryAfter: number } {
  const now = Date.now();
  const entry = rateCounters.get(key);
  if (!entry || entry.expiresAt <= now) {
    rateCounters.set(key, { count: 1, expiresAt: now + windowSeconds * 1000 });
    return { ok: true };
  }
  entry.count += 1;
  if (entry.count > limit) {
    const retryAfter = Math.max(1, Math.ceil((entry.expiresAt - now) / 1000));
    logAudit(userId, role, 'RATE_LIMIT_429', null, null, ip, `Exceeded ${key} (${limit}/${windowSeconds}s)`);
    return { ok: false, retryAfter };
  }
  return { ok: true };
}

function resetRateLimit(key: string) {
  rateCounters.delete(key);
}

function validateStrongPassword(pw: string): boolean {
  if (!pw || pw.length < 10) return false;
  return /[A-Z]/.test(pw) && /[a-z]/.test(pw) && /[0-9]/.test(pw) && /[^A-Za-z0-9]/.test(pw);
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie || '';
  const out: Record<string, string> = {};
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  });
  return out;
}

function sendError(res: Response, status: number, error: string, message: string) {
  return res.status(status).json({ error, message, timestamp: new Date().toISOString() });
}

// --- RedFlagEngine (mirrors backend RedFlagEngine.java) ---
const RED_FLAG_RULES: Array<{ reason: string; patterns: RegExp[] }> = [
  {
    reason: 'Chest pain with sweating or cardiac radiation signs',
    patterns: [
      /chest\s*pain.*(sweat|paseena|arm|jaw|tight|pressure|dizzy)/i,
      /(sweat|paseena).*(chest\s*pain|seene|chhati)/i,
      /(seene|chhati|sina)\s*(me|mein|m)?\s*(tez|bahut|bhaari)?\s*dard.*(paseena|pasina|saans|ghabrahat|chakkar)/i,
      /सीने\s*में\s*दर्द.*(पसीना|सांस|घबराहट)/i,
    ],
  },
  {
    reason: 'Acute breathlessness or respiratory distress',
    patterns: [
      /(can't|cannot|unable to|hard to|difficulty)\s*breathe/i,
      /severe\s*breathless|gasping\s*for\s*air/i,
      /saans\s*(nahi|na|lene\s*mein\s*bahut|phool)/i,
      /dum\s*ghut/i,
      /सांस\s*(नहीं|लेने\s*में\s*दिक्कत|फूल)/i,
    ],
  },
  {
    reason: 'Possible stroke signs (facial droop, slurred speech, or unilateral weakness)',
    patterns: [
      /face\s*droop|slurred\s*speech|one[- ]sided\s*weakness|sudden\s*paralysis/i,
      /ek\s*taraf\s*(kamzori|sunn|lakwa)|muh\s*tedha|bolne\s*mein\s*(dikkat|ladkhada)/i,
    ],
  },
  {
    reason: 'Heavy or uncontrolled bleeding',
    patterns: [/heavy\s*bleeding|uncontrolled\s*bleeding|vomiting\s*blood|coughing\s*up\s*blood|khoon\s*ki\s*ulti/i],
  },
  {
    reason: 'Active seizure or loss of consciousness',
    patterns: [/\b(seizure|seizures|convulsion|unconscious|fainted|passed\s*out|mirgi|daura|behosh|behoshi)\b/i],
  },
  {
    reason: 'Severe allergic reaction / airway swelling',
    patterns: [/(throat|tongue|lips)\s*swelling|anaphylaxis|severe\s*allergic\s*reaction/i],
  },
  {
    reason: 'Self-harm or suicidal ideation',
    patterns: [/suicid|kill\s*myself|end\s*my\s*life|want\s*to\s*die|khudkushi|marna\s*chaht/i],
  },
  {
    reason: 'High fever in an infant',
    patterns: [/(infant|newborn|baby|month\s*old).*(high\s*fever|tez\s*bukhar|103|104|105)/i],
  },
];

function evaluateRedFlag(text: string): { triggered: boolean; reason: string | null } {
  for (const rule of RED_FLAG_RULES) {
    if (rule.patterns.some((p) => p.test(text))) {
      return { triggered: true, reason: rule.reason };
    }
  }
  return { triggered: false, reason: null };
}

// --- STOMP 1.2 WebSocket Hub ---
interface StompClientState {
  ws: WebSocket;
  user: UserRec | null;
  doctorId: number | null;
  patientId: number | null;
  subs: Map<string, string>; // subId -> destination
}

const stompClients = new Set<StompClientState>();

function buildStompFrame(command: string, headers: Record<string, string>, body = ''): string {
  let frame = `${command}\n`;
  for (const [k, v] of Object.entries(headers)) {
    frame += `${k}:${v}\n`;
  }
  frame += `\n${body}\0`;
  return frame;
}

function broadcastStomp(destination: string, payload: unknown) {
  const body = JSON.stringify(payload);
  for (const client of stompClients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    for (const [subId, dest] of client.subs.entries()) {
      if (dest === destination) {
        client.ws.send(
          buildStompFrame(
            'MESSAGE',
            {
              subscription: subId,
              destination,
              'message-id': crypto.randomUUID(),
              'content-type': 'application/json',
            },
            body
          )
        );
      }
    }
  }
}

function isTopicAllowed(user: UserRec, doctorId: number | null, patientId: number | null, dest: string): boolean {
  if (dest.startsWith('/topic/doctor/')) {
    return user.role === 'DOCTOR' && doctorId !== null && dest.startsWith(`/topic/doctor/${doctorId}/`);
  }
  if (dest.startsWith('/topic/patient/')) {
    return user.role === 'PATIENT' && patientId !== null && dest.startsWith(`/topic/patient/${patientId}/`);
  }
  if (dest.startsWith('/topic/hospital/')) {
    if (user.role === 'SUPER_ADMIN') return true;
    if (user.role === 'HOSPITAL_ADMIN' && user.hospitalId !== null) {
      return dest.startsWith(`/topic/hospital/${user.hospitalId}/`);
    }
    return false;
  }
  return false;
}

// --- Domain Helpers ---
function calcAge(dob: string | null): number | null {
  if (!dob) return null;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  const diff = Date.now() - d.getTime();
  return Math.max(0, Math.floor(diff / (365.25 * 24 * 3600_000)));
}

function isActiveStatus(s: VisitStatus): boolean {
  return s === 'BOOKED' || s === 'CHECKED_IN' || s === 'IN_CONSULT';
}

function sortedActiveQueue(doctorId: number): VisitRec[] {
  return visits
    .filter((v) => v.doctorId === doctorId && isActiveStatus(v.status))
    .sort((a, b) => {
      if (a.status === 'IN_CONSULT' && b.status !== 'IN_CONSULT') return -1;
      if (b.status === 'IN_CONSULT' && a.status !== 'IN_CONSULT') return 1;
      if (a.priority === 'EMERGENCY' && b.priority !== 'EMERGENCY') return -1;
      if (b.priority === 'EMERGENCY' && a.priority !== 'EMERGENCY') return 1;
      return a.tokenNo - b.tokenNo;
    });
}

function buildQueuePosition(visit: VisitRec) {
  const doc = doctors.find((d) => d.id === visit.doctorId)!;
  const hosp = hospitals.find((h) => h.id === visit.hospitalId)!;
  const ordered = sortedActiveQueue(visit.doctorId);
  const idx = ordered.findIndex((v) => v.id === visit.id);
  const position = idx >= 0 ? idx + 1 : 0;
  const wait = position <= 1 ? 0 : (position - 1) * doc.avgConsultMinutes;
  return {
    visitId: visit.id,
    tokenNo: visit.tokenNo,
    status: visit.status,
    priority: visit.priority,
    redFlag: visit.redFlag,
    redFlagReason: visit.redFlagReason,
    positionInQueue: position,
    estimatedWaitMinutes: wait,
    leaveNow: position > 0 && wait <= 15 && visit.status === 'BOOKED',
    doctorName: doc.name,
    department: doc.department,
    hospitalName: hosp.name,
    hospitalEmergencyContact: hosp.emergencyContact,
    createdAt: visit.createdAt,
  };
}

function buildDoctorQueueEntries(doctorId: number) {
  const doc = doctors.find((d) => d.id === doctorId)!;
  return sortedActiveQueue(doctorId).map((v, idx) => {
    const p = patients.find((pt) => pt.id === v.patientId)!;
    const iv = interviews.find((i) => i.visitId === v.id);
    return {
      visitId: v.id,
      patientId: p.id,
      patientName: p.name,
      patientPhone: p.phone,
      patientGender: p.gender,
      patientAge: calcAge(p.dob),
      allergies: p.allergies,
      chronicConditions: p.chronicConditions,
      tokenNo: v.tokenNo,
      status: v.status,
      priority: v.priority,
      redFlag: v.redFlag,
      redFlagReason: v.redFlagReason,
      estimatedWaitMinutes: idx * doc.avgConsultMinutes,
      aiSummary: iv?.aiSummary || null,
      summaryEdited: iv?.summaryEdited || null,
      suggestedTests: iv?.suggestedTests || [],
      structuredJson: iv?.structuredJson || {},
      transcript: iv?.transcript || [],
      consultationNotes: v.consultationNotes,
      createdAt: v.createdAt,
      startedAt: v.startedAt,
      endedAt: v.endedAt,
    };
  });
}

function publishQueueUpdates(doctorId: number) {
  broadcastStomp(`/topic/doctor/${doctorId}/queue`, buildDoctorQueueEntries(doctorId));
  for (const v of sortedActiveQueue(doctorId)) {
    broadcastStomp(`/topic/patient/${v.patientId}/queue`, buildQueuePosition(v));
  }
}

function createAuthSessionResponse(res: Response, user: UserRec) {
  const accessToken = jwt.sign({ sub: String(user.id), role: user.role, typ: 'access' }, JWT_SECRET, {
    expiresIn: ACCESS_TTL_SECONDS,
  });

  const rawRefresh = crypto.randomBytes(32).toString('base64url');
  refreshTokens.push({
    id: genId(),
    userId: user.id,
    tokenHash: sha256(rawRefresh),
    expiresAt: Date.now() + REFRESH_TTL_SECONDS * 1000,
    revoked: false,
  });

  res.cookie(COOKIE_NAME, rawRefresh, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/api/auth',
    maxAge: REFRESH_TTL_SECONDS * 1000,
  });

  let displayName = user.email || user.phone || 'User';
  let consentGiven = true;
  if (user.role === 'DOCTOR') {
    displayName = doctors.find((d) => d.userId === user.id)?.name || displayName;
  } else if (user.role === 'PATIENT') {
    const p = patients.find((pt) => pt.userId === user.id);
    if (p) {
      displayName = p.name || p.phone;
      consentGiven = Boolean(p.consentGivenAt);
    } else {
      consentGiven = false;
    }
  }

  return {
    accessToken,
    expiresInSeconds: ACCESS_TTL_SECONDS,
    userId: user.id,
    role: user.role,
    hospitalId: user.hospitalId,
    displayName,
    consentGiven,
  };
}

// --- Adaptive Multilingual AI Interviewer (Mock / Claude fallback) ---
function runMockInterviewTurn(patient: PatientRec, doctor: DoctorRec, iv: InterviewRec, userMessage: string, language: string) {
  const msgLower = userMessage.toLowerCase();
  const askedCount = iv.transcript.filter((m) => m.role === 'user').length;
  const rf = evaluateRedFlag(userMessage);

  const age = calcAge(patient.dob);
  const patientLabs = reports.filter((r) => r.visitId === iv.visitId);
  const flaggedLabs = patientLabs.flatMap((r) => r.flaggedValues);

  let reply = '';
  let quickReplies: string[] = [];
  let complete = false;

  if (rf.triggered) {
    reply =
      language === 'Hindi'
        ? `आपातकालीन चेतावनी: ${rf.reason}। कृपया तुरंत अस्पताल के इमरजेंसी डेस्क पर जाएँ। आपका टोकन सबसे ऊपर कर दिया गया है।`
        : language === 'Hinglish'
        ? `EMERGENCY ALERT: Aapke lakshan (${rf.reason}) turant doctor checkup maangte hain. Kripya seedha hospital ke Emergency Desk par jayein — aapka token #1 priority par pin kar diya gaya hai.`
        : `EMERGENCY ALERT: Your symptoms (${rf.reason}) require immediate emergency evaluation. Please go straight to the hospital emergency desk — your token has been pinned to the top.`;
    complete = true;
  } else if (askedCount === 1) {
    reply =
      language === 'Hindi'
        ? `समझा। यह परेशानी कितने दिनों से है और इसकी तीव्रता (1 से 10 में) कितनी है?`
        : language === 'Hinglish'
        ? `Samjha, dhanyavaad. Yeh takleef kab se shuru hui aur dard/pareshaani 1 se 10 mein kitni tez hai?`
        : `Understood. How many days ago did this start, and how severe is it on a scale of 1 to 10?`;
    quickReplies =
      language === 'Hinglish'
        ? ['2-3 din se, mild (4/10)', '1 hafte se, moderate (6/10)', 'Aaj subah se tez (8/10)']
        : language === 'Hindi'
        ? ['2-3 दिन से, हल्का (4/10)', '1 हफ्ते से, मध्यम (6/10)', 'आज सुबह से तेज़ (8/10)']
        : ['2-3 days, mild (4/10)', '1 week, moderate (6/10)', 'Started today, severe (8/10)'];
  } else if (askedCount === 2) {
    const allergyMention = patient.allergies && patient.allergies !== 'None known' ? ` (${patient.allergies} allergy noted)` : '';
    reply =
      language === 'Hindi'
        ? `क्या इसके साथ बुखार, चक्कर, या सांस फूलने जैसा कोई लक्षण है${allergyMention}?`
        : language === 'Hinglish'
        ? `Kya iske saath bukhar, chakkar, ulti, ya saans phoolne jaisi koi dikkat hai${allergyMention}?`
        : `Are you experiencing any associated fever, dizziness, nausea, or shortness of breath${allergyMention}?`;
    quickReplies =
      language === 'Hinglish'
        ? ['Halka bukhar hai, saans normal', 'Nahi, sirf yahi lakshan hain', 'Halka chakkar aur kamzori hai']
        : language === 'Hindi'
        ? ['हल्का बुखार है, सांस सामान्य है', 'नहीं, केवल यही लक्षण हैं', 'हल्का चक्कर और कमज़ोरी है']
        : ['Mild fever only, breathing fine', 'No other associated symptoms', 'Mild dizziness and fatigue'];
  } else {
    reply =
      language === 'Hindi'
        ? `धन्यवाद। आपकी पूरी जानकारी ${doctor.name} के लिए एक पेज के सारांश में तैयार है। आप पुरानी रिपोर्ट अपलोड कर सकते हैं या लाइव टोकन देख सकते हैं।`
        : language === 'Hinglish'
        ? `Shukriya! Aapki poori pre-visit jankari ${doctor.name} ke liye one-page summary mein ready hai. Aap chahein toh purani lab report upload karein ya apna live queue token dekhein.`
        : `Thank you! Your pre-visit summary is ready for ${doctor.name}. You can upload any prior lab reports below or proceed to your live queue ticket.`;
    complete = true;
  }

  const userMessagesText = iv.transcript
    .filter((m) => m.role === 'user')
    .map((m) => m.content)
    .join(' | ');

  const suggestedTests: Array<{ test: string; reason: string }> = [];
  if (doctor.department === 'Cardiology' || msgLower.includes('chest') || msgLower.includes('seene') || msgLower.includes('palpit')) {
    suggestedTests.push({ test: '12-Lead ECG', reason: 'Your doctor may ask for this to check baseline cardiac rhythm.' });
  }
  if (msgLower.includes('bukhar') || msgLower.includes('fever') || msgLower.includes('बुखार') || suggestedTests.length === 0) {
    suggestedTests.push({ test: 'Complete Blood Count (CBC)', reason: 'Your doctor may ask for this to evaluate baseline blood counts and infection markers.' });
  }
  if ((patient.chronicConditions || '').toLowerCase().includes('diabetes')) {
    suggestedTests.push({ test: 'Fasting Blood Glucose / HbA1c', reason: 'Your doctor may ask for this given your recorded history of Diabetes.' });
  }

  const flaggedText = flaggedLabs.length > 0 ? `\nFlagged Lab Values: ${flaggedLabs.map((l) => `${l.name}: ${l.value} ${l.unit} (${l.status})`).join(', ')}` : '';
  const rfText = rf.triggered ? `\nURGENT RED FLAG: ${rf.reason}` : '';

  const aiSummary =
    `Patient: ${patient.name} (${age ?? 'N/A'}y ${patient.gender || ''})\n` +
    `Known Allergies: ${patient.allergies || 'None'} | Chronic Conditions: ${patient.chronicConditions || 'None'}\n` +
    `Reported Symptoms (${language}): ${userMessagesText}\n` +
    `Suggested Pre-Visit Tests (AI assist only, physician decides): ${suggestedTests.map((s) => s.test).join(', ')}` +
    flaggedText +
    rfText;

  iv.aiSummary = aiSummary;
  iv.suggestedTests = suggestedTests;
  iv.structuredJson = {
    chief_complaint: iv.transcript.find((m) => m.role === 'user')?.content || '',
    language,
    red_flag: rf.triggered,
    red_flag_reason: rf.reason,
    allergies: patient.allergies,
    chronic_conditions: patient.chronicConditions,
  };

  return { reply, quickReplies, suggestedTests, aiSummary, complete, redFlag: rf };
}

function extractLabReport(buffer: Buffer, originalName: string, mimeType: string) {
  const ascii = buffer.toString('utf8');
  const metrics: LabMetric[] = [];
  const add = (name: string, value: number, unit: string, range: string, low: number, high: number) => {
    const status: LabMetric['status'] = value < low ? 'LOW' : value > high ? 'HIGH' : 'NORMAL';
    metrics.push({ name, value, unit, range, status });
  };

  const hbMatch = ascii.match(/hemoglobin[:\s]+(\d+(?:\.\d+)?)/i);
  const gluMatch = ascii.match(/(?:fasting\s*)?glucose[:\s]+(\d+(?:\.\d+)?)/i);
  const hba1cMatch = ascii.match(/hba1c[:\s]+(\d+(?:\.\d+)?)/i);

  if (hbMatch || gluMatch || hba1cMatch) {
    if (hbMatch) add('Hemoglobin', Number(hbMatch[1]), 'g/dL', '13.0-17.0', 13.0, 17.0);
    if (gluMatch) add('Fasting Glucose', Number(gluMatch[1]), 'mg/dL', '70-100', 70, 100);
    if (hba1cMatch) add('HbA1c', Number(hba1cMatch[1]), '%', '4.0-5.6', 4.0, 5.6);
  } else {
    // Built-in mock OCR extractor for uploaded PDF/image lab reports
    add('Hemoglobin', 11.4, 'g/dL', '13.0-17.0', 13.0, 17.0);
    add('Fasting Glucose', 152, 'mg/dL', '70-100', 70, 100);
    add('LDL Cholesterol', 144, 'mg/dL', '<100', 0, 100);
    add('Serum Creatinine', 1.0, 'mg/dL', '0.7-1.3', 0.7, 1.3);
  }

  const flagged = metrics.filter((m) => m.status !== 'NORMAL');
  const ocrText =
    `OCR Lab Report (${originalName}, ${mimeType})\n` +
    metrics.map((m) => `${m.name}: ${m.value} ${m.unit} (Ref ${m.range}) [${m.status}]`).join('\n');

  return { ocrText, extractedValues: metrics, flaggedValues: flagged };
}

function validateMagicBytes(buf: Buffer, declaredMime: string): string | null {
  if (buf.length >= 4 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) {
    return 'application/pdf';
  }
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (declaredMime === 'text/plain') return 'text/plain';
  return null;
}

function generatePrescriptionPdf(rx: PrescriptionRec, visit: VisitRec, patient: PatientRec, doctor: DoctorRec, hospital: HospitalRec): Promise<Buffer> {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ margin: 48, size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));

    doc.fontSize(18).fillColor('#0F766E').text(hospital.name);
    doc.fontSize(10).fillColor('#475569').text(`${hospital.address}, ${hospital.city} | Emergency: ${hospital.emergencyContact}`);
    doc.moveDown(0.5);
    doc.moveTo(48, doc.y).lineTo(547, doc.y).stroke('#CBD5E1');
    doc.moveDown(0.8);

    doc.fontSize(12).fillColor('#0F172A').text(`Prescribing Physician: ${doctor.name} (${doctor.department})`);
    doc.fontSize(10).fillColor('#475569').text(`Medical Reg. No: ${doctor.registrationNumber}   |   Visit #${visit.id}   |   Token #${visit.tokenNo}`);
    doc.moveDown(0.6);

    doc.fontSize(11).fillColor('#0F172A').text(`Patient: ${patient.name} (${patient.gender || 'N/A'})   |   Phone: ${patient.phone}`);
    doc.fontSize(10).fillColor('#991B1B').text(`Allergies: ${patient.allergies || 'None'}   |   Chronic: ${patient.chronicConditions || 'None'}`);
    doc.moveDown(1);

    doc.fontSize(13).fillColor('#0F766E').text('Rx — Prescribed Medications');
    doc.moveDown(0.4);
    rx.medicines.forEach((m, idx) => {
      doc.fontSize(11).fillColor('#0F172A').text(`${idx + 1}. ${m.name} — ${m.dose}`);
      doc.fontSize(10).fillColor('#475569').text(`   Frequency: ${m.frequency} | Duration: ${m.duration} | ${m.instructions || 'As directed'}`);
      doc.moveDown(0.3);
    });

    doc.moveDown(0.6);
    doc.fontSize(12).fillColor('#0F172A').text('Clinical Advice');
    doc.fontSize(10).fillColor('#334155').text(rx.advice || 'Follow standard hydration and rest precautions.');
    if (rx.followUpDate) {
      doc.moveDown(0.4);
      doc.fontSize(10).fillColor('#0F766E').text(`Follow-up Date: ${rx.followUpDate}`);
    }

    doc.moveDown(2);
    doc.fontSize(8).fillColor('#64748B').text('Generated by QueueLess Pre-Visit Clinic Platform. All prescriptions are authored and verified by the licensed physician.');
    doc.end();
  });
}

// --- Express App & Security Middleware ---
async function bootstrap() {
  const app = express();
  const server = http.createServer(app);
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

  app.use(express.json({ limit: '2mb' }));

  // Security headers (mirror Spring Security config)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Global per-IP rate limiter (100/min)
  app.use('/api', (req: AuthedRequest, res: Response, next: NextFunction) => {
    const ip = getClientIp(req);
    req.clientIp = ip;
    const rl = checkRateLimit(`ip:global:${ip}`, 100, 60, ip);
    if (!rl.ok) {
      res.setHeader('Retry-After', String(rl.retryAfter));
      return sendError(res, 429, 'RATE_LIMIT_EXCEEDED', 'Too many requests. Please try again shortly.');
    }
    next();
  });

  // Auth middleware helper
  function requireAuth(allowedRoles?: Role[]) {
    return (req: AuthedRequest, res: Response, next: NextFunction) => {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required to access this resource.');
      }
      const token = authHeader.slice(7);
      try {
        const claims = jwt.verify(token, JWT_SECRET) as { sub?: string; typ?: string };
        if (claims.typ !== 'access' || !claims.sub) {
          return sendError(res, 401, 'UNAUTHORIZED', 'Invalid access token.');
        }
        const userId = Number(claims.sub);
        const user = users.find((u) => u.id === userId);
        if (!user || !user.enabled) {
          return sendError(res, 401, 'UNAUTHORIZED', 'Account is disabled or unavailable.');
        }
        if (user.role === 'DOCTOR') {
          const doc = doctors.find((d) => d.userId === user.id);
          if (!doc || doc.status !== 'ACTIVE') {
            return sendError(res, 401, 'UNAUTHORIZED', 'Doctor account is not active.');
          }
        }
        if (allowedRoles && !allowedRoles.includes(user.role)) {
          return sendError(res, 403, 'FORBIDDEN', 'You do not have permission to perform this action.');
        }
        req.user = user;
        next();
      } catch {
        return sendError(res, 401, 'UNAUTHORIZED', 'Invalid or expired access token.');
      }
    };
  }

  // --- AUTH ENDPOINTS ---
  app.get('/api/auth/me', requireAuth(), (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    let displayName = user.email || user.phone || 'User';
    let consentGiven = true;
    if (user.role === 'DOCTOR') {
      displayName = doctors.find((d) => d.userId === user.id)?.name || displayName;
    } else if (user.role === 'PATIENT') {
      const p = patients.find((pt) => pt.userId === user.id);
      displayName = p?.name || p?.phone || displayName;
      consentGiven = Boolean(p?.consentGivenAt);
    }
    res.json({
      userId: user.id,
      role: user.role,
      hospitalId: user.hospitalId,
      displayName,
      consentGiven,
    });
  });

  app.post('/api/auth/logout', requireAuth(), (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    refreshTokens.forEach((rt) => {
      if (rt.userId === user.id) rt.revoked = true;
    });
    logAudit(user.id, user.role, 'LOGOUT', null, null, req.clientIp || null, 'Revoked all refresh tokens');
    res.clearCookie(COOKIE_NAME, { path: '/api/auth' });
    res.json({ message: 'Logged out successfully' });
  });

  app.post('/api/auth/refresh', (req: AuthedRequest, res: Response) => {
    const cookies = parseCookies(req);
    const raw = cookies[COOKIE_NAME];
    if (!raw) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Missing refresh token.');
    }
    const hash = sha256(raw);
    const existing = refreshTokens.find((rt) => rt.tokenHash === hash);
    if (!existing) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Invalid refresh token.');
    }
    if (existing.revoked || existing.expiresAt <= Date.now()) {
      // Reuse detection: revoke ALL tokens for this user
      refreshTokens.forEach((rt) => {
        if (rt.userId === existing.userId) rt.revoked = true;
      });
      logAudit(existing.userId, null, 'REFRESH_TOKEN_REUSE', null, null, req.clientIp || null, 'Revoked all user refresh tokens on reuse attempt');
      res.clearCookie(COOKIE_NAME, { path: '/api/auth' });
      return sendError(res, 401, 'UNAUTHORIZED', 'Refresh token was already used or expired. All sessions revoked.');
    }
    const user = users.find((u) => u.id === existing.userId);
    if (!user || !user.enabled) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Account is disabled.');
    }
    existing.revoked = true;
    res.json(createAuthSessionResponse(res, user));
  });

  app.post('/api/auth/patient/send-otp', (req: AuthedRequest, res: Response) => {
    const phone = String(req.body?.phone || '').trim();
    if (!/^\+?[0-9]{10,15}$/.test(phone)) {
      return sendError(res, 400, 'BAD_REQUEST', 'Invalid phone number format.');
    }
    const ip = req.clientIp || '127.0.0.1';
    const rlPhone = checkRateLimit(`otp:send:phone:${phone}`, 3, 3600, ip);
    if (!rlPhone.ok) {
      res.setHeader('Retry-After', String(rlPhone.retryAfter));
      return sendError(res, 429, 'RATE_LIMIT_EXCEEDED', 'OTP limit reached for this phone number.');
    }
    const rlIp = checkRateLimit(`otp:send:ip:${ip}`, 10, 3600, ip);
    if (!rlIp.ok) {
      res.setHeader('Retry-After', String(rlIp.retryAfter));
      return sendError(res, 429, 'RATE_LIMIT_EXCEEDED', 'OTP limit reached for this IP address.');
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    otpStore.set(`PATIENT:${phone}`, { hash: sha256(otp), expiresAt: Date.now() + 5 * 60_000 });
    res.setHeader('X-Dev-Otp', otp);
    res.json({ message: 'If the phone number is valid, a 6-digit OTP has been sent.' });
  });

  app.post('/api/auth/patient/verify-otp', (req: AuthedRequest, res: Response) => {
    const phone = String(req.body?.phone || '').trim();
    const otp = String(req.body?.otp || '').trim();
    const ip = req.clientIp || '127.0.0.1';

    const rl = checkRateLimit(`otp:verify:PATIENT:${phone}`, 5, 600, ip);
    if (!rl.ok) {
      res.setHeader('Retry-After', String(rl.retryAfter));
      return sendError(res, 429, 'RATE_LIMIT_EXCEEDED', 'Too many failed OTP attempts. Locked for 10 minutes.');
    }

    const rec = otpStore.get(`PATIENT:${phone}`);
    if (!rec || rec.expiresAt <= Date.now() || rec.hash !== sha256(otp)) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Invalid or expired OTP.');
    }
    otpStore.delete(`PATIENT:${phone}`);
    resetRateLimit(`otp:verify:PATIENT:${phone}`);

    let user = users.find((u) => u.phone === phone && u.role === 'PATIENT');
    if (!user) {
      const uid = genId();
      user = { id: uid, email: null, phone, passwordHash: null, role: 'PATIENT', hospitalId: null, enabled: true };
      users.push(user);
      patients.push({
        id: genId(),
        userId: uid,
        name: 'Patient',
        gender: 'Male',
        dob: '1992-01-01',
        email: '',
        phone,
        allergies: '',
        chronicConditions: '',
        consentGivenAt: null,
      });
    }
    logAudit(user.id, 'PATIENT', 'PATIENT_LOGIN', patients.find((p) => p.userId === user!.id)?.id || null, null, ip, 'OTP login verified');
    res.json(createAuthSessionResponse(res, user));
  });

  app.post('/api/auth/doctor/register', (req: AuthedRequest, res: Response) => {
    const { name, email, password, hospitalId, department, registrationNumber } = req.body || {};
    if (!name || !email || !password || !hospitalId || !department || !registrationNumber) {
      return sendError(res, 400, 'BAD_REQUEST', 'All doctor registration fields are required.');
    }
    if (!validateStrongPassword(password)) {
      return sendError(res, 400, 'BAD_REQUEST', 'Password must be at least 10 characters with uppercase, lowercase, digit, and special character.');
    }
    if (users.some((u) => u.email?.toLowerCase() === String(email).toLowerCase())) {
      return sendError(res, 400, 'BAD_REQUEST', 'Email is already registered.');
    }
    const uid = genId();
    const docId = genId();
    users.push({
      id: uid,
      email: String(email).toLowerCase(),
      phone: null,
      passwordHash: bcrypt.hashSync(password, 12),
      role: 'DOCTOR',
      hospitalId: Number(hospitalId),
      enabled: false,
    });
    doctors.push({
      id: docId,
      userId: uid,
      hospitalId: Number(hospitalId),
      name,
      department,
      registrationNumber,
      certificateUrl: `pending/${docId}.pdf`,
      status: 'PENDING',
      avgConsultMinutes: 10,
      schedule: { days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], slots: '09:00-14:00' },
    });
    logAudit(uid, 'DOCTOR', 'DOCTOR_REGISTERED', null, null, req.clientIp || null, `Pending approval at hospital ${hospitalId}`);
    res.status(201).json({ doctorId: docId, status: 'PENDING', message: 'Registration submitted. Awaiting approval from Hospital Admin.' });
  });

  app.post('/api/auth/doctor/login', (req: AuthedRequest, res: Response) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const ip = req.clientIp || '127.0.0.1';

    const rl = checkRateLimit(`doctor:login:ip:${ip}`, 5, 900, ip);
    if (!rl.ok) {
      res.setHeader('Retry-After', String(rl.retryAfter));
      return sendError(res, 429, 'RATE_LIMIT_EXCEEDED', 'Too many doctor login attempts.');
    }

    const user = users.find((u) => u.email?.toLowerCase() === email && u.role === 'DOCTOR');
    const doc = user ? doctors.find((d) => d.userId === user.id) : null;
    if (!user || !user.passwordHash || !bcrypt.compareSync(password, user.passwordHash)) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Invalid email or password.');
    }
    if (!user.enabled || !doc || doc.status !== 'ACTIVE') {
      return sendError(res, 403, 'FORBIDDEN', 'Doctor account is not ACTIVE.');
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    otpStore.set(`DOCTOR:${email}`, { hash: sha256(otp), expiresAt: Date.now() + 5 * 60_000 });
    res.setHeader('X-Dev-Otp', otp);
    res.json({ message: '2FA verification code sent to registered email.' });
  });

  app.post('/api/auth/doctor/verify-otp', (req: AuthedRequest, res: Response) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const otp = String(req.body?.otp || '').trim();
    const ip = req.clientIp || '127.0.0.1';

    const rl = checkRateLimit(`otp:verify:DOCTOR:${email}`, 5, 600, ip);
    if (!rl.ok) {
      res.setHeader('Retry-After', String(rl.retryAfter));
      return sendError(res, 429, 'RATE_LIMIT_EXCEEDED', 'Too many failed 2FA attempts.');
    }

    const rec = otpStore.get(`DOCTOR:${email}`);
    if (!rec || rec.expiresAt <= Date.now() || rec.hash !== sha256(otp)) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Invalid or expired 2FA code.');
    }
    const user = users.find((u) => u.email?.toLowerCase() === email && u.role === 'DOCTOR');
    const doc = user ? doctors.find((d) => d.userId === user.id) : null;
    if (!user || !user.enabled || !doc || doc.status !== 'ACTIVE') {
      return sendError(res, 403, 'FORBIDDEN', 'Doctor account is not active.');
    }

    otpStore.delete(`DOCTOR:${email}`);
    resetRateLimit(`otp:verify:DOCTOR:${email}`);
    logAudit(user.id, 'DOCTOR', 'DOCTOR_LOGIN', null, null, ip, '2FA verified');
    res.json(createAuthSessionResponse(res, user));
  });

  app.post('/api/auth/admin/login', (req: AuthedRequest, res: Response) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const ip = req.clientIp || '127.0.0.1';

    const rl = checkRateLimit(`admin:login:ip:${ip}`, 5, 900, ip);
    if (!rl.ok) {
      res.setHeader('Retry-After', String(rl.retryAfter));
      return sendError(res, 429, 'RATE_LIMIT_EXCEEDED', 'Too many admin login attempts.');
    }

    const user = users.find(
      (u) => u.email?.toLowerCase() === email && (u.role === 'HOSPITAL_ADMIN' || u.role === 'SUPER_ADMIN')
    );
    if (!user || !user.enabled || !user.passwordHash || !bcrypt.compareSync(password, user.passwordHash)) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Invalid admin credentials.');
    }
    logAudit(user.id, user.role, 'ADMIN_LOGIN', null, null, ip, 'Admin authenticated');
    res.json(createAuthSessionResponse(res, user));
  });

  // --- PUBLIC HOSPITAL DISCOVERY ---
  app.get('/api/hospitals', (_req: Request, res: Response) => {
    res.json(hospitals);
  });

  app.get('/api/hospitals/:hospitalId/doctors', (req: Request, res: Response) => {
    const hospitalId = Number(req.params.hospitalId);
    const list = doctors
      .filter((d) => d.hospitalId === hospitalId && d.status === 'ACTIVE')
      .map((d) => {
        const qLen = sortedActiveQueue(d.id).length;
        return {
          id: d.id,
          hospitalId: d.hospitalId,
          name: d.name,
          department: d.department,
          avgConsultMinutes: d.avgConsultMinutes,
          queueLength: qLen,
          estimatedWaitMinutes: qLen * d.avgConsultMinutes,
          schedule: d.schedule,
          available: true,
        };
      });
    res.json(list);
  });

  // --- PATIENT ROUTES ---
  function getPatientForUser(userId: number): PatientRec | null {
    return patients.find((p) => p.userId === userId) || null;
  }

  function getOwnedVisitForPatient(userId: number, visitId: number): { patient: PatientRec; visit: VisitRec } | null {
    const patient = getPatientForUser(userId);
    const visit = visits.find((v) => v.id === visitId);
    if (!patient || !visit || visit.patientId !== patient.id) return null;
    return { patient, visit };
  }

  app.post('/api/patient/consent', requireAuth(['PATIENT']), (req: AuthedRequest, res: Response) => {
    const p = getPatientForUser(req.user!.id);
    if (!p) return sendError(res, 404, 'NOT_FOUND', 'Patient record not found.');
    if (!req.body?.accepted) return sendError(res, 400, 'BAD_REQUEST', 'Consent must be accepted to continue.');
    p.consentGivenAt = new Date().toISOString();
    logAudit(req.user!.id, 'PATIENT', 'DPDP_CONSENT_ACCEPTED', p.id, null, req.clientIp || null, 'Consent recorded');
    res.json({ consentGiven: true, consentGivenAt: p.consentGivenAt });
  });

  app.get('/api/patient/profile', requireAuth(['PATIENT']), (req: AuthedRequest, res: Response) => {
    const p = getPatientForUser(req.user!.id);
    if (!p) return sendError(res, 404, 'NOT_FOUND', 'Patient not found.');
    logAudit(req.user!.id, 'PATIENT', 'PATIENT_VIEW_PROFILE', p.id, null, req.clientIp || null, null);
    res.json({ ...p, consentGiven: Boolean(p.consentGivenAt) });
  });

  app.put('/api/patient/profile', requireAuth(['PATIENT']), (req: AuthedRequest, res: Response) => {
    const p = getPatientForUser(req.user!.id);
    if (!p) return sendError(res, 404, 'NOT_FOUND', 'Patient not found.');
    const { name, gender, dob, email, allergies, chronicConditions } = req.body || {};
    if (name !== undefined) p.name = String(name);
    if (gender !== undefined) p.gender = String(gender);
    if (dob !== undefined) p.dob = String(dob);
    if (email !== undefined) p.email = String(email);
    if (allergies !== undefined) p.allergies = String(allergies);
    if (chronicConditions !== undefined) p.chronicConditions = String(chronicConditions);
    res.json({ ...p, consentGiven: Boolean(p.consentGivenAt) });
  });

  app.post('/api/patient/visits', requireAuth(['PATIENT']), (req: AuthedRequest, res: Response) => {
    const p = getPatientForUser(req.user!.id);
    if (!p || !p.consentGivenAt) {
      return sendError(res, 403, 'FORBIDDEN', 'DPDP consent must be accepted before booking.');
    }
    const hospitalId = Number(req.body?.hospitalId);
    const doctorId = Number(req.body?.doctorId);
    const language = String(req.body?.language || 'Hinglish');
    const doc = doctors.find((d) => d.id === doctorId && d.hospitalId === hospitalId && d.status === 'ACTIVE');
    if (!doc) return sendError(res, 404, 'NOT_FOUND', 'Selected active doctor not found at this hospital.');

    const maxToken = visits
      .filter((v) => v.doctorId === doctorId)
      .reduce((m, v) => Math.max(m, v.tokenNo), 0);

    const visit: VisitRec = {
      id: genId(),
      patientId: p.id,
      doctorId: doc.id,
      hospitalId,
      status: 'BOOKED',
      tokenNo: maxToken + 1,
      priority: 'NORMAL',
      redFlag: false,
      redFlagReason: null,
      consultationNotes: null,
      createdAt: new Date().toISOString(),
      startedAt: null,
      endedAt: null,
    };
    visits.push(visit);

    const greeting =
      language === 'Hindi'
        ? `नमस्ते ${p.name}! मैं ${doc.name} (${doc.department}) के लिए आपकी प्रारंभिक जानकारी ले रहा हूँ। आज आपको क्या मुख्य समस्या हो रही है?`
        : language === 'Hinglish'
        ? `Namaste ${p.name}! Main ${doc.name} (${doc.department}) ke liye aapki pre-visit details le raha hoon. Aaj aapko kya main takleef ho rahi hai?`
        : `Hello ${p.name}! I am preparing your pre-visit brief for ${doc.name} (${doc.department}). What is your main symptom today?`;

    interviews.push({
      id: genId(),
      visitId: visit.id,
      language,
      transcript: [{ role: 'assistant', content: greeting, timestamp: new Date().toISOString() }],
      structuredJson: {},
      aiSummary: '',
      summaryEdited: null,
      suggestedTests: [],
      turnsCount: 1,
    });

    logAudit(req.user!.id, 'PATIENT', 'VISIT_BOOKED', p.id, visit.id, req.clientIp || null, `Doctor ${doc.id}`);
    publishQueueUpdates(doc.id);
    res.status(201).json(buildQueuePosition(visit));
  });

  app.get('/api/patient/visits/:visitId', requireAuth(['PATIENT']), (req: AuthedRequest, res: Response) => {
    const owned = getOwnedVisitForPatient(req.user!.id, Number(req.params.visitId));
    if (!owned) return sendError(res, 404, 'NOT_FOUND', 'Visit not found.');
    const iv = interviews.find((i) => i.visitId === owned.visit.id) || null;
    const visitReports = reports.filter((r) => r.visitId === owned.visit.id).map(({ buffer: _b, ...rest }) => rest);
    const rx = prescriptions.find((p) => p.visitId === owned.visit.id) || null;
    res.json({
      queue: buildQueuePosition(owned.visit),
      interview: iv,
      reports: visitReports,
      hasPrescription: Boolean(rx),
      prescription: rx,
    });
  });

  app.post('/api/patient/visits/:visitId/interview', requireAuth(['PATIENT']), (req: AuthedRequest, res: Response) => {
    const owned = getOwnedVisitForPatient(req.user!.id, Number(req.params.visitId));
    if (!owned) return sendError(res, 404, 'NOT_FOUND', 'Visit not found.');
    const ip = req.clientIp || '127.0.0.1';
    const rlMin = checkRateLimit(`ai:msg:min:${req.user!.id}`, 5, 60, ip, req.user!.id, 'PATIENT');
    if (!rlMin.ok) {
      res.setHeader('Retry-After', String(rlMin.retryAfter));
      return sendError(res, 429, 'RATE_LIMIT_EXCEEDED', 'AI interview rate limit (5/min) exceeded.');
    }
    const rlHr = checkRateLimit(`ai:msg:hr:${req.user!.id}`, 40, 3600, ip, req.user!.id, 'PATIENT');
    if (!rlHr.ok) {
      res.setHeader('Retry-After', String(rlHr.retryAfter));
      return sendError(res, 429, 'RATE_LIMIT_EXCEEDED', 'AI interview hourly limit (40/hr) exceeded.');
    }

    const message = String(req.body?.message || '').trim();
    if (!message) return sendError(res, 400, 'BAD_REQUEST', 'Message cannot be empty.');
    const iv = interviews.find((i) => i.visitId === owned.visit.id);
    if (!iv) return sendError(res, 404, 'NOT_FOUND', 'Interview not found.');
    if (iv.turnsCount >= 15) return sendError(res, 400, 'BAD_REQUEST', 'Maximum interview turns (15) reached.');

    const language = String(req.body?.language || iv.language || 'Hinglish');
    iv.language = language;
    iv.transcript.push({ role: 'user', content: message, timestamp: new Date().toISOString() });
    iv.turnsCount += 1;

    const doc = doctors.find((d) => d.id === owned.visit.doctorId)!;
    const result = runMockInterviewTurn(owned.patient, doc, iv, message, language);
    iv.transcript.push({ role: 'assistant', content: result.reply, timestamp: new Date().toISOString() });
    iv.turnsCount += 1;

    if (result.redFlag.triggered) {
      owned.visit.redFlag = true;
      owned.visit.redFlagReason = result.redFlag.reason;
      owned.visit.priority = 'EMERGENCY';
      const alertPayload = {
        visitId: owned.visit.id,
        tokenNo: owned.visit.tokenNo,
        patientName: owned.patient.name,
        doctorName: doc.name,
        department: doc.department,
        reason: result.redFlag.reason,
        timestamp: new Date().toISOString(),
      };
      logAudit(req.user!.id, 'PATIENT', 'RED_FLAG_ALERT', owned.patient.id, owned.visit.id, ip, result.redFlag.reason);
      broadcastStomp(`/topic/doctor/${doc.id}/alerts`, alertPayload);
      broadcastStomp(`/topic/hospital/${owned.visit.hospitalId}/alerts`, alertPayload);
    }

    publishQueueUpdates(doc.id);
    res.json({
      assistantMessage: result.reply,
      quickReplies: result.quickReplies,
      suggestedTests: result.suggestedTests,
      aiSummary: result.aiSummary,
      interviewComplete: result.complete,
      redFlag: result.redFlag.triggered,
      redFlagReason: result.redFlag.reason,
      transcript: iv.transcript,
    });
  });

  app.post('/api/patient/visits/:visitId/reports', requireAuth(['PATIENT']), upload.single('file'), (req: AuthedRequest, res: Response) => {
    const owned = getOwnedVisitForPatient(req.user!.id, Number(req.params.visitId));
    if (!owned) return sendError(res, 404, 'NOT_FOUND', 'Visit not found.');
    const ip = req.clientIp || '127.0.0.1';
    const rl = checkRateLimit(`report:upload:${req.user!.id}`, 10, 3600, ip, req.user!.id, 'PATIENT');
    if (!rl.ok) {
      res.setHeader('Retry-After', String(rl.retryAfter));
      return sendError(res, 429, 'RATE_LIMIT_EXCEEDED', 'Report upload hourly limit (10/hr) exceeded.');
    }
    if (!req.file) return sendError(res, 400, 'BAD_REQUEST', 'File is required.');
    const validMime = validateMagicBytes(req.file.buffer, req.file.mimetype);
    if (!validMime) {
      return sendError(res, 400, 'BAD_REQUEST', 'Unsupported file format. Upload PDF, JPG, or PNG.');
    }

    const parsed = extractLabReport(req.file.buffer, req.file.originalname, validMime);
    const report: ReportRec = {
      id: genId(),
      visitId: owned.visit.id,
      patientId: owned.patient.id,
      mimeType: validMime,
      ocrText: parsed.ocrText,
      extractedValues: parsed.extractedValues,
      flaggedValues: parsed.flaggedValues,
      buffer: req.file.buffer,
      createdAt: new Date().toISOString(),
    };
    reports.push(report);
    logAudit(req.user!.id, 'PATIENT', 'REPORT_UPLOADED', owned.patient.id, owned.visit.id, ip, `${validMime}, ${parsed.flaggedValues.length} flagged`);
    const { buffer: _b, ...dto } = report;
    res.status(201).json(dto);
  });

  app.get('/api/patient/visits/:visitId/reports', requireAuth(['PATIENT']), (req: AuthedRequest, res: Response) => {
    const owned = getOwnedVisitForPatient(req.user!.id, Number(req.params.visitId));
    if (!owned) return sendError(res, 404, 'NOT_FOUND', 'Visit not found.');
    res.json(reports.filter((r) => r.visitId === owned.visit.id).map(({ buffer: _b, ...rest }) => rest));
  });

  app.get('/api/patient/visits/:visitId/reports/:reportId/file', requireAuth(['PATIENT']), (req: AuthedRequest, res: Response) => {
    const owned = getOwnedVisitForPatient(req.user!.id, Number(req.params.visitId));
    if (!owned) return sendError(res, 404, 'NOT_FOUND', 'Visit not found.');
    const rep = reports.find((r) => r.id === Number(req.params.reportId) && r.visitId === owned.visit.id);
    if (!rep) return sendError(res, 404, 'NOT_FOUND', 'Report not found.');
    res.setHeader('Content-Type', rep.mimeType);
    res.send(rep.buffer);
  });

  app.get('/api/patient/visits/:visitId/queue', requireAuth(['PATIENT']), (req: AuthedRequest, res: Response) => {
    const owned = getOwnedVisitForPatient(req.user!.id, Number(req.params.visitId));
    if (!owned) return sendError(res, 404, 'NOT_FOUND', 'Visit not found.');
    res.json(buildQueuePosition(owned.visit));
  });

  app.get('/api/patient/visits/:visitId/prescription/pdf', requireAuth(['PATIENT']), async (req: AuthedRequest, res: Response) => {
    const owned = getOwnedVisitForPatient(req.user!.id, Number(req.params.visitId));
    if (!owned) return sendError(res, 404, 'NOT_FOUND', 'Visit not found.');
    const rx = prescriptions.find((p) => p.visitId === owned.visit.id);
    if (!rx) return sendError(res, 404, 'NOT_FOUND', 'Prescription not found.');
    const doc = doctors.find((d) => d.id === owned.visit.doctorId)!;
    const hosp = hospitals.find((h) => h.id === owned.visit.hospitalId)!;
    const pdfBuffer = await generatePrescriptionPdf(rx, owned.visit, owned.patient, doc, hosp);
    logAudit(req.user!.id, 'PATIENT', 'PRESCRIPTION_PDF_DOWNLOAD', owned.patient.id, owned.visit.id, req.clientIp || null, null);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="prescription-${owned.visit.id}.pdf"`);
    res.send(pdfBuffer);
  });

  app.get('/api/patient/timeline', requireAuth(['PATIENT']), (req: AuthedRequest, res: Response) => {
    const p = getPatientForUser(req.user!.id);
    if (!p) return sendError(res, 404, 'NOT_FOUND', 'Patient not found.');
    const list = visits
      .filter((v) => v.patientId === p.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((v) => {
        const doc = doctors.find((d) => d.id === v.doctorId)!;
        const hosp = hospitals.find((h) => h.id === v.hospitalId)!;
        const iv = interviews.find((i) => i.visitId === v.id);
        const rx = prescriptions.find((pr) => pr.visitId === v.id);
        return {
          visitId: v.id,
          hospitalName: hosp.name,
          doctorName: doc.name,
          department: doc.department,
          status: v.status,
          tokenNo: v.tokenNo,
          summary: iv?.summaryEdited || iv?.aiSummary || null,
          hasPrescription: Boolean(rx),
          createdAt: v.createdAt,
        };
      });
    res.json(list);
  });

  app.get('/api/patient/reminders', requireAuth(['PATIENT']), (req: AuthedRequest, res: Response) => {
    const p = getPatientForUser(req.user!.id);
    if (!p) return sendError(res, 404, 'NOT_FOUND', 'Patient not found.');
    res.json(reminders.filter((r) => r.patientId === p.id));
  });

  app.post('/api/patient/reminders/:reminderId/feedback', requireAuth(['PATIENT']), (req: AuthedRequest, res: Response) => {
    const p = getPatientForUser(req.user!.id);
    if (!p) return sendError(res, 404, 'NOT_FOUND', 'Patient not found.');
    const rem = reminders.find((r) => r.id === Number(req.params.reminderId) && r.patientId === p.id);
    if (!rem) return sendError(res, 404, 'NOT_FOUND', 'Reminder not found.');
    const feedback = String(req.body?.feedback || '').trim();
    rem.patientFeedback = feedback;
    const alertTriggered = feedback.toLowerCase() === 'worse';
    if (alertTriggered) {
      const visit = visits.find((v) => v.id === rem.visitId);
      if (visit) {
        broadcastStomp(`/topic/doctor/${visit.doctorId}/alerts`, {
          visitId: visit.id,
          tokenNo: visit.tokenNo,
          patientName: p.name,
          reason: 'Patient reported feeling WORSE on follow-up check-in',
          timestamp: new Date().toISOString(),
        });
      }
      logAudit(req.user!.id, 'PATIENT', 'FOLLOW_UP_WORSE_ALERT', p.id, rem.visitId, req.clientIp || null, null);
    }
    res.json({ id: rem.id, patientFeedback: rem.patientFeedback, alertTriggered });
  });

  app.get('/api/patient/export', requireAuth(['PATIENT']), (req: AuthedRequest, res: Response) => {
    const p = getPatientForUser(req.user!.id);
    if (!p) return sendError(res, 404, 'NOT_FOUND', 'Patient not found.');
    const myVisits = visits.filter((v) => v.patientId === p.id);
    const myVisitIds = new Set(myVisits.map((v) => v.id));
    logAudit(req.user!.id, 'PATIENT', 'DPDP_DATA_EXPORT', p.id, null, req.clientIp || null, null);
    res.json({
      exportedAt: new Date().toISOString(),
      patient: p,
      visits: myVisits,
      interviews: interviews.filter((i) => myVisitIds.has(i.visitId)),
      reports: reports.filter((r) => myVisitIds.has(r.visitId)).map(({ buffer: _b, ...rest }) => rest),
      prescriptions: prescriptions.filter((pr) => myVisitIds.has(pr.visitId)),
    });
  });

  app.delete('/api/patient/account', requireAuth(['PATIENT']), (req: AuthedRequest, res: Response) => {
    const p = getPatientForUser(req.user!.id);
    if (!p) return sendError(res, 404, 'NOT_FOUND', 'Patient not found.');
    logAudit(req.user!.id, 'PATIENT', 'DPDP_ACCOUNT_DELETED', p.id, null, req.clientIp || null, 'User erased personal records');
    req.user!.enabled = false;
    p.name = 'Deleted User';
    p.email = '';
    p.allergies = '';
    p.chronicConditions = '';
    refreshTokens.forEach((rt) => {
      if (rt.userId === req.user!.id) rt.revoked = true;
    });
    res.clearCookie(COOKIE_NAME, { path: '/api/auth' });
    res.json({ deleted: true });
  });

  // --- DOCTOR ROUTES ---
  function getDoctorForUser(userId: number): DoctorRec | null {
    return doctors.find((d) => d.userId === userId) || null;
  }

  function getOwnedVisitForDoctor(userId: number, visitId: number): { doctor: DoctorRec; visit: VisitRec } | null {
    const doctor = getDoctorForUser(userId);
    const visit = visits.find((v) => v.id === visitId);
    if (!doctor || !visit || visit.doctorId !== doctor.id) return null;
    return { doctor, visit };
  }

  app.get('/api/doctor/queue', requireAuth(['DOCTOR']), (req: AuthedRequest, res: Response) => {
    const doc = getDoctorForUser(req.user!.id);
    if (!doc) return sendError(res, 404, 'NOT_FOUND', 'Doctor profile not found.');
    const hosp = hospitals.find((h) => h.id === doc.hospitalId)!;
    logAudit(req.user!.id, 'DOCTOR', 'DOCTOR_VIEW_QUEUE', null, null, req.clientIp || null, null);
    res.json({
      doctorId: doc.id,
      doctorName: doc.name,
      department: doc.department,
      hospitalName: hosp.name,
      avgConsultMinutes: doc.avgConsultMinutes,
      queue: buildDoctorQueueEntries(doc.id),
    });
  });

  app.get('/api/doctor/stats', requireAuth(['DOCTOR']), (req: AuthedRequest, res: Response) => {
    const doc = getDoctorForUser(req.user!.id);
    if (!doc) return sendError(res, 404, 'NOT_FOUND', 'Doctor profile not found.');
    const docVisits = visits.filter((v) => v.doctorId === doc.id);
    res.json({
      waitingCount: docVisits.filter((v) => isActiveStatus(v.status)).length,
      completedCount: docVisits.filter((v) => v.status === 'DONE').length,
      emergencyCount: docVisits.filter((v) => v.redFlag || v.priority === 'EMERGENCY').length,
      avgConsultMinutes: doc.avgConsultMinutes,
    });
  });

  app.post('/api/doctor/visits/:visitId/:action', requireAuth(['DOCTOR']), (req: AuthedRequest, res: Response, next: NextFunction) => {
    const action = req.params.action;
    if (!['start', 'done', 'no-show', 'emergency'].includes(action)) {
      return next();
    }
    const owned = getOwnedVisitForDoctor(req.user!.id, Number(req.params.visitId));
    if (!owned) return sendError(res, 404, 'NOT_FOUND', 'Visit not found.');
    if (action === 'start') {
      owned.visit.status = 'IN_CONSULT';
      owned.visit.startedAt = new Date().toISOString();
    } else if (action === 'done') {
      owned.visit.status = 'DONE';
      owned.visit.endedAt = new Date().toISOString();
    } else if (action === 'no-show') {
      owned.visit.status = 'NO_SHOW';
    } else if (action === 'emergency') {
      owned.visit.priority = 'EMERGENCY';
      owned.visit.redFlag = true;
      owned.visit.redFlagReason = String(req.body?.reason || 'Escalated by attending doctor');
      const pt = patients.find((p) => p.id === owned.visit.patientId);
      broadcastStomp(`/topic/hospital/${owned.visit.hospitalId}/alerts`, {
        visitId: owned.visit.id,
        tokenNo: owned.visit.tokenNo,
        patientName: pt?.name || 'Patient',
        doctorName: owned.doctor.name,
        department: owned.doctor.department,
        reason: owned.visit.redFlagReason,
      });
    }
    logAudit(req.user!.id, 'DOCTOR', `VISIT_${action.toUpperCase()}`, owned.visit.patientId, owned.visit.id, req.clientIp || null, null);
    publishQueueUpdates(owned.doctor.id);
    res.json(buildQueuePosition(owned.visit));
  });

  app.put('/api/doctor/visits/:visitId/summary', requireAuth(['DOCTOR']), (req: AuthedRequest, res: Response) => {
    const owned = getOwnedVisitForDoctor(req.user!.id, Number(req.params.visitId));
    if (!owned) return sendError(res, 404, 'NOT_FOUND', 'Visit not found.');
    const iv = interviews.find((i) => i.visitId === owned.visit.id);
    if (iv && req.body?.summaryEdited !== undefined) {
      iv.summaryEdited = String(req.body.summaryEdited);
    }
    if (req.body?.consultationNotes !== undefined) {
      owned.visit.consultationNotes = String(req.body.consultationNotes);
    }
    logAudit(req.user!.id, 'DOCTOR', 'SUMMARY_UPDATED', owned.visit.patientId, owned.visit.id, req.clientIp || null, null);
    res.json({ visitId: owned.visit.id, summaryEdited: iv?.summaryEdited, consultationNotes: owned.visit.consultationNotes });
  });

  app.get('/api/doctor/visits/:visitId/reports', requireAuth(['DOCTOR']), (req: AuthedRequest, res: Response) => {
    const owned = getOwnedVisitForDoctor(req.user!.id, Number(req.params.visitId));
    if (!owned) return sendError(res, 404, 'NOT_FOUND', 'Visit not found.');
    res.json(reports.filter((r) => r.visitId === owned.visit.id).map(({ buffer: _b, ...rest }) => rest));
  });

  app.get('/api/doctor/visits/:visitId/reports/:reportId/file', requireAuth(['DOCTOR']), (req: AuthedRequest, res: Response) => {
    const owned = getOwnedVisitForDoctor(req.user!.id, Number(req.params.visitId));
    if (!owned) return sendError(res, 404, 'NOT_FOUND', 'Visit not found.');
    const rep = reports.find((r) => r.id === Number(req.params.reportId) && r.visitId === owned.visit.id);
    if (!rep) return sendError(res, 404, 'NOT_FOUND', 'Report not found.');
    res.setHeader('Content-Type', rep.mimeType);
    res.send(rep.buffer);
  });

  app.get('/api/doctor/patients/:patientId/history', requireAuth(['DOCTOR']), (req: AuthedRequest, res: Response) => {
    const doc = getDoctorForUser(req.user!.id);
    const patientId = Number(req.params.patientId);
    if (!doc) return sendError(res, 404, 'NOT_FOUND', 'Doctor not found.');
    const hasRelationship = visits.some((v) => v.doctorId === doc.id && v.patientId === patientId);
    if (!hasRelationship) return sendError(res, 404, 'NOT_FOUND', 'Patient history not found.');
    const hist = visits
      .filter((v) => v.patientId === patientId && v.hospitalId === doc.hospitalId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((v) => {
        const d = doctors.find((dr) => dr.id === v.doctorId)!;
        const iv = interviews.find((i) => i.visitId === v.id);
        return {
          visitId: v.id,
          doctorName: d.name,
          department: d.department,
          status: v.status,
          summary: iv?.summaryEdited || iv?.aiSummary || null,
          createdAt: v.createdAt,
        };
      });
    res.json(hist);
  });

  app.post('/api/doctor/visits/:visitId/prescription', requireAuth(['DOCTOR']), (req: AuthedRequest, res: Response) => {
    const owned = getOwnedVisitForDoctor(req.user!.id, Number(req.params.visitId));
    if (!owned) return sendError(res, 404, 'NOT_FOUND', 'Visit not found.');
    const pt = patients.find((p) => p.id === owned.visit.patientId)!;
    const meds: MedicineItem[] = Array.isArray(req.body?.medicines) ? req.body.medicines : [];
    const advice = String(req.body?.advice || '');
    const followUpDate = req.body?.followUpDate ? String(req.body.followUpDate) : null;

    const allergyWarnings: string[] = [];
    const allergyList = (pt.allergies || '')
      .toLowerCase()
      .split(/[,;]/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const m of meds) {
      const mLower = (m.name || '').toLowerCase();
      for (const al of allergyList) {
        if ((al.includes('penicillin') && (mLower.includes('penicillin') || mLower.includes('amoxicillin') || mLower.includes('ampicillin'))) || (al.length > 2 && mLower.includes(al))) {
          allergyWarnings.push(`${m.name} may conflict with patient allergy (${pt.allergies}).`);
        }
      }
    }

    let rx = prescriptions.find((p) => p.visitId === owned.visit.id);
    if (!rx) {
      rx = {
        id: genId(),
        visitId: owned.visit.id,
        medicines: meds,
        advice,
        followUpDate,
        emailedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      };
      prescriptions.push(rx);
    } else {
      rx.medicines = meds;
      rx.advice = advice;
      rx.followUpDate = followUpDate;
      rx.emailedAt = new Date().toISOString();
    }

    reminders.push({
      id: genId(),
      patientId: pt.id,
      visitId: owned.visit.id,
      type: 'FOLLOW_UP_CHECKIN',
      channel: 'EMAIL',
      message: `3-day follow-up check-in after your consultation with ${owned.doctor.name}. How are you feeling?`,
      sendAt: new Date().toISOString(),
      sent: false,
      patientFeedback: '',
    });

    logAudit(req.user!.id, 'DOCTOR', 'PRESCRIPTION_ISSUED', pt.id, owned.visit.id, req.clientIp || null, `${meds.length} medicine(s)`);
    res.json({ ...rx, allergyWarnings });
  });

  app.get('/api/doctor/visits/:visitId/prescription/pdf', requireAuth(['DOCTOR']), async (req: AuthedRequest, res: Response) => {
    const owned = getOwnedVisitForDoctor(req.user!.id, Number(req.params.visitId));
    if (!owned) return sendError(res, 404, 'NOT_FOUND', 'Visit not found.');
    const rx = prescriptions.find((p) => p.visitId === owned.visit.id);
    if (!rx) return sendError(res, 404, 'NOT_FOUND', 'Prescription not found.');
    const pt = patients.find((p) => p.id === owned.visit.patientId)!;
    const hosp = hospitals.find((h) => h.id === owned.visit.hospitalId)!;
    const pdfBuffer = await generatePrescriptionPdf(rx, owned.visit, pt, owned.doctor, hosp);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="prescription-${owned.visit.id}.pdf"`);
    res.send(pdfBuffer);
  });

  // --- ADMIN ROUTES ---
  app.get('/api/admin/doctors', requireAuth(['HOSPITAL_ADMIN', 'SUPER_ADMIN']), (req: AuthedRequest, res: Response) => {
    const u = req.user!;
    const rows = doctors
      .filter((d) => u.role === 'SUPER_ADMIN' || d.hospitalId === u.hospitalId)
      .map((d) => ({
        id: d.id,
        hospitalId: d.hospitalId,
        name: d.name,
        email: users.find((us) => us.id === d.userId)?.email || '',
        department: d.department,
        registrationNumber: d.registrationNumber,
        status: d.status,
        avgConsultMinutes: d.avgConsultMinutes,
        schedule: d.schedule,
      }));
    res.json(rows);
  });

  app.post('/api/admin/doctors/:doctorId/:action', requireAuth(['HOSPITAL_ADMIN', 'SUPER_ADMIN']), (req: AuthedRequest, res: Response, next: NextFunction) => {
    const action = req.params.action;
    if (!['approve', 'reject', 'suspend'].includes(action)) {
      return next();
    }
    const u = req.user!;
    const doc = doctors.find((d) => d.id === Number(req.params.doctorId));
    if (!doc) return sendError(res, 404, 'NOT_FOUND', 'Doctor not found.');
    if (u.role === 'HOSPITAL_ADMIN' && doc.hospitalId !== u.hospitalId) {
      return sendError(res, 404, 'NOT_FOUND', 'Doctor not found at your hospital.');
    }
    const docUser = users.find((us) => us.id === doc.userId)!;
    if (action === 'approve') {
      doc.status = 'ACTIVE';
      docUser.enabled = true;
    } else if (action === 'reject') {
      doc.status = 'REJECTED';
      docUser.enabled = false;
    } else if (action === 'suspend') {
      doc.status = 'SUSPENDED';
      docUser.enabled = false;
      refreshTokens.forEach((rt) => {
        if (rt.userId === docUser.id) rt.revoked = true;
      });
    }
    logAudit(u.id, u.role, `DOCTOR_STATUS_${doc.status}`, null, null, req.clientIp || null, `Doctor ${doc.id}`);
    res.json({ id: doc.id, status: doc.status });
  });

  app.put('/api/admin/doctors/:doctorId/schedule', requireAuth(['HOSPITAL_ADMIN', 'SUPER_ADMIN']), (req: AuthedRequest, res: Response) => {
    const u = req.user!;
    const doc = doctors.find((d) => d.id === Number(req.params.doctorId));
    if (!doc || (u.role === 'HOSPITAL_ADMIN' && doc.hospitalId !== u.hospitalId)) {
      return sendError(res, 404, 'NOT_FOUND', 'Doctor not found.');
    }
    if (req.body?.schedule) doc.schedule = req.body.schedule;
    if (req.body?.avgConsultMinutes) doc.avgConsultMinutes = Number(req.body.avgConsultMinutes);
    res.json({ id: doc.id, schedule: doc.schedule, avgConsultMinutes: doc.avgConsultMinutes });
  });

  app.post('/api/admin/visits/:visitId/check-in', requireAuth(['HOSPITAL_ADMIN', 'SUPER_ADMIN']), (req: AuthedRequest, res: Response) => {
    const u = req.user!;
    const visit = visits.find((v) => v.id === Number(req.params.visitId));
    if (!visit || (u.role === 'HOSPITAL_ADMIN' && visit.hospitalId !== u.hospitalId)) {
      return sendError(res, 404, 'NOT_FOUND', 'Visit not found.');
    }
    visit.status = 'CHECKED_IN';
    logAudit(u.id, u.role, 'RECEPTION_QR_CHECK_IN', visit.patientId, visit.id, req.clientIp || null, null);
    publishQueueUpdates(visit.doctorId);
    res.json(buildQueuePosition(visit));
  });

  app.get('/api/admin/analytics', requireAuth(['HOSPITAL_ADMIN', 'SUPER_ADMIN']), (req: AuthedRequest, res: Response) => {
    const u = req.user!;
    const scopedVisits = visits.filter((v) => u.role === 'SUPER_ADMIN' || v.hospitalId === u.hospitalId);
    const scopedDoctors = doctors.filter((d) => u.role === 'SUPER_ADMIN' || d.hospitalId === u.hospitalId);
    const noShows = scopedVisits.filter((v) => v.status === 'NO_SHOW').length;
    const noShowRate = scopedVisits.length > 0 ? Math.round((noShows * 1000) / scopedVisits.length) / 10 : 0;

    const avgWaitPerDoctor = scopedDoctors.map((d) => ({
      doctorName: d.name,
      department: d.department,
      avgMinutes: d.avgConsultMinutes,
    }));

    const peakHours = [
      { hour: '09:00', visits: 14 },
      { hour: '10:00', visits: 26 },
      { hour: '11:00', visits: 31 },
      { hour: '12:00', visits: 22 },
      { hour: '16:00', visits: 18 },
      { hour: '17:00', visits: 21 },
    ];

    const emergencyAlerts = scopedVisits
      .filter((v) => v.redFlag || v.priority === 'EMERGENCY')
      .map((v) => {
        const pt = patients.find((p) => p.id === v.patientId);
        const dr = doctors.find((d) => d.id === v.doctorId);
        return {
          visitId: v.id,
          tokenNo: v.tokenNo,
          patientName: pt?.name || 'Patient',
          doctorName: dr?.name || 'Doctor',
          department: dr?.department || '',
          reason: v.redFlagReason || 'Emergency priority',
          createdAt: v.createdAt,
        };
      });

    res.json({
      totalVisits: scopedVisits.length,
      noShowRate,
      avgWaitPerDoctor,
      peakHours,
      emergencyAlerts,
    });
  });

  app.get('/api/admin/audit-logs', requireAuth(['HOSPITAL_ADMIN', 'SUPER_ADMIN']), (req: AuthedRequest, res: Response) => {
    const actionFilter = String(req.query.action || '').trim();
    const filtered = actionFilter ? auditLogs.filter((l) => l.action === actionFilter) : auditLogs;
    res.json({ content: filtered.slice(0, 100), totalElements: filtered.length });
  });

  app.post('/api/admin/hospitals', requireAuth(['SUPER_ADMIN']), (req: AuthedRequest, res: Response) => {
    const { name, address, city, emergencyContact } = req.body || {};
    if (!name || !address || !city || !emergencyContact) {
      return sendError(res, 400, 'BAD_REQUEST', 'All hospital fields are required.');
    }
    const h: HospitalRec = { id: genId(), name, address, city, emergencyContact };
    hospitals.push(h);
    logAudit(req.user!.id, 'SUPER_ADMIN', 'HOSPITAL_CREATED', null, null, req.clientIp || null, h.name);
    res.status(201).json(h);
  });

  app.post('/api/admin/hospital-admins', requireAuth(['SUPER_ADMIN']), (req: AuthedRequest, res: Response) => {
    const { hospitalId, email, password } = req.body || {};
    if (!hospitalId || !email || !validateStrongPassword(String(password || ''))) {
      return sendError(res, 400, 'BAD_REQUEST', 'Valid hospitalId, email, and strong 10+ char password required.');
    }
    if (users.some((u) => u.email?.toLowerCase() === String(email).toLowerCase())) {
      return sendError(res, 400, 'BAD_REQUEST', 'Email already registered.');
    }
    const uid = genId();
    users.push({
      id: uid,
      email: String(email).toLowerCase(),
      phone: null,
      passwordHash: bcrypt.hashSync(String(password), 12),
      role: 'HOSPITAL_ADMIN',
      hospitalId: Number(hospitalId),
      enabled: true,
    });
    logAudit(req.user!.id, 'SUPER_ADMIN', 'HOSPITAL_ADMIN_CREATED', null, null, req.clientIp || null, `Hospital ${hospitalId}`);
    res.status(201).json({ id: uid, email, hospitalId });
  });

  // --- WebSocket STOMP Server (/ws) ---
  const wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (ws) => {
    const state: StompClientState = { ws, user: null, doctorId: null, patientId: null, subs: new Map() };
    stompClients.add(state);

    ws.on('message', (rawBuf) => {
      const raw = rawBuf.toString('utf8');
      const frames = raw.split('\0').filter((f) => f.trim().length > 0);
      for (const frame of frames) {
        const parts = frame.split(/\r?\n\r?\n/);
        const headLines = (parts[0] || '').split(/\r?\n/);
        const command = (headLines[0] || '').trim();
        const headers: Record<string, string> = {};
        for (let i = 1; i < headLines.length; i++) {
          const idx = headLines[i].indexOf(':');
          if (idx > 0) {
            headers[headLines[i].slice(0, idx).trim()] = headLines[i].slice(idx + 1).trim();
          }
        }

        if (command === 'CONNECT' || command === 'STOMP') {
          const auth = headers['Authorization'] || headers['authorization'] || '';
          const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
          try {
            const claims = jwt.verify(token, JWT_SECRET) as { sub?: string; typ?: string };
            const user = claims.typ === 'access' && claims.sub ? users.find((u) => u.id === Number(claims.sub)) : null;
            if (!user || !user.enabled) {
              ws.send(buildStompFrame('ERROR', { message: 'Unauthorized STOMP connection' }));
              ws.close();
              return;
            }
            state.user = user;
            if (user.role === 'DOCTOR') state.doctorId = doctors.find((d) => d.userId === user.id)?.id || null;
            if (user.role === 'PATIENT') state.patientId = patients.find((p) => p.userId === user.id)?.id || null;
            ws.send(buildStompFrame('CONNECTED', { version: '1.2', 'heart-beat': '10000,10000' }));
          } catch {
            ws.send(buildStompFrame('ERROR', { message: 'Invalid JWT on STOMP CONNECT' }));
            ws.close();
          }
        } else if (command === 'SUBSCRIBE') {
          const id = headers['id'] || 'sub-0';
          const dest = headers['destination'] || '';
          if (!state.user || !isTopicAllowed(state.user, state.doctorId, state.patientId, dest)) {
            ws.send(buildStompFrame('ERROR', { message: 'Forbidden STOMP topic subscription' }));
            ws.close();
            return;
          }
          state.subs.set(id, dest);
        } else if (command === 'UNSUBSCRIBE') {
          if (headers['id']) state.subs.delete(headers['id']);
        } else if (command === 'DISCONNECT') {
          ws.close();
        }
      }
    });

    ws.on('close', () => {
      stompClients.delete(state);
    });
  });

  // --- Vite Dev Middleware / Production Static Serve ---
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd || !fs.existsSync(distDir)) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`QueueLess preview server running on http://0.0.0.0:${PORT}`);
  });
}

bootstrap();
