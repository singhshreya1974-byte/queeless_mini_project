package in.queueless;

import com.fasterxml.jackson.databind.ObjectMapper;
import in.queueless.entity.Doctor;
import in.queueless.entity.Visit;
import in.queueless.entity.VisitPriority;
import in.queueless.entity.VisitStatus;
import in.queueless.repository.DoctorRepository;
import in.queueless.repository.InterviewRepository;
import in.queueless.repository.VisitRepository;
import in.queueless.service.LlmService;
import in.queueless.service.QueueService;
import in.queueless.service.RedFlagEngine;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.messaging.simp.SimpMessagingTemplate;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class QueueAndLlmParsingTest {

    @Mock VisitRepository visitRepository;
    @Mock DoctorRepository doctorRepository;
    @Mock InterviewRepository interviewRepository;
    @Mock SimpMessagingTemplate messagingTemplate;

    @Test
    void waitTimeCalculationAndEmergencyPriorityOrdering() {
        QueueService queueService = new QueueService(visitRepository, doctorRepository, interviewRepository, messagingTemplate);

        assertEquals(24, queueService.calculateWaitMinutes(3, 8));
        assertEquals(0, queueService.calculateWaitMinutes(0, 10));

        Doctor doc = new Doctor();
        doc.setId(1L);
        doc.setAvgConsultMinutes(10);

        Visit normal1 = new Visit();
        normal1.setId(10L);
        normal1.setDoctor(doc);
        normal1.setTokenNo(1);
        normal1.setPriority(VisitPriority.NORMAL);
        normal1.setStatus(VisitStatus.BOOKED);

        Visit emergency2 = new Visit();
        emergency2.setId(20L);
        emergency2.setDoctor(doc);
        emergency2.setTokenNo(2);
        emergency2.setPriority(VisitPriority.EMERGENCY);
        emergency2.setStatus(VisitStatus.BOOKED);

        when(visitRepository.findByDoctorIdAndStatusInOrderByPriorityDescTokenNoAsc(eq(1L), any()))
                .thenReturn(List.of(normal1, emergency2));

        List<Visit> ordered = queueService.getOrderedActiveQueue(1L);
        assertEquals(20L, ordered.get(0).getId());
        assertEquals(10L, ordered.get(1).getId());
    }

    @Test
    void llmServiceStripsCodeFencesAndParsesTurnJsonSafely() throws Exception {
        LlmService llm = new LlmService(new ObjectMapper(), new RedFlagEngine(), "", "claude-3-5-sonnet-latest", true, 800);
        String wrappedJson = """
                ```json
                {
                  "next_question": "When did the fever start?",
                  "quick_replies": ["Today", "2 days ago"],
                  "collected": {"chief_complaint": "fever", "onset": "2 days"},
                  "red_flag": false,
                  "red_flag_reason": null,
                  "interview_complete": false
                }
                ```
                """;
        LlmService.InterviewTurnOutput parsed = llm.parseTurnJson(wrappedJson);
        assertEquals("When did the fever start?", parsed.nextQuestion());
        assertEquals(2, parsed.quickReplies().size());
        assertFalse(parsed.redFlag());
    }

    @Test
    void llmServiceThrowsOnInvalidJson() {
        LlmService llm = new LlmService(new ObjectMapper(), new RedFlagEngine(), "", "claude-3-5-sonnet-latest", true, 800);
        assertThrows(Exception.class, () -> llm.parseTurnJson("not valid json {"));
    }
}
