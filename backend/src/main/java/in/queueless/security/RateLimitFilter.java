package in.queueless.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import in.queueless.exception.ApiErrorResponse;
import in.queueless.exception.TooManyRequestsException;
import in.queueless.service.AuditService;
import in.queueless.service.RateLimiterService;
import in.queueless.util.IpUtil;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.time.Duration;

public class RateLimitFilter extends OncePerRequestFilter {

    private static final int GENERAL_LIMIT_PER_MIN = 100;
    private static final Duration WINDOW = Duration.ofMinutes(1);

    private final RateLimiterService rateLimiterService;
    private final AuditService auditService;
    private final ObjectMapper objectMapper;
    private final boolean trustedProxy;

    public RateLimitFilter(
            RateLimiterService rateLimiterService,
            AuditService auditService,
            ObjectMapper objectMapper,
            boolean trustedProxy) {
        this.rateLimiterService = rateLimiterService;
        this.auditService = auditService;
        this.objectMapper = objectMapper;
        this.trustedProxy = trustedProxy;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {
        String ip = IpUtil.resolveClientIp(request, trustedProxy);
        String key = "rl:api:ip:" + ip;

        try {
            rateLimiterService.check(key, GENERAL_LIMIT_PER_MIN, WINDOW);
            filterChain.doFilter(request, response);
        } catch (TooManyRequestsException ex) {
            auditService.log(null, "ANONYMOUS", "RATE_LIMIT_429", null, null, ip,
                    "General API rate limit exceeded on " + request.getRequestURI());
            response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
            response.setHeader(HttpHeaders.RETRY_AFTER, String.valueOf(ex.getRetryAfterSeconds()));
            response.setContentType(MediaType.APPLICATION_JSON_VALUE);
            objectMapper.writeValue(response.getOutputStream(),
                    ApiErrorResponse.of("TOO_MANY_REQUESTS", ex.getMessage()));
        }
    }
}
