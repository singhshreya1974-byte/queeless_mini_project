export type UserRole = 'PATIENT' | 'DOCTOR' | 'HOSPITAL_ADMIN' | 'SUPER_ADMIN';

export interface AuthSession {
  accessToken: string;
  expiresInSeconds: number;
  userId: number;
  role: UserRole;
  hospitalId: number | null;
  displayName: string;
  consentGiven: boolean;
}

export interface Hospital {
  id: number;
  name: string;
  address: string;
  city: string;
  emergencyContact: string;
}

export interface DoctorSummary {
  id: number;
  hospitalId: number;
  name: string;
  department: string;
  avgConsultMinutes: number;
  queueLength: number;
  estimatedWaitMinutes: number;
  schedule: { days?: string[]; slots?: string };
  available: boolean;
}

export interface PatientProfile {
  id: number;
  name: string;
  gender: string;
  dob: string;
  email: string;
  phone: string;
  allergies: string;
  chronicConditions: string;
  consentGiven: boolean;
  consentGivenAt?: string;
}

export interface QueuePosition {
  visitId: number;
  tokenNo: number;
  status: string;
  priority: 'NORMAL' | 'EMERGENCY';
  redFlag: boolean;
  redFlagReason: string | null;
  positionInQueue: number;
  estimatedWaitMinutes: number;
  leaveNow: boolean;
  doctorName: string;
  department: string;
  hospitalName: string;
  hospitalEmergencyContact: string;
  createdAt: string;
}

export interface LabMetric {
  name: string;
  value: number;
  unit: string;
  range: string;
  status: 'NORMAL' | 'HIGH' | 'LOW';
}

export interface UploadedReport {
  id: number;
  visitId: number;
  mimeType: string;
  ocrText: string;
  extractedValues: LabMetric[];
  flaggedValues: LabMetric[];
  createdAt: string;
}

export interface ChatMessage {
  role: 'assistant' | 'user';
  content: string;
  timestamp?: string;
}

export interface SuggestedTest {
  test: string;
  reason: string;
}

export interface MedicineItem {
  name: string;
  dose: string;
  frequency: string;
  duration: string;
  instructions: string;
}

export interface QueueEntry {
  visitId: number;
  patientId: number;
  patientName: string;
  patientPhone: string;
  patientGender: string | null;
  patientAge: number | null;
  allergies: string | null;
  chronicConditions: string | null;
  tokenNo: number;
  status: string;
  priority: 'NORMAL' | 'EMERGENCY';
  redFlag: boolean;
  redFlagReason: string | null;
  estimatedWaitMinutes: number;
  aiSummary: string | null;
  summaryEdited: string | null;
  suggestedTests: SuggestedTest[];
  structuredJson: Record<string, unknown>;
  transcript: ChatMessage[];
  consultationNotes: string | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
}

export interface ReminderItem {
  id: number;
  visitId: number;
  type: string;
  message: string;
  sendAt: string;
  sent: boolean;
  patientFeedback: string;
}

export interface AdminDoctorRow {
  id: number;
  hospitalId: number;
  name: string;
  email: string;
  department: string;
  registrationNumber: string;
  status: 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'REJECTED';
  avgConsultMinutes: number;
  schedule: { days?: string[]; slots?: string };
}

export interface AuditLogRow {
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
