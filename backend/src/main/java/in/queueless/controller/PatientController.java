package in.queueless.controller;

import in.queueless.dto.ClinicalDtos.*;
import in.queueless.entity.Patient;
import in.queueless.entity.Reminder;
import in.queueless.entity.Report;
import in.queueless.entity.Visit;
import in.queueless.repository.ReminderRepository;
import in.queueless.security.UserPrincipal;
import in.queueless.service.*;
import in.queueless.util.IpUtil;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

@RestController
@RequestMapping("/api/patient")
public class PatientController {

    private final VisitService visitService;
    private final InterviewService interviewService;
    private final ReportService reportService;
    private final PrescriptionService prescriptionService;
    private final StorageService storageService;
    private final QueueService queueService;
    private final ReminderRepository reminderRepository;
    private final AuditService auditService;
    private final boolean trustedProxy;

    public PatientController(
            VisitService visitService,
            InterviewService interviewService,
            ReportService reportService,
            PrescriptionService prescriptionService,
            StorageService storageService,
            QueueService queueService,
            ReminderRepository reminderRepository,
            AuditService auditService,
            @Value("${app.security.trusted-proxy:false}") boolean trustedProxy) {
        this.visitService = visitService;
        this.interviewService = interviewService;
        this.reportService = reportService;
        this.prescriptionService = prescriptionService;
        this.storageService = storageService;
        this.queueService = queueService;
        this.reminderRepository = reminderRepository;
        this.auditService = auditService;
        this.trustedProxy = trustedProxy;
    }

    @GetMapping("/profile")
    public Map<String, Object> getProfile(@AuthenticationPrincipal UserPrincipal principal) {
        Patient p = visitService.getPatientProfile(principal);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", p.getId());
        m.put("name", Objects.toString(p.getName(), ""));
        m.put("gender", Objects.toString(p.getGender(), ""));
        m.put("dob", p.getDob() != null ? p.getDob().toString() : "");
        m.put("email", Objects.toString(p.getEmail(), ""));
        m.put("phone", p.getPhone());
        m.put("allergies", Objects.toString(p.getAllergies(), ""));
        m.put("chronicConditions", Objects.toString(p.getChronicConditions(), ""));
        m.put("consentGiven", p.getConsentGivenAt() != null);
        m.put("consentGivenAt", p.getConsentGivenAt());
        return m;
    }

    @PostMapping("/consent")
    public Map<String, Object> acceptConsent(
            @Valid @RequestBody PatientConsentRequest req,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        Patient p = visitService.recordConsent(principal, req.accepted(), IpUtil.resolveClientIp(request, trustedProxy));
        return Map.of("consentGiven", true, "consentGivenAt", p.getConsentGivenAt());
    }

    @PutMapping("/profile")
    public Map<String, Object> updateProfile(
            @Valid @RequestBody PatientProfileRequest req,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        Patient p = visitService.updateProfile(principal, req, IpUtil.resolveClientIp(request, trustedProxy));
        return Map.of("id", p.getId(), "name", p.getName(), "updated", true);
    }

    @PostMapping("/visits")
    public QueuePositionDto bookVisit(
            @Valid @RequestBody CreateVisitRequest req,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        Visit visit = visitService.createVisit(principal, req, IpUtil.resolveClientIp(request, trustedProxy));
        return queueService.getPatientPosition(visit);
    }

    @GetMapping("/visits/{visitId}")
    @PreAuthorize("@visitSecurity.isPatientVisitOwner(#visitId, authentication)")
    public Map<String, Object> getVisitDetails(
            @PathVariable Long visitId,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        return visitService.getPatientVisitDetails(visitId, principal, IpUtil.resolveClientIp(request, trustedProxy));
    }

    @PostMapping("/visits/{visitId}/interview")
    @PreAuthorize("@visitSecurity.isPatientVisitOwner(#visitId, authentication)")
    public Map<String, Object> sendInterviewMessage(
            @PathVariable Long visitId,
            @Valid @RequestBody InterviewMessageRequest req,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        return interviewService.processMessage(
                visitId, req.message(), req.language(), principal, IpUtil.resolveClientIp(request, trustedProxy));
    }

    @PostMapping(value = "/visits/{visitId}/reports", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("@visitSecurity.isPatientVisitOwner(#visitId, authentication)")
    public Map<String, Object> uploadReport(
            @PathVariable Long visitId,
            @RequestParam("file") MultipartFile file,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        Report r = reportService.uploadAndExtract(visitId, file, principal, IpUtil.resolveClientIp(request, trustedProxy));
        return Map.of(
                "id", r.getId(),
                "visitId", r.getVisit().getId(),
                "mimeType", r.getMimeType(),
                "ocrText", Objects.toString(r.getOcrText(), ""),
                "extractedValues", r.getExtractedValues(),
                "flaggedValues", r.getFlaggedValues(),
                "createdAt", r.getCreatedAt()
        );
    }

    @GetMapping("/reports/{reportId}/file")
    @PreAuthorize("@visitSecurity.isReportOwner(#reportId, authentication)")
    @Transactional(readOnly = true)
    public ResponseEntity<Resource> downloadReportFile(
            @PathVariable Long reportId,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        Report r = reportService.getAuthorizedReport(reportId, principal);
        auditService.log(principal.getId(), principal.getRole().name(), "PATIENT_DOWNLOAD_REPORT",
                r.getPatient().getId(), r.getVisit().getId(), IpUtil.resolveClientIp(request, trustedProxy), "Report #" + reportId);
        Resource res = storageService.loadAsResource(r.getFilePath());
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(r.getMimeType()))
                .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"report-" + reportId + "\"")
                .body(res);
    }

    @GetMapping("/visits/{visitId}/prescription/pdf")
    @PreAuthorize("@visitSecurity.isPatientVisitOwner(#visitId, authentication)")
    public ResponseEntity<byte[]> downloadPrescriptionPdf(
            @PathVariable Long visitId,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        byte[] pdf = prescriptionService.getPrescriptionPdfBytes(visitId);
        auditService.log(principal.getId(), principal.getRole().name(), "PATIENT_DOWNLOAD_PRESCRIPTION",
                null, visitId, IpUtil.resolveClientIp(request, trustedProxy), "Downloaded PDF");
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_PDF)
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"prescription-" + visitId + ".pdf\"")
                .body(pdf);
    }

    @GetMapping("/timeline")
    public List<Map<String, Object>> timeline(
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        return visitService.getPatientTimeline(principal, IpUtil.resolveClientIp(request, trustedProxy));
    }

    @GetMapping("/reminders")
    @Transactional(readOnly = true)
    public List<Map<String, Object>> reminders(@AuthenticationPrincipal UserPrincipal principal) {
        Patient p = visitService.getPatientProfile(principal);
        return reminderRepository.findByPatientIdOrderBySendAtDesc(p.getId()).stream().map(r -> Map.<String, Object>of(
                "id", r.getId(),
                "visitId", r.getVisit().getId(),
                "type", r.getType(),
                "message", Objects.toString(r.getMessage(), ""),
                "sendAt", r.getSendAt(),
                "sent", r.isSent(),
                "patientFeedback", Objects.toString(r.getPatientFeedback(), "")
        )).toList();
    }

    @PostMapping("/reminders/{reminderId}/feedback")
    public Map<String, Object> reminderFeedback(
            @PathVariable Long reminderId,
            @Valid @RequestBody ReminderFeedbackRequest req,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        Reminder r = visitService.submitFollowUpFeedback(reminderId, req.feedback(), principal, IpUtil.resolveClientIp(request, trustedProxy));
        return Map.of("id", r.getId(), "feedback", r.getPatientFeedback(), "alertTriggered", r.isAlertTriggered());
    }

    @GetMapping("/export")
    public Map<String, Object> exportData(
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        return visitService.exportMyData(principal, IpUtil.resolveClientIp(request, trustedProxy));
    }

    @DeleteMapping("/account")
    public Map<String, Object> deleteAccount(
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        visitService.deleteMyAccount(principal, IpUtil.resolveClientIp(request, trustedProxy));
        return Map.of("deleted", true);
    }
}
