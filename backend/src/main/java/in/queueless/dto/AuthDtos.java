package in.queueless.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

public final class AuthDtos {

    private AuthDtos() {}

    public record SendOtpRequest(
            @NotBlank(message = "Phone number is required")
            @Pattern(regexp = "^\\+?[0-9]{10,15}$", message = "Phone must be 10 to 15 digits")
            String phone
    ) {}

    public record VerifyPatientOtpRequest(
            @NotBlank(message = "Phone number is required")
            @Pattern(regexp = "^\\+?[0-9]{10,15}$", message = "Phone must be 10 to 15 digits")
            String phone,
            @NotBlank(message = "OTP is required")
            @Pattern(regexp = "^\\d{6}$", message = "OTP must be 6 digits")
            String otp
    ) {}

    public record DoctorRegisterRequest(
            @NotBlank(message = "Name is required") String name,
            @NotBlank(message = "Email is required") @Email(message = "Valid email is required") String email,
            @NotBlank(message = "Password is required") String password,
            @NotNull(message = "Hospital ID is required") Long hospitalId,
            @NotBlank(message = "Department is required") String department,
            @NotBlank(message = "Medical registration number is required") String registrationNumber,
            String certificateUrl
    ) {}

    public record StaffLoginRequest(
            @NotBlank(message = "Email is required") @Email(message = "Valid email is required") String email,
            @NotBlank(message = "Password is required") String password
    ) {}

    public record DoctorVerifyOtpRequest(
            @NotBlank(message = "Email is required") @Email(message = "Valid email is required") String email,
            @NotBlank(message = "OTP is required") @Pattern(regexp = "^\\d{6}$", message = "OTP must be 6 digits") String otp
    ) {}

    public record GenericMessageResponse(
            String message,
            boolean otpRequired
    ) {}

    public record AuthTokenResponse(
            String accessToken,
            long expiresInSeconds,
            Long userId,
            String role,
            Long hospitalId,
            String displayName,
            boolean consentGiven
    ) {}

    public record MeResponse(
            Long userId,
            String role,
            Long hospitalId,
            String email,
            String phone,
            String displayName,
            boolean consentGiven
    ) {}
}
