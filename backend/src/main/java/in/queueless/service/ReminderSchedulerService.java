package in.queueless.service;

import in.queueless.entity.Reminder;
import in.queueless.entity.Visit;
import in.queueless.entity.VisitStatus;
import in.queueless.repository.ReminderRepository;
import in.queueless.repository.VisitRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

@Service
public class ReminderSchedulerService {

    private final ReminderRepository reminderRepository;
    private final VisitRepository visitRepository;
    private final EmailService emailService;
    private final QueueService queueService;
    private final int noShowWindowMinutes;

    public ReminderSchedulerService(
            ReminderRepository reminderRepository,
            VisitRepository visitRepository,
            EmailService emailService,
            QueueService queueService,
            @Value("${app.queue.no-show-window-minutes:25}") int noShowWindowMinutes) {
        this.reminderRepository = reminderRepository;
        this.visitRepository = visitRepository;
        this.emailService = emailService;
        this.queueService = queueService;
        this.noShowWindowMinutes = noShowWindowMinutes;
    }

    @Scheduled(fixedDelay = 60000)
    @Transactional
    public void dispatchDueReminders() {
        List<Reminder> due = reminderRepository.findBySentFalseAndSendAtBefore(Instant.now());
        for (Reminder r : due) {
            String email = r.getPatient().getEmail();
            if (email != null && !email.isBlank()) {
                emailService.sendSimpleEmail(
                        email,
                        "QueueLess Care Reminder: " + r.getType().replace('_', ' '),
                        r.getMessage()
                );
            }
            r.setSent(true);
            reminderRepository.save(r);
        }
    }

    @Scheduled(fixedDelay = 120000)
    @Transactional
    public void markExpiredNoShows() {
        Instant cutoff = Instant.now().minus(Math.max(15, noShowWindowMinutes), ChronoUnit.MINUTES);
        List<Visit> expired = visitRepository.findByStatusAndCreatedAtBefore(VisitStatus.BOOKED, cutoff);
        if (expired.isEmpty()) return;

        Set<Long> affectedDoctors = new HashSet<>();
        for (Visit v : expired) {
            if (!v.isRedFlag()) {
                v.setStatus(VisitStatus.NO_SHOW);
                visitRepository.save(v);
                affectedDoctors.add(v.getDoctor().getId());
            }
        }
        for (Long docId : affectedDoctors) {
            queueService.broadcastDoctorQueue(docId);
        }
    }
}
