package in.queueless.controller;

import in.queueless.dto.AuthDtos.*;
import in.queueless.entity.Doctor;
import in.queueless.security.UserPrincipal;
import in.queueless.service.AuthService;
import in.queueless.util.IpUtil;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.time.Duration;
import java.util.Arrays;
import java.util.Map;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private static final String REFRESH_COOKIE_NAME = "refresh_token";

    private final AuthService authService;
    private final Environment environment;
    private final boolean trustedProxy;
    private final boolean cookieSecure;
    private final long refreshExpDays;

    public AuthController(
            AuthService authService,
            Environment environment,
            @Value("${app.security.trusted-proxy:false}") boolean trustedProxy,
            @Value("${app.security.cookie-secure:false}") boolean cookieSecure,
            @Value("${app.jwt.refresh-exp-days:7}") long refreshExpDays) {
        this.authService = authService;
        this.environment = environment;
        this.trustedProxy = trustedProxy;
        this.cookieSecure = cookieSecure;
        this.refreshExpDays = refreshExpDays;
    }

    @PostMapping("/patient/send-otp")
    public ResponseEntity<GenericMessageResponse> sendPatientOtp(
            @Valid @RequestBody SendOtpRequest req,
            HttpServletRequest request,
            HttpServletResponse response) {
        String ip = IpUtil.resolveClientIp(request, trustedProxy);
        String otp = authService.sendPatientOtp(req.phone(), ip);
        if (environment.acceptsProfiles(Profiles.of("dev"))) {
            response.setHeader("X-Dev-Otp", otp);
        }
        return ResponseEntity.ok(new GenericMessageResponse(
                "If the phone number is valid, a 6-digit verification code has been sent.", true));
    }

    @PostMapping("/patient/verify-otp")
    public ResponseEntity<AuthTokenResponse> verifyPatientOtp(
            @Valid @RequestBody VerifyPatientOtpRequest req,
            HttpServletRequest request,
            HttpServletResponse response) {
        String ip = IpUtil.resolveClientIp(request, trustedProxy);
        AuthService.IssuedSession session = authService.verifyPatientOtp(req.phone(), req.otp(), ip);
        attachRefreshCookie(response, session.rawRefreshToken());
        return ResponseEntity.ok(session.response());
    }

    @PostMapping("/doctor/register")
    public ResponseEntity<Map<String, Object>> registerDoctor(
            @Valid @RequestBody DoctorRegisterRequest req,
            HttpServletRequest request) {
        String ip = IpUtil.resolveClientIp(request, trustedProxy);
        Doctor doctor = authService.registerDoctor(req, ip);
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of(
                "doctorId", doctor.getId(),
                "status", doctor.getStatus().name(),
                "message", "Registration submitted. Pending approval by hospital admin."
        ));
    }

    @PostMapping("/doctor/login")
    public ResponseEntity<GenericMessageResponse> doctorLogin(
            @Valid @RequestBody StaffLoginRequest req,
            HttpServletRequest request,
            HttpServletResponse response) {
        String ip = IpUtil.resolveClientIp(request, trustedProxy);
        String otp = authService.doctorLoginStep1(req, ip);
        if (environment.acceptsProfiles(Profiles.of("dev"))) {
            response.setHeader("X-Dev-Otp", otp);
        }
        return ResponseEntity.ok(new GenericMessageResponse(
                "Password verified. A 6-digit 2FA code has been sent to your email.", true));
    }

    @PostMapping("/doctor/verify-otp")
    public ResponseEntity<AuthTokenResponse> verifyDoctorOtp(
            @Valid @RequestBody DoctorVerifyOtpRequest req,
            HttpServletRequest request,
            HttpServletResponse response) {
        String ip = IpUtil.resolveClientIp(request, trustedProxy);
        AuthService.IssuedSession session = authService.verifyDoctorOtp(req, ip);
        attachRefreshCookie(response, session.rawRefreshToken());
        return ResponseEntity.ok(session.response());
    }

    @PostMapping("/admin/login")
    public ResponseEntity<AuthTokenResponse> adminLogin(
            @Valid @RequestBody StaffLoginRequest req,
            HttpServletRequest request,
            HttpServletResponse response) {
        String ip = IpUtil.resolveClientIp(request, trustedProxy);
        AuthService.IssuedSession session = authService.adminLogin(req, ip);
        attachRefreshCookie(response, session.rawRefreshToken());
        return ResponseEntity.ok(session.response());
    }

    @PostMapping("/refresh")
    public ResponseEntity<AuthTokenResponse> refresh(
            HttpServletRequest request,
            HttpServletResponse response) {
        String ip = IpUtil.resolveClientIp(request, trustedProxy);
        String rawRefresh = extractRefreshCookie(request);
        AuthService.IssuedSession session = authService.refreshSession(rawRefresh, ip);
        attachRefreshCookie(response, session.rawRefreshToken());
        return ResponseEntity.ok(session.response());
    }

    @PostMapping("/logout")
    public ResponseEntity<GenericMessageResponse> logout(
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest request,
            HttpServletResponse response) {
        String ip = IpUtil.resolveClientIp(request, trustedProxy);
        authService.logout(principal, ip);
        clearRefreshCookie(response);
        return ResponseEntity.ok(new GenericMessageResponse("Logged out successfully", false));
    }

    @GetMapping("/me")
    public ResponseEntity<MeResponse> me(@AuthenticationPrincipal UserPrincipal principal) {
        return ResponseEntity.ok(authService.me(principal));
    }

    private void attachRefreshCookie(HttpServletResponse response, String token) {
        ResponseCookie cookie = ResponseCookie.from(REFRESH_COOKIE_NAME, token)
                .httpOnly(true)
                .secure(cookieSecure)
                .sameSite("Lax")
                .path("/api/auth")
                .maxAge(Duration.ofDays(refreshExpDays))
                .build();
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
    }

    private void clearRefreshCookie(HttpServletResponse response) {
        ResponseCookie cookie = ResponseCookie.from(REFRESH_COOKIE_NAME, "")
                .httpOnly(true)
                .secure(cookieSecure)
                .sameSite("Lax")
                .path("/api/auth")
                .maxAge(0)
                .build();
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
    }

    private String extractRefreshCookie(HttpServletRequest request) {
        Cookie[] cookies = request.getCookies();
        if (cookies == null) return null;
        return Arrays.stream(cookies)
                .filter(c -> REFRESH_COOKIE_NAME.equals(c.getName()))
                .map(Cookie::getValue)
                .findFirst()
                .orElse(null);
    }
}
