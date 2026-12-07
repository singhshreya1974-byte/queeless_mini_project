package in.queueless.service;

import in.queueless.dto.AuthDtos.*;
import in.queueless.entity.*;
import in.queueless.exception.BadRequestException;
import in.queueless.exception.ResourceNotFoundException;
import in.queueless.exception.UnauthorizedException;
import in.queueless.repository.*;
import in.queueless.security.JwtService;
import in.queueless.security.UserPrincipal;
import in.queueless.util.HashUtil;
import in.queueless.util.PasswordPolicyValidator;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Map;

@Service
public class AuthService {

    private final UserRepository userRepository;
    private final PatientRepository patientRepository;
    private final DoctorRepository doctorRepository;
    private final HospitalRepository hospitalRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final OtpService otpService;
    private final RateLimiterService rateLimiterService;
    private final SmsClient smsClient;
    private final EmailService emailService;
    private final JwtService jwtService;
    private final PasswordEncoder passwordEncoder;
    private final AuditService auditService;
    private final long refreshExpDays;

    public AuthService(
            UserRepository userRepository,
            PatientRepository patientRepository,
            DoctorRepository doctorRepository,
            HospitalRepository hospitalRepository,
            RefreshTokenRepository refreshTokenRepository,
            OtpService otpService,
            RateLimiterService rateLimiterService,
            SmsClient smsClient,
            EmailService emailService,
            JwtService jwtService,
            PasswordEncoder passwordEncoder,
            AuditService auditService,
            @Value("${app.jwt.refresh-exp-days:7}") long refreshExpDays) {
        this.userRepository = userRepository;
        this.patientRepository = patientRepository;
        this.doctorRepository = doctorRepository;
        this.hospitalRepository = hospitalRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.otpService = otpService;
        this.rateLimiterService = rateLimiterService;
        this.smsClient = smsClient;
        this.emailService = emailService;
        this.jwtService = jwtService;
        this.passwordEncoder = passwordEncoder;
        this.auditService = auditService;
        this.refreshExpDays = refreshExpDays;
    }

    public record IssuedSession(AuthTokenResponse response, String rawRefreshToken) {}

    public String sendPatientOtp(String rawPhone, String ip) {
        String phone = normalizePhone(rawPhone);
        rateLimiterService.checkFailClosed("rl:otp-send:phone:" + phone, 3, Duration.ofHours(1));
        rateLimiterService.checkFailClosed("rl:otp-send:ip:" + ip, 10, Duration.ofHours(1));

        String otp = otpService.issueOtp("patient:" + phone);
        smsClient.sendSms(phone, "Your QueueLess verification code is " + otp + ". Valid for 5 minutes.");
        auditService.log(null, "PATIENT", "PATIENT_OTP_SENT", null, null, ip, "OTP requested");
        return otp;
    }

    @Transactional
    public IssuedSession verifyPatientOtp(String rawPhone, String otp, String ip) {
        String phone = normalizePhone(rawPhone);
        boolean ok = otpService.verifyOtp("patient:" + phone, otp);
        if (!ok) {
            auditService.log(null, "PATIENT", "PATIENT_OTP_FAILED", null, null, ip, "Invalid or expired OTP");
            throw new UnauthorizedException("Invalid or expired OTP");
        }

        User user = userRepository.findByPhone(phone).orElseGet(() -> {
            User u = new User();
            u.setPhone(phone);
            u.setRole(Role.PATIENT);
            u.setEnabled(true);
            return userRepository.save(u);
        });

        if (!user.isEnabled()) {
            throw new UnauthorizedException("Account is disabled");
        }

        Patient patient = patientRepository.findByUserId(user.getId()).orElseGet(() -> {
            Patient p = new Patient();
            p.setUser(user);
            p.setPhone(phone);
            return patientRepository.save(p);
        });

        auditService.log(user.getId(), Role.PATIENT.name(), "PATIENT_LOGIN", patient.getId(), null, ip, "OTP verified");
        return issueSession(user, patient.getName() != null ? patient.getName() : phone, patient.getConsentGivenAt() != null);
    }

    @Transactional
    public Doctor registerDoctor(DoctorRegisterRequest req, String ip) {
        if (!PasswordPolicyValidator.isValid(req.password())) {
            throw new BadRequestException("Password must be at least 10 characters with uppercase, lowercase, digit, and special character");
        }
        if (userRepository.existsByEmailIgnoreCase(req.email())) {
            throw new BadRequestException("Email is already registered");
        }
        if (doctorRepository.existsByRegistrationNumber(req.registrationNumber().trim())) {
            throw new BadRequestException("Medical registration number is already registered");
        }
        Hospital hospital = hospitalRepository.findById(req.hospitalId())
                .orElseThrow(() -> new ResourceNotFoundException("Hospital not found"));

        User user = new User();
        user.setEmail(req.email().trim().toLowerCase());
        user.setPasswordHash(passwordEncoder.encode(req.password()));
        user.setRole(Role.DOCTOR);
        user.setHospitalId(hospital.getId());
        user.setEnabled(false);
        user = userRepository.save(user);

        Doctor doctor = new Doctor();
        doctor.setUser(user);
        doctor.setHospital(hospital);
        doctor.setName(req.name().trim());
        doctor.setDepartment(req.department().trim());
        doctor.setRegistrationNumber(req.registrationNumber().trim());
        doctor.setCertificateUrl(req.certificateUrl());
        doctor.setStatus(DoctorStatus.PENDING);
        doctor.setAvgConsultMinutes(8);
        doctor.setSchedule(Map.of("days", java.util.List.of("Mon", "Tue", "Wed", "Thu", "Fri"), "slots", "09:00-14:00"));
        doctor = doctorRepository.save(doctor);

        auditService.log(user.getId(), Role.DOCTOR.name(), "DOCTOR_REGISTERED", null, null, ip, "Status PENDING");
        return doctor;
    }

    public String doctorLoginStep1(StaffLoginRequest req, String ip) {
        rateLimiterService.checkFailClosed("rl:doc-login:ip:" + ip, 5, Duration.ofMinutes(15));
        String email = req.email().trim().toLowerCase();

        User user = userRepository.findByEmailIgnoreCase(email).orElse(null);
        if (user == null || user.getRole() != Role.DOCTOR || !user.isEnabled()
                || !passwordEncoder.matches(req.password(), user.getPasswordHash())) {
            auditService.log(null, "DOCTOR", "DOCTOR_LOGIN_FAILED", null, null, ip, "Invalid credentials or unapproved");
            throw new UnauthorizedException("Invalid credentials or doctor account not active");
        }

        Doctor doctor = doctorRepository.findByUserId(user.getId())
                .orElseThrow(() -> new UnauthorizedException("Doctor profile not found"));
        if (doctor.getStatus() != DoctorStatus.ACTIVE) {
            throw new UnauthorizedException("Doctor account is " + doctor.getStatus().name());
        }

        String otp = otpService.issueOtp("doctor:" + email);
        emailService.sendSimpleEmail(email, "QueueLess Doctor 2FA Code",
                "Your 6-digit QueueLess sign-in code is: " + otp + "\nValid for 5 minutes.");
        auditService.log(user.getId(), Role.DOCTOR.name(), "DOCTOR_2FA_SENT", null, null, ip, "2FA OTP emailed");
        return otp;
    }

    @Transactional
    public IssuedSession verifyDoctorOtp(DoctorVerifyOtpRequest req, String ip) {
        String email = req.email().trim().toLowerCase();
        boolean ok = otpService.verifyOtp("doctor:" + email, req.otp());
        if (!ok) {
            auditService.log(null, "DOCTOR", "DOCTOR_2FA_FAILED", null, null, ip, "Invalid 2FA OTP");
            throw new UnauthorizedException("Invalid or expired OTP");
        }

        User user = userRepository.findByEmailIgnoreCase(email)
                .orElseThrow(() -> new UnauthorizedException("Account not found"));
        if (!user.isEnabled() || user.getRole() != Role.DOCTOR) {
            throw new UnauthorizedException("Account disabled");
        }
        Doctor doctor = doctorRepository.findByUserId(user.getId())
                .orElseThrow(() -> new UnauthorizedException("Doctor profile missing"));
        if (doctor.getStatus() != DoctorStatus.ACTIVE) {
            throw new UnauthorizedException("Doctor account is " + doctor.getStatus().name());
        }

        auditService.log(user.getId(), Role.DOCTOR.name(), "DOCTOR_LOGIN", null, null, ip, "2FA verified");
        return issueSession(user, doctor.getName(), true);
    }

    @Transactional
    public IssuedSession adminLogin(StaffLoginRequest req, String ip) {
        rateLimiterService.checkFailClosed("rl:admin-login:ip:" + ip, 5, Duration.ofMinutes(15));
        String email = req.email().trim().toLowerCase();

        User user = userRepository.findByEmailIgnoreCase(email).orElse(null);
        if (user == null || (user.getRole() != Role.HOSPITAL_ADMIN && user.getRole() != Role.SUPER_ADMIN)
                || !user.isEnabled() || !passwordEncoder.matches(req.password(), user.getPasswordHash())) {
            auditService.log(null, "ADMIN", "ADMIN_LOGIN_FAILED", null, null, ip, "Invalid credentials");
            throw new UnauthorizedException("Invalid administrator credentials");
        }

        auditService.log(user.getId(), user.getRole().name(), "ADMIN_LOGIN", null, null, ip, "Admin signed in");
        return issueSession(user, email, true);
    }

    @Transactional(noRollbackFor = UnauthorizedException.class)
    public IssuedSession refreshSession(String rawRefreshToken, String ip) {
        if (rawRefreshToken == null || rawRefreshToken.isBlank()) {
            throw new UnauthorizedException("Missing refresh token");
        }
        String hash = HashUtil.sha256Hex(rawRefreshToken);
        RefreshToken existing = refreshTokenRepository.findByTokenHash(hash)
                .orElseThrow(() -> new UnauthorizedException("Invalid refresh token"));

        User user = existing.getUser();
        if (existing.isRevoked()) {
            // Reuse of a revoked token: revoke all tokens for this user immediately
            refreshTokenRepository.revokeAllByUserId(user.getId());
            auditService.log(user.getId(), user.getRole().name(), "REFRESH_TOKEN_REUSE", null, null, ip,
                    "Revoked all user sessions on token reuse");
            throw new UnauthorizedException("Refresh token reuse detected. Please log in again.");
        }

        if (existing.getExpiresAt().isBefore(Instant.now())) {
            existing.setRevoked(true);
            refreshTokenRepository.save(existing);
            throw new UnauthorizedException("Refresh token expired");
        }

        if (!user.isEnabled()) {
            throw new UnauthorizedException("Account disabled");
        }
        if (user.getRole() == Role.DOCTOR) {
            Doctor doc = doctorRepository.findByUserId(user.getId()).orElse(null);
            if (doc == null || doc.getStatus() != DoctorStatus.ACTIVE) {
                throw new UnauthorizedException("Doctor account is not active");
            }
        }

        existing.setRevoked(true);
        refreshTokenRepository.save(existing);

        String displayName = resolveDisplayName(user);
        boolean consentGiven = resolveConsentGiven(user);
        return issueSession(user, displayName, consentGiven);
    }

    @Transactional
    public void logout(UserPrincipal principal, String ip) {
        if (principal != null) {
            refreshTokenRepository.revokeAllByUserId(principal.getId());
            auditService.log(principal.getId(), principal.getRole().name(), "LOGOUT", null, null, ip, "All refresh tokens revoked");
        }
    }

    public MeResponse me(UserPrincipal principal) {
        User user = userRepository.findById(principal.getId())
                .orElseThrow(() -> new UnauthorizedException("User not found"));
        return new MeResponse(
                user.getId(),
                user.getRole().name(),
                user.getHospitalId(),
                user.getEmail(),
                user.getPhone(),
                resolveDisplayName(user),
                resolveConsentGiven(user)
        );
    }

    private IssuedSession issueSession(User user, String displayName, boolean consentGiven) {
        String accessToken = jwtService.generateAccessToken(user);
        String rawRefresh = HashUtil.randomTokenBase64Url(32);

        RefreshToken rt = new RefreshToken();
        rt.setUser(user);
        rt.setTokenHash(HashUtil.sha256Hex(rawRefresh));
        rt.setExpiresAt(Instant.now().plus(refreshExpDays, ChronoUnit.DAYS));
        rt.setRevoked(false);
        refreshTokenRepository.save(rt);

        AuthTokenResponse resp = new AuthTokenResponse(
                accessToken,
                jwtService.getAccessExpSeconds(),
                user.getId(),
                user.getRole().name(),
                user.getHospitalId(),
                displayName,
                consentGiven
        );
        return new IssuedSession(resp, rawRefresh);
    }

    private String resolveDisplayName(User user) {
        if (user.getRole() == Role.PATIENT) {
            return patientRepository.findByUserId(user.getId())
                    .map(p -> p.getName() != null ? p.getName() : p.getPhone())
                    .orElse(user.getPhone());
        }
        if (user.getRole() == Role.DOCTOR) {
            return doctorRepository.findByUserId(user.getId())
                    .map(Doctor::getName)
                    .orElse(user.getEmail());
        }
        return user.getEmail();
    }

    private boolean resolveConsentGiven(User user) {
        if (user.getRole() != Role.PATIENT) {
            return true;
        }
        return patientRepository.findByUserId(user.getId())
                .map(p -> p.getConsentGivenAt() != null)
                .orElse(false);
    }

    private String normalizePhone(String phone) {
        String cleaned = phone.trim().replaceAll("\\s+", "");
        if (!cleaned.startsWith("+") && cleaned.length() == 10) {
            return "+91" + cleaned;
        }
        return cleaned;
    }
}
