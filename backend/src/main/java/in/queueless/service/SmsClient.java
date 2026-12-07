package in.queueless.service;

public interface SmsClient {
    void sendSms(String phone, String message);
}
