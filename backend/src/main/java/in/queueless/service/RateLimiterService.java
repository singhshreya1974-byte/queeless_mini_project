package in.queueless.service;

import in.queueless.exception.TooManyRequestsException;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.concurrent.TimeUnit;

@Service
public class RateLimiterService {

    private final StringRedisTemplate redisTemplate;

    public RateLimiterService(StringRedisTemplate redisTemplate) {
        this.redisTemplate = redisTemplate;
    }

    public void check(String key, int limit, Duration window) {
        check(key, limit, window, false);
    }

    public void checkFailClosed(String key, int limit, Duration window) {
        check(key, limit, window, true);
    }

    public void check(String key, int limit, Duration window, boolean failClosed) {
        try {
            Long count = redisTemplate.opsForValue().increment(key);
            if (count == null) {
                if (failClosed) {
                    throw new TooManyRequestsException(60, "Security verification temporarily unavailable. Please retry.");
                }
                return;
            }
            if (count == 1L) {
                redisTemplate.expire(key, window);
            } else {
                Long ttl = redisTemplate.getExpire(key, TimeUnit.SECONDS);
                if (ttl == null || ttl == -1L) {
                    redisTemplate.expire(key, window);
                    ttl = window.toSeconds();
                }
                if (count > limit) {
                    long retryAfter = (ttl != null && ttl > 0) ? ttl : window.toSeconds();
                    throw new TooManyRequestsException(retryAfter, "Too many requests. Please try again later.");
                }
                return;
            }
            if (count > limit) {
                throw new TooManyRequestsException(window.toSeconds(), "Too many requests. Please try again later.");
            }
        } catch (TooManyRequestsException ex) {
            throw ex;
        } catch (DataAccessException | IllegalStateException ex) {
            if (failClosed) {
                throw new TooManyRequestsException(60, "Rate limit backend unavailable; request blocked for safety.");
            }
        }
    }

    public void reset(String key) {
        try {
            redisTemplate.delete(key);
        } catch (DataAccessException ignored) {
            // Safe to ignore reset failure if Redis recovers
        }
    }
}
