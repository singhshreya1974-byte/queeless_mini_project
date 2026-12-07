package in.queueless;

import in.queueless.exception.TooManyRequestsException;
import in.queueless.service.RateLimiterService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.QueryTimeoutException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

import java.time.Duration;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class RateLimiterServiceTest {

    @Mock
    private StringRedisTemplate redisTemplate;

    @Mock
    private ValueOperations<String, String> valueOps;

    private RateLimiterService service;

    @BeforeEach
    void setUp() {
        lenient().when(redisTemplate.opsForValue()).thenReturn(valueOps);
        service = new RateLimiterService(redisTemplate);
    }

    @Test
    void setsExpireOnFirstIncrement() {
        when(valueOps.increment("k1")).thenReturn(1L);
        assertDoesNotThrow(() -> service.check("k1", 3, Duration.ofMinutes(10)));
        verify(redisTemplate).expire("k1", Duration.ofMinutes(10));
    }

    @Test
    void repairsMissingTtlAndThrows429WhenLimitExceeded() {
        when(valueOps.increment("k2")).thenReturn(4L);
        when(redisTemplate.getExpire("k2", TimeUnit.SECONDS)).thenReturn(-1L);

        TooManyRequestsException ex = assertThrows(TooManyRequestsException.class,
                () -> service.check("k2", 3, Duration.ofMinutes(5)));
        assertEquals(300L, ex.getRetryAfterSeconds());
        verify(redisTemplate).expire("k2", Duration.ofMinutes(5));
    }

    @Test
    void resetDeletesKey() {
        service.reset("k1");
        verify(redisTemplate).delete("k1");
    }

    @Test
    void failsClosedWhenRedisIsDownOnSecurityChecks() {
        when(valueOps.increment("otp-key")).thenThrow(new QueryTimeoutException("Redis down"));
        assertThrows(TooManyRequestsException.class,
                () -> service.checkFailClosed("otp-key", 5, Duration.ofMinutes(10)));
    }

    @Test
    void failsOpenWhenGeneralApiCheckAndRedisIsDown() {
        when(valueOps.increment("api-key")).thenThrow(new QueryTimeoutException("Redis down"));
        assertDoesNotThrow(() -> service.check("api-key", 100, Duration.ofMinutes(1)));
    }
}
