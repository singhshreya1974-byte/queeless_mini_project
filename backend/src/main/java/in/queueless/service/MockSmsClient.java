package in.queueless.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

@Service
@ConditionalOnProperty(name = "app.sms.provider", havingValue = "mock", matchIfMissing = true)
public class MockSmsClient implements SmsClient {

    private static final Logger log = LoggerFactory.getLogger(MockSmsClient.class);

    @Override
    public void sendSms(String phone, String message) {
        String masked = (phone != null && phone.length() >= 4)
                ? "***" + phone.substring(phone.length() - 4)
                : "***";
        log.info("[SMS-MOCK] Dispatched verification SMS to {}", masked);
    }
}
