package in.queueless.repository;

import in.queueless.entity.Reminder;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;

public interface ReminderRepository extends JpaRepository<Reminder, Long> {
    List<Reminder> findBySentFalseAndSendAtBefore(Instant now);
    List<Reminder> findByPatientIdOrderBySendAtDesc(Long patientId);
}
