package in.queueless.service;

import in.queueless.dto.ClinicalDtos.*;
import in.queueless.entity.*;
import in.queueless.exception.BadRequestException;
import in.queueless.exception.ResourceNotFoundException;
import in.queueless.repository.*;
import in.queueless.security.UserPrincipal;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.*;

@Service
public class VisitService {

    private final PatientRepository patientRepository;
    private final HospitalRepository hospitalRepository;
    private final DoctorRepository doctorRepository;
    private final VisitRepository visitRepository;
    private final InterviewRepository interviewRepository;
    private final ReportRepository reportRepository;
    private final PrescriptionRepository prescriptionRepository;
    private final ReminderRepository reminderRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final UserRepository userRepository;
    private final QueueService queueService;
    private final AuditService auditService;

    public VisitService(
            PatientRepository patientRepository,
            HospitalRepository hospitalRepository,
            DoctorRepository doctorRepository,
            VisitRepository visitRepository,
            InterviewRepository interviewRepository,
            ReportRepository reportRepository,
            PrescriptionRepository prescriptionRepository,
            ReminderRepository reminderRepository,
            RefreshTokenRepository refreshTokenRepository,
            UserRepository userRepository,
            QueueService queueService,
            AuditService auditService) {
        this.patientRepository = patientRepository;
        this.hospitalRepository = hospitalRepository;
        this.doctorRepository = doctorRepository;
        this.visitRepository = visitRepository;
        this.interviewRepository = interviewRepository;
        this.reportRepository = reportRepository;
        this.prescriptionRepository = prescriptionRepository;
        this.reminderRepository = reminderRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.userRepository = userRepository;
        this.queueService = queueService;
        this.auditService = auditService;
    }

    public Patient getPatientProfile(UserPrincipal principal) {
        return patientRepository.findByUserId(principal.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Patient profile not found"));
    }

    @Transactional
    public Patient recordConsent(UserPrincipal principal, boolean accepted, String ip) {
        if (!accepted) {
            throw new BadRequestException("DPDP consent must be accepted to continue");
        }
        Patient patient = getPatientProfile(principal);
        patient.setConsentGivenAt(Instant.now());
        patient = patientRepository.save(patient);
        auditService.log(principal.getId(), principal.getRole().name(), "DPDP_CONSENT_ACCEPTED",
                patient.getId(), null, ip, "Patient accepted DPDP Act consent");
        return patient;
    }

    @Transactional
    public Patient updateProfile(UserPrincipal principal, PatientProfileRequest req, String ip) {
        Patient patient = getPatientProfile(principal);
        if (patient.getConsentGivenAt() == null) {
            throw new BadRequestException("Please accept DPDP consent before updating profile");
        }
        patient.setName(req.name().trim());
        patient.setGender(req.gender().trim());
        patient.setDob(req.dob());
        patient.setEmail(req.email() != null ? req.email().trim().toLowerCase() : null);
        patient.setAllergies(req.allergies());
        patient.setChronicConditions(req.chronicConditions());
        patient = patientRepository.save(patient);
        auditService.log(principal.getId(), principal.getRole().name(), "PATIENT_PROFILE_UPDATED",
                patient.getId(), null, ip, "Profile saved");
        return patient;
    }

    @Transactional
    public Visit createVisit(UserPrincipal principal, CreateVisitRequest req, String ip) {
        Patient patient = getPatientProfile(principal);
        if (patient.getConsentGivenAt() == null) {
            throw new BadRequestException("DPDP consent is required before booking a visit");
        }
        Hospital hospital = hospitalRepository.findById(req.hospitalId())
                .orElseThrow(() -> new ResourceNotFoundException("Hospital not found"));
        Doctor doctor = doctorRepository.findById(req.doctorId())
                .orElseThrow(() -> new ResourceNotFoundException("Doctor not found"));
        if (!doctor.getHospital().getId().equals(hospital.getId()) || doctor.getStatus() != DoctorStatus.ACTIVE) {
            throw new BadRequestException("Selected doctor is not active at this hospital");
        }

        Instant dayStart = LocalDate.now(ZoneOffset.UTC).atStartOfDay(ZoneOffset.UTC).toInstant();
        Integer maxToken = visitRepository.findMaxTokenNoForDoctorSince(doctor.getId(), dayStart);
        int nextToken = (maxToken != null ? maxToken : 0) + 1;

        Visit visit = new Visit();
        visit.setPatient(patient);
        visit.setDoctor(doctor);
        visit.setHospital(hospital);
        visit.setStatus(VisitStatus.BOOKED);
        visit.setTokenNo(nextToken);
        visit.setPriority(VisitPriority.NORMAL);
        visit = visitRepository.save(visit);

        String lang = req.language() != null && !req.language().isBlank() ? req.language() : "English";
        String greeting = switch (lang.toLowerCase(Locale.ROOT)) {
            case "hindi" -> "नमस्ते " + (patient.getName() != null ? patient.getName() : "जी") + "! मैं " + doctor.getName() + " से मिलने से पहले आपकी जानकारी ले रहा हूँ। आज आपको क्या मुख्य तकलीफ है?";
            case "hinglish" -> "Namaste " + (patient.getName() != null ? patient.getName() : "ji") + "! Main " + doctor.getName() + " ke liye aapki pre-visit details le raha hoon. Aaj aapko sabse zyada kya takleef ho rahi hai?";
            default -> "Hello " + (patient.getName() != null ? patient.getName() : "") + "! Before you see " + doctor.getName() + ", what is the main symptom bringing you in today?";
        };

        Interview interview = new Interview();
        interview.setVisit(visit);
        interview.setLanguage(lang);
        interview.setTranscript(List.of(Map.of(
                "role", "assistant",
                "content", greeting,
                "timestamp", Instant.now().toString()
        )));
        interview.setTurnsCount(0);
        interviewRepository.save(interview);

        auditService.log(principal.getId(), principal.getRole().name(), "VISIT_CREATED",
                patient.getId(), visit.getId(), ip, "Token #" + nextToken);
        queueService.broadcastDoctorQueue(doctor.getId());
        return visit;
    }

    @Transactional(readOnly = true)
    public Map<String, Object> getPatientVisitDetails(Long visitId, UserPrincipal principal, String ip) {
        Visit visit = visitRepository.findByIdAndPatientUserId(visitId, principal.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Visit not found"));
        auditService.log(principal.getId(), principal.getRole().name(), "PATIENT_VIEW_VISIT",
                visit.getPatient().getId(), visit.getId(), ip, "Viewed visit");

        Interview iv = interviewRepository.findByVisitId(visitId).orElse(null);
        List<Report> reports = reportRepository.findByVisitIdOrderByCreatedAtDesc(visitId);
        Prescription rx = prescriptionRepository.findByVisitId(visitId).orElse(null);
        QueuePositionDto pos = queueService.getPatientPosition(visit);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("visit", pos);
        out.put("interview", iv != null ? Map.of(
                "language", iv.getLanguage(),
                "transcript", iv.getTranscript(),
                "structuredJson", iv.getStructuredJson(),
                "aiSummary", iv.getAiSummary() != null ? iv.getAiSummary() : "",
                "suggestedTests", iv.getSuggestedTests(),
                "turnsCount", iv.getTurnsCount()
        ) : null);
        out.put("reports", reports.stream().map(r -> Map.of(
                "id", r.getId(),
                "mimeType", r.getMimeType(),
                "extractedValues", r.getExtractedValues(),
                "flaggedValues", r.getFlaggedValues(),
                "createdAt", r.getCreatedAt()
        )).toList());
        out.put("prescription", rx != null ? Map.of(
                "id", rx.getId(),
                "medicines", rx.getMedicines(),
                "advice", rx.getAdvice() != null ? rx.getAdvice() : "",
                "followUpDate", rx.getFollowUpDate() != null ? rx.getFollowUpDate().toString() : "",
                "emailedAt", rx.getEmailedAt() != null ? rx.getEmailedAt().toString() : ""
        ) : null);
        return out;
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> getPatientTimeline(UserPrincipal principal, String ip) {
        Patient patient = getPatientProfile(principal);
        auditService.log(principal.getId(), principal.getRole().name(), "PATIENT_TIMELINE_VIEW",
                patient.getId(), null, ip, "Viewed health timeline");
        List<Visit> visits = visitRepository.findByPatientIdOrderByCreatedAtDesc(patient.getId());
        return visits.stream().map(v -> {
            Interview iv = interviewRepository.findByVisitId(v.getId()).orElse(null);
            Prescription rx = prescriptionRepository.findByVisitId(v.getId()).orElse(null);
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("visitId", v.getId());
            row.put("tokenNo", v.getTokenNo());
            row.put("status", v.getStatus().name());
            row.put("priority", v.getPriority().name());
            row.put("redFlag", v.isRedFlag());
            row.put("doctorName", v.getDoctor().getName());
            row.put("department", v.getDoctor().getDepartment());
            row.put("hospitalName", v.getHospital().getName());
            row.put("createdAt", v.getCreatedAt());
            row.put("summary", iv != null ? (iv.getSummaryEdited() != null ? iv.getSummaryEdited() : iv.getAiSummary()) : null);
            row.put("hasPrescription", rx != null);
            row.put("followUpDate", rx != null ? rx.getFollowUpDate() : null);
            return row;
        }).toList();
    }

    @Transactional(readOnly = true)
    public Map<String, Object> exportMyData(UserPrincipal principal, String ip) {
        Patient patient = getPatientProfile(principal);
        auditService.log(principal.getId(), principal.getRole().name(), "DPDP_DATA_EXPORT",
                patient.getId(), null, ip, "Patient exported personal health data");
        Map<String, Object> export = new LinkedHashMap<>();
        export.put("profile", Map.of(
                "name", Objects.toString(patient.getName(), ""),
                "phone", patient.getPhone(),
                "email", Objects.toString(patient.getEmail(), ""),
                "gender", Objects.toString(patient.getGender(), ""),
                "dob", Objects.toString(patient.getDob(), ""),
                "allergies", Objects.toString(patient.getAllergies(), ""),
                "chronicConditions", Objects.toString(patient.getChronicConditions(), ""),
                "consentGivenAt", Objects.toString(patient.getConsentGivenAt(), "")
        ));
        export.put("visits", getPatientTimeline(principal, ip));
        return export;
    }

    @Transactional
    public void deleteMyAccount(UserPrincipal principal, String ip) {
        Patient patient = getPatientProfile(principal);
        User user = userRepository.findById(principal.getId())
                .orElseThrow(() -> new ResourceNotFoundException("User not found"));
        auditService.log(principal.getId(), principal.getRole().name(), "DPDP_DATA_DELETE",
                patient.getId(), null, ip, "Patient deleted account under DPDP Act");
        refreshTokenRepository.revokeAllByUserId(user.getId());
        userRepository.delete(user);
    }

    @Transactional
    public Visit doctorUpdateVisitStatus(Long visitId, VisitStatus nextStatus, UserPrincipal principal, String ip) {
        Visit visit = visitRepository.findByIdAndDoctorUserId(visitId, principal.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Visit not found"));

        visit.setStatus(nextStatus);
        if (nextStatus == VisitStatus.IN_CONSULT && visit.getStartedAt() == null) {
            visit.setStartedAt(Instant.now());
        } else if (nextStatus == VisitStatus.DONE) {
            if (visit.getStartedAt() == null) {
                visit.setStartedAt(visit.getCreatedAt());
            }
            visit.setEndedAt(Instant.now());
            queueService.updateRollingAverageOnDone(visit);
        }
        visit = visitRepository.save(visit);
        auditService.log(principal.getId(), principal.getRole().name(), "VISIT_STATUS_" + nextStatus.name(),
                visit.getPatient().getId(), visit.getId(), ip, "Status updated by doctor");
        queueService.broadcastDoctorQueue(visit.getDoctor().getId());
        return visit;
    }

    @Transactional
    public Visit doctorMarkEmergency(Long visitId, String reason, UserPrincipal principal, String ip) {
        Visit visit = visitRepository.findByIdAndDoctorUserId(visitId, principal.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Visit not found"));
        visit.setPriority(VisitPriority.EMERGENCY);
        visit.setRedFlag(true);
        visit.setRedFlagReason(reason != null && !reason.isBlank() ? reason : "Marked emergency by attending doctor");
        visit = visitRepository.save(visit);
        auditService.log(principal.getId(), principal.getRole().name(), "DOCTOR_MARK_EMERGENCY",
                visit.getPatient().getId(), visit.getId(), ip, visit.getRedFlagReason());
        queueService.pushRedAlert(visit);
        queueService.broadcastDoctorQueue(visit.getDoctor().getId());
        return visit;
    }

    @Transactional
    public Interview doctorEditSummary(Long visitId, EditSummaryRequest req, UserPrincipal principal, String ip) {
        Visit visit = visitRepository.findByIdAndDoctorUserId(visitId, principal.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Visit not found"));
        if (req.consultationNotes() != null) {
            visit.setConsultationNotes(req.consultationNotes());
            visitRepository.save(visit);
        }
        Interview iv = interviewRepository.findByVisitId(visitId)
                .orElseThrow(() -> new ResourceNotFoundException("Interview not found"));
        iv.setSummaryEdited(req.summaryEdited());
        iv = interviewRepository.save(iv);
        auditService.log(principal.getId(), principal.getRole().name(), "DOCTOR_EDITED_SUMMARY",
                visit.getPatient().getId(), visit.getId(), ip, "Doctor edited AI summary");
        queueService.broadcastDoctorQueue(visit.getDoctor().getId());
        return iv;
    }

    @Transactional
    public Visit checkInByQr(Long visitId, UserPrincipal principal, String ip) {
        Visit visit = visitRepository.findById(visitId)
                .orElseThrow(() -> new ResourceNotFoundException("Visit not found"));
        if (principal.getRole() == Role.HOSPITAL_ADMIN && !visit.getHospital().getId().equals(principal.getHospitalId())) {
            throw new ResourceNotFoundException("Visit not found in this hospital");
        }
        if (visit.getStatus() == VisitStatus.BOOKED) {
            visit.setStatus(VisitStatus.CHECKED_IN);
            visit = visitRepository.save(visit);
            auditService.log(principal.getId(), principal.getRole().name(), "QR_CHECK_IN",
                    visit.getPatient().getId(), visit.getId(), ip, "Checked in at reception");
            queueService.broadcastDoctorQueue(visit.getDoctor().getId());
        }
        return visit;
    }

    @Transactional
    public Reminder submitFollowUpFeedback(Long reminderId, String feedback, UserPrincipal principal, String ip) {
        Reminder r = reminderRepository.findById(reminderId)
                .orElseThrow(() -> new ResourceNotFoundException("Reminder not found"));
        if (!r.getPatient().getUser().getId().equals(principal.getId())) {
            throw new ResourceNotFoundException("Reminder not found");
        }
        r.setPatientFeedback(feedback);
        if (feedback.toLowerCase(Locale.ROOT).contains("worse")) {
            r.setAlertTriggered(true);
            Visit visit = r.getVisit();
            auditService.log(principal.getId(), principal.getRole().name(), "FOLLOWUP_WORSE_ALERT",
                    r.getPatient().getId(), visit.getId(), ip, "Patient reported feeling worse on 3-day check-in");
        }
        return reminderRepository.save(r);
    }
}
