package in.queueless;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;

import jakarta.mail.internet.MimeMessage;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@TestConfiguration
public class TestSupportConfig {

    @Bean
    @Primary
    public StringRedisTemplate testStringRedisTemplate() {
        Map<String, String> values = new ConcurrentHashMap<>();
        Map<String, AtomicLong> counters = new ConcurrentHashMap<>();
        Map<String, Long> expiries = new ConcurrentHashMap<>();

        StringRedisTemplate template = mock(StringRedisTemplate.class);
        @SuppressWarnings("unchecked")
        ValueOperations<String, String> valueOps = mock(ValueOperations.class);

        when(template.opsForValue()).thenReturn(valueOps);
        when(template.getConnectionFactory()).thenReturn(mock(RedisConnectionFactory.class));

        when(valueOps.increment(anyString())).thenAnswer(inv -> {
            String key = inv.getArgument(0);
            return counters.computeIfAbsent(key, k -> new AtomicLong(0)).incrementAndGet();
        });

        doAnswer(inv -> {
            String key = inv.getArgument(0);
            String val = inv.getArgument(1);
            Duration ttl = inv.getArgument(2);
            values.put(key, val);
            expiries.put(key, System.currentTimeMillis() + ttl.toMillis());
            return null;
        }).when(valueOps).set(anyString(), anyString(), any(Duration.class));

        when(valueOps.get(anyString())).thenAnswer(inv -> {
            String key = inv.getArgument(0);
            Long exp = expiries.get(key);
            if (exp != null && exp < System.currentTimeMillis()) {
                values.remove(key);
                return null;
            }
            return values.get(key);
        });

        when(template.expire(anyString(), any(Duration.class))).thenAnswer(inv -> {
            String key = inv.getArgument(0);
            Duration ttl = inv.getArgument(1);
            expiries.put(key, System.currentTimeMillis() + ttl.toMillis());
            return true;
        });

        when(template.getExpire(anyString(), eq(TimeUnit.SECONDS))).thenAnswer(inv -> {
            String key = inv.getArgument(0);
            Long exp = expiries.get(key);
            if (exp == null) return -1L;
            return Math.max(1L, (exp - System.currentTimeMillis()) / 1000L);
        });

        when(template.delete(anyString())).thenAnswer(inv -> {
            String key = inv.getArgument(0);
            values.remove(key);
            counters.remove(key);
            expiries.remove(key);
            return true;
        });

        return template;
    }

    @Bean
    @Primary
    public JavaMailSender testMailSender() {
        JavaMailSender sender = mock(JavaMailSender.class);
        when(sender.createMimeMessage()).thenAnswer(inv -> new MimeMessage((jakarta.mail.Session) null));
        doNothing().when(sender).send(any(SimpleMailMessage.class));
        doNothing().when(sender).send(any(MimeMessage.class));
        return sender;
    }
}
