-- Seed Hospitals
INSERT INTO hospitals (id, name, address, city, emergency_contact) VALUES
(1, 'Apex Care Multispeciality Hospital', '14 MG Road, Indiranagar', 'Bengaluru', '+91-80-4100-1080'),
(2, 'Sahyadri Metro Health Center', '28 FC Road, Shivajinagar', 'Pune', '+91-20-6720-1080');

-- Password for all seeded staff accounts: QueueLess@2026 (BCrypt strength 12)
-- Users: 1=SuperAdmin, 2=Admin BLR, 3=Admin Pune, 4..9=BLR Doctors, 10..15=Pune Doctors, 16=Pending Doctor, 17=Demo Patient
INSERT INTO users (id, email, phone, password_hash, role, hospital_id, enabled) VALUES
(1, 'superadmin@queueless.in', NULL, '$2b$12$UFuZ7nIpUYc5knJSwUT.meHjcPHZuv34i92OH9Dco.vwuzFPkB8..', 'SUPER_ADMIN', NULL, TRUE),
(2, 'admin.blr@queueless.in', NULL, '$2b$12$UFuZ7nIpUYc5knJSwUT.meHjcPHZuv34i92OH9Dco.vwuzFPkB8..', 'HOSPITAL_ADMIN', 1, TRUE),
(3, 'admin.pune@queueless.in', NULL, '$2b$12$UFuZ7nIpUYc5knJSwUT.meHjcPHZuv34i92OH9Dco.vwuzFPkB8..', 'HOSPITAL_ADMIN', 2, TRUE),

(4, 'dr.sharma@queueless.in', NULL, '$2b$12$UFuZ7nIpUYc5knJSwUT.meHjcPHZuv34i92OH9Dco.vwuzFPkB8..', 'DOCTOR', 1, TRUE),
(5, 'dr.patel@queueless.in', NULL, '$2b$12$UFuZ7nIpUYc5knJSwUT.meHjcPHZuv34i92OH9Dco.vwuzFPkB8..', 'DOCTOR', 1, TRUE),
(6, 'dr.nair@queueless.in', NULL, '$2b$12$UFuZ7nIpUYc5knJSwUT.meHjcPHZuv34i92OH9Dco.vwuzFPkB8..', 'DOCTOR', 1, TRUE),
(7, 'dr.verma@queueless.in', NULL, '$2b$12$UFuZ7nIpUYc5knJSwUT.meHjcPHZuv34i92OH9Dco.vwuzFPkB8..', 'DOCTOR', 1, TRUE),
(8, 'dr.iyer@queueless.in', NULL, '$2b$12$UFuZ7nIpUYc5knJSwUT.meHjcPHZuv34i92OH9Dco.vwuzFPkB8..', 'DOCTOR', 1, TRUE),
(9, 'dr.kulkarni@queueless.in', NULL, '$2b$12$UFuZ7nIpUYc5knJSwUT.meHjcPHZuv34i92OH9Dco.vwuzFPkB8..', 'DOCTOR', 1, TRUE),

(10, 'dr.deshmukh@queueless.in', NULL, '$2b$12$UFuZ7nIpUYc5knJSwUT.meHjcPHZuv34i92OH9Dco.vwuzFPkB8..', 'DOCTOR', 2, TRUE),
(11, 'dr.joshi@queueless.in', NULL, '$2b$12$UFuZ7nIpUYc5knJSwUT.meHjcPHZuv34i92OH9Dco.vwuzFPkB8..', 'DOCTOR', 2, TRUE),
(12, 'dr.bose@queueless.in', NULL, '$2b$12$UFuZ7nIpUYc5knJSwUT.meHjcPHZuv34i92OH9Dco.vwuzFPkB8..', 'DOCTOR', 2, TRUE),
(13, 'dr.mehta@queueless.in', NULL, '$2b$12$UFuZ7nIpUYc5knJSwUT.meHjcPHZuv34i92OH9Dco.vwuzFPkB8..', 'DOCTOR', 2, TRUE),
(14, 'dr.rao@queueless.in', NULL, '$2b$12$UFuZ7nIpUYc5knJSwUT.meHjcPHZuv34i92OH9Dco.vwuzFPkB8..', 'DOCTOR', 2, TRUE),
(15, 'dr.singh@queueless.in', NULL, '$2b$12$UFuZ7nIpUYc5knJSwUT.meHjcPHZuv34i92OH9Dco.vwuzFPkB8..', 'DOCTOR', 2, TRUE),

(16, 'dr.pending@queueless.in', NULL, '$2b$12$UFuZ7nIpUYc5knJSwUT.meHjcPHZuv34i92OH9Dco.vwuzFPkB8..', 'DOCTOR', 1, FALSE),
(17, 'rahul.sharma@example.in', '+919876543210', NULL, 'PATIENT', NULL, TRUE),
(18, 'ananya.gupta@example.in', '+919811223344', NULL, 'PATIENT', NULL, TRUE);

-- Seed Doctors (6 ACTIVE per hospital + 1 PENDING in Hospital 1)
INSERT INTO doctors (id, user_id, hospital_id, name, department, registration_number, certificate_url, status, avg_consult_minutes, schedule) VALUES
(1, 4, 1, 'Dr. Arvind Sharma', 'General Medicine', 'KMC-2016-44102', 'verified/kmc-44102.pdf', 'ACTIVE', 8, '{"days":["Mon","Tue","Wed","Thu","Fri","Sat"],"slots":"09:00-14:00, 16:00-19:00"}'::jsonb),
(2, 5, 1, 'Dr. Kavita Patel', 'Cardiology', 'KMC-2014-31984', 'verified/kmc-31984.pdf', 'ACTIVE', 12, '{"days":["Mon","Tue","Thu","Fri"],"slots":"10:00-16:00"}'::jsonb),
(3, 6, 1, 'Dr. Meera Nair', 'Pediatrics', 'KMC-2018-55210', 'verified/kmc-55210.pdf', 'ACTIVE', 9, '{"days":["Mon","Tue","Wed","Thu","Fri","Sat"],"slots":"09:30-13:30"}'::jsonb),
(4, 7, 1, 'Dr. Rajesh Verma', 'Orthopedics', 'KMC-2015-28741', 'verified/kmc-28741.pdf', 'ACTIVE', 10, '{"days":["Mon","Wed","Fri","Sat"],"slots":"11:00-17:00"}'::jsonb),
(5, 8, 1, 'Dr. Sunita Iyer', 'Gynecology', 'KMC-2017-49012', 'verified/kmc-49012.pdf', 'ACTIVE', 11, '{"days":["Tue","Thu","Fri","Sat"],"slots":"10:00-15:00"}'::jsonb),
(6, 9, 1, 'Dr. Vikram Kulkarni', 'ENT', 'KMC-2019-61204', 'verified/kmc-61204.pdf', 'ACTIVE', 7, '{"days":["Mon","Tue","Wed","Thu","Fri"],"slots":"09:00-13:00"}'::jsonb),

(7, 10, 2, 'Dr. Sneha Deshmukh', 'General Medicine', 'MMC-2015-77120', 'verified/mmc-77120.pdf', 'ACTIVE', 8, '{"days":["Mon","Tue","Wed","Thu","Fri","Sat"],"slots":"09:00-14:00"}'::jsonb),
(8, 11, 2, 'Dr. Sameer Joshi', 'Cardiology', 'MMC-2013-66401', 'verified/mmc-66401.pdf', 'ACTIVE', 12, '{"days":["Mon","Wed","Fri"],"slots":"10:00-16:00"}'::jsonb),
(9, 12, 2, 'Dr. Ritu Bose', 'Pediatrics', 'MMC-2019-82311', 'verified/mmc-82311.pdf', 'ACTIVE', 9, '{"days":["Mon","Tue","Thu","Fri","Sat"],"slots":"09:30-14:30"}'::jsonb),
(10, 13, 2, 'Dr. Kunal Mehta', 'Orthopedics', 'MMC-2016-71904', 'verified/mmc-71904.pdf', 'ACTIVE', 10, '{"days":["Tue","Wed","Thu","Sat"],"slots":"11:00-17:00"}'::jsonb),
(11, 14, 2, 'Dr. Priya Rao', 'Gynecology', 'MMC-2017-75890', 'verified/mmc-75890.pdf', 'ACTIVE', 11, '{"days":["Mon","Tue","Thu","Fri"],"slots":"10:00-15:00"}'::jsonb),
(12, 15, 2, 'Dr. Harpreet Singh', 'ENT', 'MMC-2020-90122', 'verified/mmc-90122.pdf', 'ACTIVE', 7, '{"days":["Mon","Wed","Fri","Sat"],"slots":"09:00-13:00"}'::jsonb),

(13, 16, 1, 'Dr. Rohan Kapoor', 'General Medicine', 'KMC-2022-99401', 'pending/kmc-99401.pdf', 'PENDING', 8, '{"days":["Mon","Tue","Wed","Thu","Fri"],"slots":"09:00-14:00"}'::jsonb);

-- Seed Patients
INSERT INTO patients (id, user_id, name, gender, dob, email, phone, allergies, chronic_conditions, consent_given_at) VALUES
(1, 17, 'Rahul Sharma', 'Male', '1988-05-14', 'rahul.sharma@example.in', '+919876543210', 'Penicillin', 'Type 2 Diabetes, Mild Hypertension', NOW() - INTERVAL '14 days'),
(2, 18, 'Ananya Gupta', 'Female', '1994-11-02', 'ananya.gupta@example.in', '+919811223344', 'None known', 'Seasonal Allergic Rhinitis', NOW() - INTERVAL '3 days');

-- Seed Historical + Current Queue Visits
INSERT INTO visits (id, patient_id, doctor_id, hospital_id, status, token_no, priority, red_flag, red_flag_reason, consultation_notes, created_at, started_at, ended_at) VALUES
(1, 1, 1, 1, 'DONE', 1, 'NORMAL', FALSE, NULL, 'Viral URI resolving. Advised hydration and paracetamol SOS.', NOW() - INTERVAL '14 days', NOW() - INTERVAL '14 days' + INTERVAL '10 minutes', NOW() - INTERVAL '14 days' + INTERVAL '18 minutes'),
(2, 2, 2, 1, 'CHECKED_IN', 1, 'NORMAL', FALSE, NULL, NULL, NOW() - INTERVAL '25 minutes', NULL, NULL),
(3, 1, 2, 1, 'DONE', 2, 'NORMAL', FALSE, NULL, 'Routine diabetic cardiac checkup. Continue Metformin and Telmisartan.', NOW() - INTERVAL '3 days', NOW() - INTERVAL '3 days' + INTERVAL '12 minutes', NOW() - INTERVAL '3 days' + INTERVAL '24 minutes');

-- Seed Interviews
INSERT INTO interviews (id, visit_id, language, transcript, structured_json, ai_summary, summary_edited, suggested_tests, turns_count) VALUES
(1, 1, 'Hinglish',
 '[{"role":"assistant","content":"Namaste Rahul ji! Aaj aapko kya takleef ho rahi hai?"},{"role":"user","content":"3 din se halka bukhar aur gala kharab hai."},{"role":"assistant","content":"Bukhar kitne degree tak gaya aur kya khansi ya saans lene mein dikkat hai?"},{"role":"user","content":"100.4 F tak tha, sookhi khansi hai par saans normal hai."}]'::jsonb,
 '{"chief_complaint":"Low-grade fever and sore throat","onset":"3 days ago","severity":"4/10","associated":["Dry cough"],"red_flag":false}'::jsonb,
 'Chief Complaint: 3-day history of low-grade fever (100.4 F), sore throat, and dry cough.\nHPI: Gradual onset over 3 days without dyspnea or chest pain. Known Type 2 Diabetes and Penicillin allergy.\nFlagged Values: HbA1c 7.4% (Elevated).\nSuggested Pre-Visit Tests: CBC, Throat swab if exudative.',
 NULL,
 '[{"test":"Complete Blood Count (CBC)","reason":"Your doctor may ask for this to evaluate infection markers."},{"test":"Fasting Blood Glucose / HbA1c","reason":"Your doctor may ask for this given known Type 2 Diabetes during acute illness."}]'::jsonb,
 4),
(2, 2, 'English',
 '[{"role":"assistant","content":"Hello Ananya! What brings you to Cardiology today?"},{"role":"user","content":"Occasional palpitations after climbing stairs for 1 week."}]'::jsonb,
 '{"chief_complaint":"Occasional exertional palpitations","onset":"1 week","severity":"3/10","red_flag":false}'::jsonb,
 'Chief Complaint: 1-week history of occasional palpitations on exertion.\nHPI: No syncope, no chest pain, no radiating discomfort.\nSuggested Pre-Visit Tests: 12-lead ECG, Thyroid panel (TSH).',
 NULL,
 '[{"test":"12-Lead ECG","reason":"Your doctor may ask for this to check baseline cardiac rhythm."}]'::jsonb,
 2);

-- Seed Sample Lab Report
INSERT INTO reports (id, visit_id, patient_id, file_path, mime_type, ocr_text, extracted_values, flagged_values, created_at) VALUES
(1, 1, 1, 'sample-lab-report.txt', 'text/plain',
 'APEX DIAGNOSTICS LAB REPORT\nPatient: Rahul Sharma\nHemoglobin: 13.8 g/dL (Ref: 13.0-17.0)\nFasting Glucose: 148 mg/dL (Ref: 70-100) [HIGH]\nHbA1c: 7.4 % (Ref: 4.0-5.6) [HIGH]\nTotal Cholesterol: 215 mg/dL (Ref: <200) [HIGH]\nCreatinine: 0.9 mg/dL (Ref: 0.7-1.3)',
 '[{"name":"Hemoglobin","value":13.8,"unit":"g/dL","range":"13.0-17.0","status":"NORMAL"},{"name":"Fasting Glucose","value":148,"unit":"mg/dL","range":"70-100","status":"HIGH"},{"name":"HbA1c","value":7.4,"unit":"%","range":"4.0-5.6","status":"HIGH"},{"name":"Total Cholesterol","value":215,"unit":"mg/dL","range":"<200","status":"HIGH"},{"name":"Creatinine","value":0.9,"unit":"mg/dL","range":"0.7-1.3","status":"NORMAL"}]'::jsonb,
 '[{"name":"Fasting Glucose","value":148,"unit":"mg/dL","range":"70-100","status":"HIGH"},{"name":"HbA1c","value":7.4,"unit":"%","range":"4.0-5.6","status":"HIGH"},{"name":"Total Cholesterol","value":215,"unit":"mg/dL","range":"<200","status":"HIGH"}]'::jsonb,
 NOW() - INTERVAL '14 days');

-- Seed Sample Prescription & Reminders
INSERT INTO prescriptions (id, visit_id, medicines, advice, follow_up_date, pdf_path, emailed_at, created_at) VALUES
(1, 1,
 '[{"name":"Paracetamol 500mg","dose":"500 mg","frequency":"SOS (max 3/day)","duration":"3 days","instructions":"Take after food if fever > 100 F"},{"name":"Warm Saline Gargles","dose":"1 glass","frequency":"Twice daily","duration":"5 days","instructions":"Soothes throat irritation"}]'::jsonb,
 'Stay hydrated, monitor blood glucose twice daily during fever, avoid Penicillin-class antibiotics.',
 CURRENT_DATE + INTERVAL '7 days',
 'prescription-visit-1.pdf',
 NOW() - INTERVAL '14 days',
 NOW() - INTERVAL '14 days');

INSERT INTO reminders (id, patient_id, visit_id, type, channel, message, send_at, sent) VALUES
(1, 1, 1, 'FOLLOW_UP_CHECKIN', 'EMAIL', 'How are you feeling 3 days after your visit with Dr. Arvind Sharma?', NOW() - INTERVAL '11 days', TRUE),
(2, 1, 3, 'FOLLOW_UP_CHECKIN', 'EMAIL', 'How are you feeling after your Cardiology review with Dr. Kavita Patel?', NOW(), FALSE);

-- Sync PostgreSQL sequences
SELECT setval('hospitals_id_seq', (SELECT COALESCE(MAX(id), 1) FROM hospitals));
SELECT setval('users_id_seq', (SELECT COALESCE(MAX(id), 1) FROM users));
SELECT setval('doctors_id_seq', (SELECT COALESCE(MAX(id), 1) FROM doctors));
SELECT setval('patients_id_seq', (SELECT COALESCE(MAX(id), 1) FROM patients));
SELECT setval('visits_id_seq', (SELECT COALESCE(MAX(id), 1) FROM visits));
SELECT setval('interviews_id_seq', (SELECT COALESCE(MAX(id), 1) FROM interviews));
SELECT setval('reports_id_seq', (SELECT COALESCE(MAX(id), 1) FROM reports));
SELECT setval('prescriptions_id_seq', (SELECT COALESCE(MAX(id), 1) FROM prescriptions));
SELECT setval('reminders_id_seq', (SELECT COALESCE(MAX(id), 1) FROM reminders));
