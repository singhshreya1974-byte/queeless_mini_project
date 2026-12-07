package in.queueless.controller;

import in.queueless.entity.*;
import in.queueless.security.UserPrincipal;
import in.queueless.service.AdminService;
import in.queueless.service.VisitService;
import in.queueless.util.IpUtil;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.Objects;

@RestController
@RequestMapping("/api/admin")
public class AdminController {

    public record CreateHospitalRequest(
            @NotBlank String name,
            @NotBlank String address,
            @NotBlank String city,
            @NotBlank String emergencyContact
    ) {}

    public record CreateHospitalAdminRequest(
            @NotNull Long hospitalId,
            @NotBlank @Email String email,
            @NotBlank String password
    ) {}

    public record UpdateScheduleRequest(
            String department,
            Map<String, Object> schedule
    ) {}

    private final AdminService adminService;
    private final VisitService visitService;
    private final boolean trustedProxy;

    public AdminController(
            AdminService adminService,
            VisitService visitService,
            @Value("${app.security.trusted-proxy:false}") boolean trustedProxy) {
        this.adminService = adminService;
        this.visitService = visitService;
        this.trustedProxy = trustedProxy;
    }

    @GetMapping("/doctors")
    public List<Map<String, Object>> listDoctors(
            @RequestParam(required = false) Long hospitalId,
            @AuthenticationPrincipal UserPrincipal principal) {
        return adminService.listHospitalDoctors(principal, hospitalId).stream().map(d -> Map.<String, Object>of(
                "id", d.getId(),
                "hospitalId", d.getHospital().getId(),
                "name", d.getName(),
                "email", Objects.toString(d.getUser().getEmail(), ""),
                "department", d.getDepartment(),
                "registrationNumber", d.getRegistrationNumber(),
                "status", d.getStatus().name(),
                "avgConsultMinutes", d.getAvgConsultMinutes(),
                "schedule", d.getSchedule()
        )).toList();
    }

    @PostMapping("/doctors/{doctorId}/approve")
    @PreAuthorize("@visitSecurity.isSameHospitalDoctor(#doctorId, authentication)")
    public Map<String, Object> approveDoctor(
            @PathVariable Long doctorId,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        Doctor d = adminService.updateDoctorStatus(doctorId, DoctorStatus.ACTIVE, principal, IpUtil.resolveClientIp(request, trustedProxy));
        return Map.of("id", d.getId(), "status", d.getStatus().name());
    }

    @PostMapping("/doctors/{doctorId}/reject")
    @PreAuthorize("@visitSecurity.isSameHospitalDoctor(#doctorId, authentication)")
    public Map<String, Object> rejectDoctor(
            @PathVariable Long doctorId,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        Doctor d = adminService.updateDoctorStatus(doctorId, DoctorStatus.REJECTED, principal, IpUtil.resolveClientIp(request, trustedProxy));
        return Map.of("id", d.getId(), "status", d.getStatus().name());
    }

    @PostMapping("/doctors/{doctorId}/suspend")
    @PreAuthorize("@visitSecurity.isSameHospitalDoctor(#doctorId, authentication)")
    public Map<String, Object> suspendDoctor(
            @PathVariable Long doctorId,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        Doctor d = adminService.updateDoctorStatus(doctorId, DoctorStatus.SUSPENDED, principal, IpUtil.resolveClientIp(request, trustedProxy));
        return Map.of("id", d.getId(), "status", d.getStatus().name());
    }

    @PutMapping("/doctors/{doctorId}/schedule")
    @PreAuthorize("@visitSecurity.isSameHospitalDoctor(#doctorId, authentication)")
    public Map<String, Object> updateSchedule(
            @PathVariable Long doctorId,
            @RequestBody UpdateScheduleRequest req,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        Doctor d = adminService.updateDoctorSchedule(
                doctorId, req.department(), req.schedule(), principal, IpUtil.resolveClientIp(request, trustedProxy));
        return Map.of("id", d.getId(), "department", d.getDepartment(), "schedule", d.getSchedule());
    }

    @PostMapping("/visits/{visitId}/check-in")
    public Map<String, Object> checkInVisit(
            @PathVariable Long visitId,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        Visit v = visitService.checkInByQr(visitId, principal, IpUtil.resolveClientIp(request, trustedProxy));
        return Map.of("visitId", v.getId(), "tokenNo", v.getTokenNo(), "status", v.getStatus().name());
    }

    @GetMapping("/analytics")
    public Map<String, Object> analytics(
            @RequestParam(required = false) Long hospitalId,
            @AuthenticationPrincipal UserPrincipal principal) {
        return adminService.getAnalytics(principal, hospitalId);
    }

    @GetMapping("/audit-logs")
    public Page<AuditLog> auditLogs(
            @RequestParam(required = false) String action,
            @RequestParam(required = false) String role,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "30") int size) {
        return adminService.getAuditLogs(action, role, page, size);
    }

    @PostMapping("/hospitals")
    public ResponseEntity<Hospital> createHospital(
            @Valid @RequestBody CreateHospitalRequest req,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        Hospital h = adminService.createHospital(
                req.name(), req.address(), req.city(), req.emergencyContact(),
                principal, IpUtil.resolveClientIp(request, trustedProxy));
        return ResponseEntity.status(HttpStatus.CREATED).body(h);
    }

    @PostMapping("/hospital-admins")
    public ResponseEntity<Map<String, Object>> createHospitalAdmin(
            @Valid @RequestBody CreateHospitalAdminRequest req,
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request) {
        User u = adminService.createHospitalAdmin(
                req.hospitalId(), req.email(), req.password(),
                principal, IpUtil.resolveClientIp(request, trustedProxy));
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of(
                "userId", u.getId(),
                "email", u.getEmail(),
                "hospitalId", u.getHospitalId(),
                "role", u.getRole().name()
        ));
    }
}
