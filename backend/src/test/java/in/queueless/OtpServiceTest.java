package in.queueless;

import in.queueless.service.OtpService;
import in.queueless.service.RateLimiterService;
import in.queueless.util.HashUtil;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

import java.time.Duration;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class OtpServiceTest {

    @Mock
    private StringRedisTemplate redisTemplate;

    @Mock
    private ValueOperations<String, String> valueOps;

    @Mock
    private RateLimiterService rateLimiterService;

    private OtpService otpService;

    @BeforeEach
    void setUp() {
        lenient().when(redisTemplate.opsForValue()).thenReturn(valueOps);
        otpService = new OtpService(redisTemplate, rateLimiterService);
    }

    @Test
    void issueOtpStoresHashedSixDigitCodeWithFiveMinuteTtl() {
        String otp = otpService.issueOtp("patient:+919876543210");
        assertTrue(otp.matches("\\d{6}"));
        verify(valueOps).set(eq("otp:code:patient:+919876543210"), eq(HashUtil.sha256Hex(otp)), eq(Duration.ofMinutes(5)));
    }

    @Test
    void verifyOtpSucceedsAndResetsAttemptsAndDeletesCode() {
        String otp = "123456";
        when(valueOps.get("otp:code:patient:+919876543210")).thenReturn(HashUtil.sha256Hex(otp));

        boolean ok = otpService.verifyOtp("patient:+919876543210", otp);
        assertTrue(ok);
        verify(redisTemplate).delete("otp:code:patient:+919876543210");
        verify(rateLimiterService).reset("rl:otp-verify:patient:+919876543210");
    }

    @Test
    void verifyOtpFailsOnWrongCodeWithoutDeleting() {
        when(valueOps.get("otp:code:patient:+919876543210")).thenReturn(HashUtil.sha256Hex("654321"));

        boolean ok = otpService.verifyOtp("patient:+919876543210", "111111");
        assertFalse(ok);
        verify(redisTemplate, never()).delete("otp:code:patient:+919876543210");
        verify(rateLimiterService, never()).reset(any());
    }
}
