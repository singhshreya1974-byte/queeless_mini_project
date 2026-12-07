package in.queueless.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

import java.util.Map;

@Service
@ConditionalOnProperty(name = "app.sms.provider", havingValue = "msg91")
public class Msg91SmsClient implements SmsClient {

    private static final Logger log = LoggerFactory.getLogger(Msg91SmsClient.class);

    private final String authKey;
    private final String templateId;
    private final RestClient restClient;

    public Msg91SmsClient(
            @Value("${app.sms.msg91-auth-key:}") String authKey,
            @Value("${app.sms.msg91-template-id:}") String templateId) {
        this.authKey = authKey;
        this.templateId = templateId;
        this.restClient = RestClient.builder().baseUrl("https://control.msg91.com").build();
    }

    @Override
    public void sendSms(String phone, String message) {
        if (authKey.isBlank() || templateId.isBlank()) {
            log.warn("MSG91 credentials missing; SMS not sent");
            return;
        }
        restClient.post()
                .uri("/api/v5/flow/")
                .header("authkey", authKey)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "template_id", templateId,
                        "recipients", java.util.List.of(Map.of("mobiles", phone.replace("+", ""), "var1", message))
                ))
                .retrieve()
                .toBodilessEntity();
    }
}
