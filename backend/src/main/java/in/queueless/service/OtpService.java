package in.queueless.service;

import in.queueless.exception.BadRequestException;
import in.queueless.exception.TooManyRequestsException;
import in.queueless.util.HashUtil;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.time.Duration;

@Service
public class OtpService {

    private static final Duration OTP_TTL = Duration.ofMinutes(5);
    private static final Duration VERIFY_WINDOW = Duration.ofMinutes(10);
    private static final int MAX_VERIFY_ATTEMPTS = 5;

    private final StringRedisTemplate redisTemplate;
    private final RateLimiterService rateLimiterService;

    public OtpService(StringRedisTemplate redisTemplate, RateLimiterService rateLimiterService) {
        this.redisTemplate = redisTemplate;
        this.rateLimiterService = rateLimiterService;
    }

    public String issueOtp(String scopeKey) {
        String otp = HashUtil.generateSixDigitOtp();
        String hashed = HashUtil.sha256Hex(otp);
        try {
            redisTemplate.opsForValue().set("otp:code:" + scopeKey, hashed, OTP_TTL);
        } catch (DataAccessException ex) {
            throw new TooManyRequestsException(60, "OTP store unavailable; please try again shortly.");
        }
        return otp;
    }

    public boolean verifyOtp(String scopeKey, String submittedOtp) {
        if (submittedOtp == null || !submittedOtp.matches("\\d{6}")) {
            throw new BadRequestException("Invalid OTP format");
        }
        String attemptsKey = "rl:otp-verify:" + scopeKey;
        rateLimiterService.checkFailClosed(attemptsKey, MAX_VERIFY_ATTEMPTS, VERIFY_WINDOW);

        String codeKey = "otp:code:" + scopeKey;
        String storedHash;
        try {
            storedHash = redisTemplate.opsForValue().get(codeKey);
        } catch (DataAccessException ex) {
            throw new TooManyRequestsException(60, "OTP verification unavailable; please try again shortly.");
        }

        if (storedHash == null) {
            return false;
        }
        String submittedHash = HashUtil.sha256Hex(submittedOtp);
        if (HashUtil.constantTimeEquals(storedHash, submittedHash)) {
            try {
                redisTemplate.delete(codeKey);
            } catch (DataAccessException ignored) {
                // Best effort delete after verification
            }
            rateLimiterService.reset(attemptsKey);
            return true;
        }
        return false;
    }
}
