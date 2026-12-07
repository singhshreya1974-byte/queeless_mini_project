package in.queueless.service;

import in.queueless.dto.ClinicalDtos.QueueEntryDto;
import in.queueless.dto.ClinicalDtos.QueuePositionDto;
import in.queueless.entity.*;
import in.queueless.repository.DoctorRepository;
import in.queueless.repository.InterviewRepository;
import in.queueless.repository.VisitRepository;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.Period;
import java.time.temporal.ChronoUnit;
import java.util.*;

@Service
public class QueueService {

    public static final List<VisitStatus> ACTIVE_QUEUE_STATUSES = List.of(
            VisitStatus.BOOKED, VisitStatus.CHECKED_IN, VisitStatus.IN_CONSULT
    );

    private final VisitRepository visitRepository;
    private final DoctorRepository doctorRepository;
    private final InterviewRepository interviewRepository;
    private final SimpMessagingTemplate messagingTemplate;

    public QueueService(
            VisitRepository visitRepository,
            DoctorRepository doctorRepository,
            InterviewRepository interviewRepository,
            SimpMessagingTemplate messagingTemplate) {
        this.visitRepository = visitRepository;
        this.doctorRepository = doctorRepository;
        this.interviewRepository = interviewRepository;
        this.messagingTemplate = messagingTemplate;
    }

    public List<Visit> getOrderedActiveQueue(Long doctorId) {
        List<Visit> active = visitRepository.findByDoctorIdAndStatusInOrderByPriorityDescTokenNoAsc(
                doctorId, ACTIVE_QUEUE_STATUSES);
        return active.stream()
                .sorted(Comparator
                        .comparingInt((Visit v) -> v.getStatus() == VisitStatus.IN_CONSULT ? 0 : 1)
                        .thenComparingInt(v -> v.getPriority() == VisitPriority.EMERGENCY ? 0 : 1)
                        .thenComparingInt(Visit::getTokenNo))
                .toList();
    }

    public int calculateWaitMinutes(int patientsAhead, int avgConsultMinutes) {
        return Math.max(0, patientsAhead) * Math.max(1, avgConsultMinutes);
    }

    public QueuePositionDto getPatientPosition(Visit visit) {
        List<Visit> queue = getOrderedActiveQueue(visit.getDoctor().getId());
        int idx = -1;
        for (int i = 0; i < queue.size(); i++) {
            if (queue.get(i).getId().equals(visit.getId())) {
                idx = i;
                break;
            }
        }
        int position = idx >= 0 ? idx + 1 : 0;
        int ahead = idx >= 0 ? idx : 0;
        int waitMins = (visit.getStatus() == VisitStatus.IN_CONSULT || visit.getStatus() == VisitStatus.DONE)
                ? 0
                : calculateWaitMinutes(ahead, visit.getDoctor().getAvgConsultMinutes());
        boolean leaveNow = visit.getStatus() == VisitStatus.BOOKED && (position > 0 && (position <= 2 || waitMins <= 15));

        return new QueuePositionDto(
                visit.getId(),
                visit.getTokenNo(),
                visit.getStatus().name(),
                visit.getPriority().name(),
                visit.isRedFlag(),
                visit.getRedFlagReason(),
                position,
                waitMins,
                leaveNow,
                visit.getDoctor().getName(),
                visit.getDoctor().getDepartment(),
                visit.getHospital().getName(),
                visit.getHospital().getEmergencyContact(),
                visit.getCreatedAt()
        );
    }

    public List<QueueEntryDto> getDoctorQueueEntries(Long doctorId) {
        List<Visit> ordered = getOrderedActiveQueue(doctorId);
        List<QueueEntryDto> result = new ArrayList<>();
        for (int i = 0; i < ordered.size(); i++) {
            Visit v = ordered.get(i);
            int wait = v.getStatus() == VisitStatus.IN_CONSULT ? 0
                    : calculateWaitMinutes(i, v.getDoctor().getAvgConsultMinutes());
            result.add(toQueueEntryDto(v, wait));
        }
        return result;
    }

    public QueueEntryDto toQueueEntryDto(Visit v, int waitMinutes) {
        Patient p = v.getPatient();
        Integer age = p.getDob() != null ? Period.between(p.getDob(), LocalDate.now()).getYears() : null;
        Interview iv = interviewRepository.findByVisitId(v.getId()).orElse(null);

        return new QueueEntryDto(
                v.getId(),
                p.getId(),
                p.getName() != null ? p.getName() : p.getPhone(),
                p.getPhone(),
                p.getGender(),
                age,
                p.getAllergies(),
                p.getChronicConditions(),
                v.getTokenNo(),
                v.getStatus().name(),
                v.getPriority().name(),
                v.isRedFlag(),
                v.getRedFlagReason(),
                waitMinutes,
                iv != null ? iv.getAiSummary() : null,
                iv != null ? iv.getSummaryEdited() : null,
                iv != null ? iv.getSuggestedTests() : List.of(),
                iv != null ? iv.getStructuredJson() : Map.of(),
                iv != null ? iv.getTranscript() : List.of(),
                v.getConsultationNotes(),
                v.getCreatedAt(),
                v.getStartedAt(),
                v.getEndedAt()
        );
    }

    @Transactional
    public void updateRollingAverageOnDone(Visit visit) {
        if (visit.getStartedAt() != null && visit.getEndedAt() != null) {
            long mins = ChronoUnit.MINUTES.between(visit.getStartedAt(), visit.getEndedAt());
            int clamped = (int) Math.max(3, Math.min(45, mins));
            Doctor doc = visit.getDoctor();
            int current = doc.getAvgConsultMinutes() != null ? doc.getAvgConsultMinutes() : 8;
            int updated = (int) Math.max(3, Math.round(current * 0.7 + clamped * 0.3));
            doc.setAvgConsultMinutes(updated);
            doctorRepository.save(doc);
        }
    }

    public void broadcastDoctorQueue(Long doctorId) {
        List<QueueEntryDto> entries = getDoctorQueueEntries(doctorId);
        messagingTemplate.convertAndSend("/topic/doctor/" + doctorId + "/queue", entries);

        List<Visit> ordered = getOrderedActiveQueue(doctorId);
        for (Visit v : ordered) {
            QueuePositionDto pos = getPatientPosition(v);
            messagingTemplate.convertAndSend("/topic/patient/" + v.getPatient().getId() + "/queue", pos);
        }
    }

    public void pushRedAlert(Visit visit) {
        Map<String, Object> alert = new LinkedHashMap<>();
        alert.put("visitId", visit.getId());
        alert.put("tokenNo", visit.getTokenNo());
        alert.put("patientId", visit.getPatient().getId());
        alert.put("patientName", visit.getPatient().getName() != null ? visit.getPatient().getName() : visit.getPatient().getPhone());
        alert.put("doctorId", visit.getDoctor().getId());
        alert.put("doctorName", visit.getDoctor().getName());
        alert.put("department", visit.getDoctor().getDepartment());
        alert.put("hospitalId", visit.getHospital().getId());
        alert.put("reason", visit.getRedFlagReason());
        alert.put("emergencyContact", visit.getHospital().getEmergencyContact());
        alert.put("timestamp", Instant.now().toString());

        messagingTemplate.convertAndSend("/topic/doctor/" + visit.getDoctor().getId() + "/alerts", alert);
        messagingTemplate.convertAndSend("/topic/hospital/" + visit.getHospital().getId() + "/alerts", alert);
    }
}
