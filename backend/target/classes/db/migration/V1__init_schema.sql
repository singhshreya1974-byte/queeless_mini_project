CREATE TABLE users (
    id BIGSERIAL PRIMARY KEY,
    email VARCHAR(255) UNIQUE,
    phone VARCHAR(20) UNIQUE,
    password_hash VARCHAR(255),
    role VARCHAR(32) NOT NULL,
    hospital_id BIGINT,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE hospitals (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    address VARCHAR(500) NOT NULL,
    city VARCHAR(120) NOT NULL,
    emergency_contact VARCHAR(40) NOT NULL
);

ALTER TABLE users ADD CONSTRAINT fk_users_hospital FOREIGN KEY (hospital_id) REFERENCES hospitals(id) ON DELETE SET NULL;

CREATE TABLE doctors (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    hospital_id BIGINT NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
    name VARCHAR(200) NOT NULL,
    department VARCHAR(120) NOT NULL,
    registration_number VARCHAR(100) NOT NULL UNIQUE,
    certificate_url VARCHAR(500),
    status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    avg_consult_minutes INTEGER NOT NULL DEFAULT 8,
    schedule JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE patients (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(200),
    gender VARCHAR(32),
    dob DATE,
    email VARCHAR(255),
    phone VARCHAR(20) NOT NULL UNIQUE,
    allergies TEXT,
    chronic_conditions TEXT,
    consent_given_at TIMESTAMPTZ
);

CREATE TABLE visits (
    id BIGSERIAL PRIMARY KEY,
    patient_id BIGINT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    doctor_id BIGINT NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
    hospital_id BIGINT NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
    status VARCHAR(32) NOT NULL DEFAULT 'BOOKED',
    token_no INTEGER NOT NULL,
    priority VARCHAR(32) NOT NULL DEFAULT 'NORMAL',
    red_flag BOOLEAN NOT NULL DEFAULT FALSE,
    red_flag_reason TEXT,
    consultation_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    started_at TIMESTAMPTZ,
    ended_at TIMESTAMPTZ
);

CREATE TABLE interviews (
    id BIGSERIAL PRIMARY KEY,
    visit_id BIGINT NOT NULL UNIQUE REFERENCES visits(id) ON DELETE CASCADE,
    language VARCHAR(32) NOT NULL DEFAULT 'English',
    transcript JSONB NOT NULL DEFAULT '[]'::jsonb,
    structured_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    ai_summary TEXT,
    summary_edited TEXT,
    suggested_tests JSONB NOT NULL DEFAULT '[]'::jsonb,
    turns_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE reports (
    id BIGSERIAL PRIMARY KEY,
    visit_id BIGINT NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
    patient_id BIGINT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    file_path VARCHAR(500) NOT NULL,
    mime_type VARCHAR(120) NOT NULL,
    ocr_text TEXT,
    extracted_values JSONB NOT NULL DEFAULT '[]'::jsonb,
    flagged_values JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE prescriptions (
    id BIGSERIAL PRIMARY KEY,
    visit_id BIGINT NOT NULL UNIQUE REFERENCES visits(id) ON DELETE CASCADE,
    medicines JSONB NOT NULL DEFAULT '[]'::jsonb,
    advice TEXT,
    follow_up_date DATE,
    pdf_path VARCHAR(500),
    emailed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE reminders (
    id BIGSERIAL PRIMARY KEY,
    patient_id BIGINT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    visit_id BIGINT NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
    type VARCHAR(64) NOT NULL,
    channel VARCHAR(32) NOT NULL DEFAULT 'EMAIL',
    message TEXT,
    send_at TIMESTAMPTZ NOT NULL,
    sent BOOLEAN NOT NULL DEFAULT FALSE,
    patient_feedback VARCHAR(64),
    alert_triggered BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE refresh_tokens (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash VARCHAR(128) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_logs (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
    role VARCHAR(32),
    action VARCHAR(120) NOT NULL,
    patient_id BIGINT REFERENCES patients(id) ON DELETE SET NULL,
    visit_id BIGINT REFERENCES visits(id) ON DELETE SET NULL,
    ip VARCHAR(64),
    details VARCHAR(500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_phone ON users(phone);
CREATE INDEX idx_doctors_hospital_dept ON doctors(hospital_id, department, status);
CREATE INDEX idx_visits_doctor_status_created ON visits(doctor_id, status, created_at);
CREATE INDEX idx_visits_patient ON visits(patient_id, created_at DESC);
CREATE INDEX idx_visits_hospital_red_flag ON visits(hospital_id, red_flag, created_at DESC);
CREATE INDEX idx_reports_visit ON reports(visit_id);
CREATE INDEX idx_reminders_due ON reminders(sent, send_at);
CREATE INDEX idx_refresh_tokens_user ON refresh_tokens(user_id, revoked);
CREATE INDEX idx_audit_logs_created ON audit_logs(created_at DESC);
CREATE INDEX idx_audit_logs_patient ON audit_logs(patient_id);
