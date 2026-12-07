package in.queueless.controller;

import in.queueless.dto.ClinicalDtos.*;
import in.queueless.entity.*;
import in.queueless.exception.ResourceNotFoundException;
import in.queueless.repository.*;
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

import java.util.*;

@RestController
@RequestMapping("/api/doctor")
public class DoctorController {

    private final DoctorRepository doctorRepository;
    private final VisitRepository visitRepository;
    private final ReportRepository reportRepository;
    private final PrescriptionRepository prescriptionRepository;
    private final InterviewRepository interviewRepository;
    private final QueueService queueService;
    private final VisitService visitService;
    private final PrescriptionService prescriptionService;
    private final ReportService reportService;
    private final StorageService storageService;
    private final AuditService auditService;
    private final boolean trustedProxy;

    public DoctorController(
            DoctorRepository doctorRepository,
            VisitRepository visitRepository,
            ReportRepository reportRepository,
            PrescriptionRepository prescriptionRepository,
            InterviewRepository interviewRepository,
            QueueService queueService,
            VisitService visitService,
            PrescriptionService prescriptionService,
            ReportService reportService,
            StorageService storageService,
            AuditService auditService,
            @Value("${app.security.trusted-proxy:false}") boolean trustedProxy) {
        this.doctorRepository = doctorRepository;
        this.visitRepository = visitRepository;
        this.reportRepository = reportRepository;
        this.prescriptionRepository = prescriptionRepository;
        this.interviewRepository = interviewRepository;
        this.queueService = queueService;
        this.visitService = visitService;
        this.prescriptionService = prescriptionService;
        this.reportService = reportService;
        this.storageService = storageService;
        this.auditService = auditService;
        this.trustedProxy = trustedProxy;
    }

    @GetMapping("/queue")
    @Transactional(readOnly = true)
    public Map<String, Object> getMyQueue(@AuthenticationPrincipal UserPrincipal principal) {
        Doctor doc = doctorRepository.findByUserId(principal.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Doctor profile not found"));
        List<QueueEntryDto> queue = queueService.getDoctorQueueEntries(doc.getId());
        return Map.of(
                "doctorId", doc.getId(),
                "doctorName", doc.getName(),
                "department", doc.getDepartment(),
                "hospitalId", doc.getHospital().getId(),
                "hospitalName", doc.getHospital().getName(),
                "avgConsultMinutes", doc.getAvgConsultMinutes(),
                "queue", queue
        );
    }

    @GetMapping("/stats")
    @Transactional(readOnly = true)
    public Map<String, Object> getDailyStats(@AuthenticationPrincipal UserPrincipal principal) {
        Doctor doc = doctorRepository.findByUserId(principal.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Doctor profile not found"));
        List<Visit> all = visitRepository.findByDoctorIdOrderByCreatedAtDesc(doc.getId());
        long waiting = all.stream().filter(v -> QueueService.ACTIVE_QUEUE_STATUSES.contains(v.getStatus())).count();
        long done = all.stream().filter(v -> v.getStatus() == VisitStatus.DONE).count();
        long emergencies = all.stream().filter(Visit::isRedFlag).count();
        return Map.of(
                "waitingCount", waiting,
                "completedCount", done,
                "emergencyCount", emergencies,
                "avgConsultMinutes", doc.getAvgConsultMinutes()
        );
    }

    @GetMapping("/visits/{visitId}")
    @PreAuthorize("@visitSecurity.isDoctorVisitOwner(#visitId, authentication)")
    public Map<String, Object> getVisitSummary(
            @PathVariable Long visitId,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        Visit visit = visitRepository.findByIdAndDoctorUserId(visitId, principal.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Visit not found"));
        auditService.log(principal.getId(), principal.getRole().name(), "DOCTOR_VIEW_VISIT",
                visit.getPatient().getId(), visit.getId(), IpUtil.resolveClientIp(request, trustedProxy), "Viewed patient summary");
        QueueEntryDto entry = queueService.toQueueEntryDto(visit, 0);
        List<Report> reports = reportRepository.findByVisitIdOrderByCreatedAtDesc(visitId);
        Prescription rx = prescriptionRepository.findByVisitId(visitId).orElse(null);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("visit", entry);
        out.put("reports", reports.stream().map(r -> Map.of(
                "id", r.getId(),
                "mimeType", r.getMimeType(),
                "ocrText", Objects.toString(r.getOcrText(), ""),
                "extractedValues", r.getExtractedValues(),
                "flaggedValues", r.getFlaggedValues(),
                "createdAt", r.getCreatedAt()
        )).toList());
        out.put("prescription", rx != null ? Map.of(
                "id", rx.getId(),
                "medicines", rx.getMedicines(),
                "advice", Objects.toString(rx.getAdvice(), ""),
                "followUpDate", rx.getFollowUpDate() != null ? rx.getFollowUpDate().toString() : ""
        ) : null);
        return out;
    }

    @GetMapping("/visits/{visitId}/reports")
    @PreAuthorize("@visitSecurity.isDoctorVisitOwner(#visitId, authentication)")
    public List<Map<String, Object>> getVisitReports(@PathVariable Long visitId) {
        return reportRepository.findByVisitIdOrderByCreatedAtDesc(visitId).stream().map(r -> Map.<String, Object>of(
                "id", r.getId(),
                "mimeType", r.getMimeType(),
                "ocrText", Objects.toString(r.getOcrText(), ""),
                "extractedValues", r.getExtractedValues(),
                "flaggedValues", r.getFlaggedValues(),
                "createdAt", r.getCreatedAt()
        )).toList();
    }

    @GetMapping("/reports/{reportId}/file")
    @PreAuthorize("@visitSecurity.isReportOwner(#reportId, authentication)")
    @Transactional(readOnly = true)
    public ResponseEntity<Resource> downloadReportFile(
            @PathVariable Long reportId,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        Report r = reportService.getAuthorizedReport(reportId, principal);
        auditService.log(principal.getId(), principal.getRole().name(), "DOCTOR_DOWNLOAD_REPORT",
                r.getPatient().getId(), r.getVisit().getId(), IpUtil.resolveClientIp(request, trustedProxy), "Report #" + reportId);
        Resource res = storageService.loadAsResource(r.getFilePath());
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(r.getMimeType()))
                .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"report-" + reportId + "\"")
                .body(res);
    }

    @GetMapping("/patients/{patientId}/history")
    @Transactional(readOnly = true)
    public List<Map<String, Object>> getPatientHistory(
            @PathVariable Long patientId,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        Doctor doc = doctorRepository.findByUserId(principal.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Doctor profile not found"));
        List<Visit> patientVisits = visitRepository.findByPatientIdOrderByCreatedAtDesc(patientId);
        boolean hasRelationship = patientVisits.stream().anyMatch(v -> v.getDoctor().getId().equals(doc.getId()));
        if (!hasRelationship) {
            throw new ResourceNotFoundException("Patient history not found");
        }
        auditService.log(principal.getId(), principal.getRole().name(), "DOCTOR_VIEW_HISTORY",
                patientId, null, IpUtil.resolveClientIp(request, trustedProxy), "Viewed patient visit history");

        return patientVisits.stream().map(v -> {
            Interview iv = interviewRepository.findByVisitId(v.getId()).orElse(null);
            Prescription rx = prescriptionRepository.findByVisitId(v.getId()).orElse(null);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("visitId", v.getId());
            m.put("date", v.getCreatedAt());
            m.put("doctorName", v.getDoctor().getName());
            m.put("department", v.getDoctor().getDepartment());
            m.put("status", v.getStatus().name());
            m.put("summary", iv != null ? (iv.getSummaryEdited() != null ? iv.getSummaryEdited() : iv.getAiSummary()) : "");
            m.put("notes", Objects.toString(v.getConsultationNotes(), ""));
            m.put("medicines", rx != null ? rx.getMedicines() : List.of());
            return m;
        }).toList();
    }

    @PostMapping("/visits/{visitId}/start")
    @PreAuthorize("@visitSecurity.isDoctorVisitOwner(#visitId, authentication)")
    public Map<String, Object> startConsult(
            @PathVariable Long visitId,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        Visit v = visitService.doctorUpdateVisitStatus(visitId, VisitStatus.IN_CONSULT, principal, IpUtil.resolveClientIp(request, trustedProxy));
        return Map.of("visitId", v.getId(), "status", v.getStatus().name());
    }

    @PostMapping("/visits/{visitId}/done")
    @PreAuthorize("@visitSecurity.isDoctorVisitOwner(#visitId, authentication)")
    public Map<String, Object> markDone(
            @PathVariable Long visitId,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        Visit v = visitService.doctorUpdateVisitStatus(visitId, VisitStatus.DONE, principal, IpUtil.resolveClientIp(request, trustedProxy));
        return Map.of("visitId", v.getId(), "status", v.getStatus().name());
    }

    @PostMapping("/visits/{visitId}/no-show")
    @PreAuthorize("@visitSecurity.isDoctorVisitOwner(#visitId, authentication)")
    public Map<String, Object> markNoShow(
            @PathVariable Long visitId,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        Visit v = visitService.doctorUpdateVisitStatus(visitId, VisitStatus.NO_SHOW, principal, IpUtil.resolveClientIp(request, trustedProxy));
        return Map.of("visitId", v.getId(), "status", v.getStatus().name());
    }

    @PostMapping("/visits/{visitId}/emergency")
    @PreAuthorize("@visitSecurity.isDoctorVisitOwner(#visitId, authentication)")
    public Map<String, Object> markEmergency(
            @PathVariable Long visitId,
            @RequestBody(required = false) Map<String, String> body,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        String reason = body != null ? body.get("reason") : null;
        Visit v = visitService.doctorMarkEmergency(visitId, reason, principal, IpUtil.resolveClientIp(request, trustedProxy));
        return Map.of("visitId", v.getId(), "priority", v.getPriority().name(), "redFlag", v.isRedFlag());
    }

    @PutMapping("/visits/{visitId}/summary")
    @PreAuthorize("@visitSecurity.isDoctorVisitOwner(#visitId, authentication)")
    public Map<String, Object> editSummary(
            @PathVariable Long visitId,
            @Valid @RequestBody EditSummaryRequest req,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        Interview iv = visitService.doctorEditSummary(visitId, req, principal, IpUtil.resolveClientIp(request, trustedProxy));
        return Map.of("visitId", visitId, "aiSummary", Objects.toString(iv.getAiSummary(), ""), "summaryEdited", iv.getSummaryEdited());
    }

    @PostMapping("/visits/{visitId}/prescription")
    @PreAuthorize("@visitSecurity.isDoctorVisitOwner(#visitId, authentication)")
    public Map<String, Object> createPrescription(
            @PathVariable Long visitId,
            @Valid @RequestBody CreatePrescriptionRequest req,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        return prescriptionService.createAndSendPrescription(visitId, req, principal, IpUtil.resolveClientIp(request, trustedProxy));
    }

    @GetMapping("/visits/{visitId}/prescription/pdf")
    @PreAuthorize("@visitSecurity.isDoctorVisitOwner(#visitId, authentication)")
    public ResponseEntity<byte[]> downloadPrescriptionPdf(@PathVariable Long visitId) {
        byte[] pdf = prescriptionService.getPrescriptionPdfBytes(visitId);
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_PDF)
                .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"prescription-" + visitId + ".pdf\"")
                .body(pdf);
    }
}
