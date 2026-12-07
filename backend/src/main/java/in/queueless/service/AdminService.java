package in.queueless.service;

import in.queueless.entity.*;
import in.queueless.exception.BadRequestException;
import in.queueless.exception.ForbiddenException;
import in.queueless.exception.ResourceNotFoundException;
import in.queueless.repository.*;
import in.queueless.security.UserPrincipal;
import in.queueless.util.PasswordPolicyValidator;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.*;

@Service
public class AdminService {

    private final DoctorRepository doctorRepository;
    private final UserRepository userRepository;
    private final HospitalRepository hospitalRepository;
    private final VisitRepository visitRepository;
    private final InterviewRepository interviewRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final AuditLogRepository auditLogRepository;
    private final PasswordEncoder passwordEncoder;
    private final AuditService auditService;

    public AdminService(
            DoctorRepository doctorRepository,
            UserRepository userRepository,
            HospitalRepository hospitalRepository,
            VisitRepository visitRepository,
            InterviewRepository interviewRepository,
            RefreshTokenRepository refreshTokenRepository,
            AuditLogRepository auditLogRepository,
            PasswordEncoder passwordEncoder,
            AuditService auditService) {
        this.doctorRepository = doctorRepository;
        this.userRepository = userRepository;
        this.hospitalRepository = hospitalRepository;
        this.visitRepository = visitRepository;
        this.interviewRepository = interviewRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.auditLogRepository = auditLogRepository;
        this.passwordEncoder = passwordEncoder;
        this.auditService = auditService;
    }

    @Transactional(readOnly = true)
    public List<Doctor> listHospitalDoctors(UserPrincipal principal, Long hospitalIdParam) {
        Long targetHospital = resolveHospitalScope(principal, hospitalIdParam);
        return doctorRepository.findByHospitalIdOrderByStatusAscNameAsc(targetHospital);
    }

    @Transactional
    public Doctor updateDoctorStatus(Long doctorId, DoctorStatus newStatus, UserPrincipal principal, String ip) {
        Doctor doctor = doctorRepository.findById(doctorId)
                .orElseThrow(() -> new ResourceNotFoundException("Doctor not found"));
        enforceSameHospital(principal, doctor.getHospital().getId());

        doctor.setStatus(newStatus);
        User user = doctor.getUser();
        if (newStatus == DoctorStatus.ACTIVE) {
            user.setEnabled(true);
        } else {
            user.setEnabled(false);
            refreshTokenRepository.revokeAllByUserId(user.getId());
        }
        userRepository.save(user);
        doctor = doctorRepository.save(doctor);

        auditService.log(principal.getId(), principal.getRole().name(), "DOCTOR_STATUS_" + newStatus.name(),
                null, null, ip, "Doctor ID " + doctor.getId());
        return doctor;
    }

    @Transactional
    public Doctor updateDoctorSchedule(Long doctorId, String department, Map<String, Object> schedule, UserPrincipal principal, String ip) {
        Doctor doctor = doctorRepository.findById(doctorId)
                .orElseThrow(() -> new ResourceNotFoundException("Doctor not found"));
        enforceSameHospital(principal, doctor.getHospital().getId());

        if (department != null && !department.isBlank()) {
            doctor.setDepartment(department.trim());
        }
        if (schedule != null && !schedule.isEmpty()) {
            doctor.setSchedule(schedule);
        }
        doctor = doctorRepository.save(doctor);
        auditService.log(principal.getId(), principal.getRole().name(), "DOCTOR_SCHEDULE_UPDATED",
                null, null, ip, "Doctor ID " + doctor.getId());
        return doctor;
    }

    @Transactional
    public Hospital createHospital(String name, String address, String city, String emergencyContact, UserPrincipal principal, String ip) {
        if (principal.getRole() != Role.SUPER_ADMIN) {
            throw new ForbiddenException("Only SUPER_ADMIN can create hospitals");
        }
        Hospital h = new Hospital();
        h.setName(name.trim());
        h.setAddress(address.trim());
        h.setCity(city.trim());
        h.setEmergencyContact(emergencyContact.trim());
        h = hospitalRepository.save(h);
        auditService.log(principal.getId(), principal.getRole().name(), "HOSPITAL_CREATED",
                null, null, ip, "Created hospital " + h.getName());
        return h;
    }

    @Transactional
    public User createHospitalAdmin(Long hospitalId, String email, String password, UserPrincipal principal, String ip) {
        if (principal.getRole() != Role.SUPER_ADMIN) {
            throw new ForbiddenException("Only SUPER_ADMIN can create hospital admins");
        }
        if (!PasswordPolicyValidator.isValid(password)) {
            throw new BadRequestException("Password must be at least 10 characters with mixed character types");
        }
        if (userRepository.existsByEmailIgnoreCase(email)) {
            throw new BadRequestException("Email already exists");
        }
        Hospital h = hospitalRepository.findById(hospitalId)
                .orElseThrow(() -> new ResourceNotFoundException("Hospital not found"));

        User admin = new User();
        admin.setEmail(email.trim().toLowerCase());
        admin.setPasswordHash(passwordEncoder.encode(password));
        admin.setRole(Role.HOSPITAL_ADMIN);
        admin.setHospitalId(h.getId());
        admin.setEnabled(true);
        admin = userRepository.save(admin);
        auditService.log(principal.getId(), principal.getRole().name(), "HOSPITAL_ADMIN_CREATED",
                null, null, ip, "Hospital " + h.getId());
        return admin;
    }

    @Transactional(readOnly = true)
    public Map<String, Object> getAnalytics(UserPrincipal principal, Long hospitalIdParam) {
        Long hospitalId = resolveHospitalScope(principal, hospitalIdParam);
        Instant since = Instant.now().minus(30, ChronoUnit.DAYS);
        List<Visit> visits = visitRepository.findByHospitalIdAndCreatedAtAfterOrderByCreatedAtDesc(hospitalId, since);
        List<Doctor> doctors = doctorRepository.findByHospitalIdOrderByStatusAscNameAsc(hospitalId);

        List<Map<String, Object>> avgWaitPerDoctor = doctors.stream()
                .filter(d -> d.getStatus() == DoctorStatus.ACTIVE)
                .map(d -> Map.<String, Object>of(
                        "doctor", d.getName(),
                        "department", d.getDepartment(),
                        "avgMinutes", d.getAvgConsultMinutes()
                )).toList();

        Map<Integer, Long> hourCounts = new TreeMap<>();
        Map<String, Long> dayCounts = new LinkedHashMap<>();
        Map<String, Long> categoryCounts = new HashMap<>();
        long noShows = 0;

        for (Visit v : visits) {
            int hour = v.getCreatedAt().atZone(ZoneOffset.UTC).getHour();
            hourCounts.merge(hour, 1L, Long::sum);
            String day = v.getCreatedAt().atZone(ZoneOffset.UTC).toLocalDate().toString();
            dayCounts.merge(day, 1L, Long::sum);
            if (v.getStatus() == VisitStatus.NO_SHOW) noShows++;
            categoryCounts.merge(v.getDoctor().getDepartment(), 1L, Long::sum);
        }

        double noShowRate = visits.isEmpty() ? 0.0 : Math.round((noShows * 1000.0) / visits.size()) / 10.0;

        List<Map<String, Object>> peakHours = hourCounts.entrySet().stream()
                .map(e -> Map.<String, Object>of("hour", String.format("%02d:00", e.getKey()), "visits", e.getValue()))
                .toList();
        List<Map<String, Object>> visitsPerDay = dayCounts.entrySet().stream()
                .map(e -> Map.<String, Object>of("date", e.getKey(), "visits", e.getValue()))
                .toList();
        List<Map<String, Object>> complaints = categoryCounts.entrySet().stream()
                .map(e -> Map.<String, Object>of("category", e.getKey(), "count", e.getValue()))
                .toList();

        List<Map<String, Object>> emergencyAlerts = visitRepository.findByHospitalIdAndRedFlagTrueOrderByCreatedAtDesc(hospitalId)
                .stream()
                .limit(20)
                .map(v -> Map.<String, Object>of(
                        "visitId", v.getId(),
                        "tokenNo", v.getTokenNo(),
                        "patientName", v.getPatient().getName() != null ? v.getPatient().getName() : v.getPatient().getPhone(),
                        "doctorName", v.getDoctor().getName(),
                        "department", v.getDoctor().getDepartment(),
                        "status", v.getStatus().name(),
                        "reason", Objects.toString(v.getRedFlagReason(), "Emergency alert"),
                        "createdAt", v.getCreatedAt()
                )).toList();

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("hospitalId", hospitalId);
        res.put("totalVisits", visits.size());
        res.put("noShowRate", noShowRate);
        res.put("avgWaitPerDoctor", avgWaitPerDoctor);
        res.put("peakHours", peakHours);
        res.put("visitsPerDay", visitsPerDay);
        res.put("complaintCategories", complaints);
        res.put("emergencyAlerts", emergencyAlerts);
        return res;
    }

    public Page<AuditLog> getAuditLogs(String action, String role, int page, int size) {
        String a = (action != null && !action.isBlank()) ? action : null;
        String r = (role != null && !role.isBlank()) ? role : null;
        return auditLogRepository.findFiltered(a, r, PageRequest.of(page, Math.min(size, 100)));
    }

    private Long resolveHospitalScope(UserPrincipal principal, Long hospitalIdParam) {
        if (principal.getRole() == Role.HOSPITAL_ADMIN) {
            if (principal.getHospitalId() == null) {
                throw new ForbiddenException("Hospital admin has no assigned hospital");
            }
            if (hospitalIdParam != null && !hospitalIdParam.equals(principal.getHospitalId())) {
                throw new ForbiddenException("Cannot access another hospital's data");
            }
            return principal.getHospitalId();
        }
        return hospitalIdParam != null ? hospitalIdParam : 1L;
    }

    private void enforceSameHospital(UserPrincipal principal, Long targetHospitalId) {
        if (principal.getRole() == Role.HOSPITAL_ADMIN && !targetHospitalId.equals(principal.getHospitalId())) {
            throw new ForbiddenException("Admin can only manage doctors of their own hospital");
        }
    }
}
