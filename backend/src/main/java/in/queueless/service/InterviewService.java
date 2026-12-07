package in.queueless.service;

import in.queueless.entity.*;
import in.queueless.exception.BadRequestException;
import in.queueless.exception.ResourceNotFoundException;
import in.queueless.repository.InterviewRepository;
import in.queueless.repository.ReportRepository;
import in.queueless.repository.VisitRepository;
import in.queueless.security.UserPrincipal;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.util.*;

@Service
public class InterviewService {

    private final VisitRepository visitRepository;
    private final InterviewRepository interviewRepository;
    private final ReportRepository reportRepository;
    private final RateLimiterService rateLimiterService;
    private final LlmService llmService;
    private final QueueService queueService;
    private final AuditService auditService;
    private final int maxTurns;

    public InterviewService(
            VisitRepository visitRepository,
            InterviewRepository interviewRepository,
            ReportRepository reportRepository,
            RateLimiterService rateLimiterService,
            LlmService llmService,
            QueueService queueService,
            AuditService auditService,
            @Value("${app.ai.max-interview-turns:15}") int maxTurns) {
        this.visitRepository = visitRepository;
        this.interviewRepository = interviewRepository;
        this.reportRepository = reportRepository;
        this.rateLimiterService = rateLimiterService;
        this.llmService = llmService;
        this.queueService = queueService;
        this.auditService = auditService;
        this.maxTurns = maxTurns;
    }

    @Transactional
    public Map<String, Object> processMessage(Long visitId, String message, String language, UserPrincipal principal, String ip) {
        rateLimiterService.check("rl:ai-msg:min:" + principal.getId(), 5, Duration.ofMinutes(1));
        rateLimiterService.check("rl:ai-msg:hour:" + principal.getId(), 40, Duration.ofHours(1));

        Visit visit = visitRepository.findById(visitId)
                .orElseThrow(() -> new ResourceNotFoundException("Visit not found"));
        Interview interview = interviewRepository.findByVisitId(visitId)
                .orElseGet(() -> {
                    Interview iv = new Interview();
                    iv.setVisit(visit);
                    iv.setLanguage(language != null ? language : "English");
                    return interviewRepository.save(iv);
                });

        if (language != null && !language.isBlank()) {
            interview.setLanguage(language);
        }

        if (interview.getTurnsCount() >= maxTurns) {
            throw new BadRequestException("Interview turn limit reached. Summary is ready for your doctor.");
        }

        List<Map<String, Object>> transcript = new ArrayList<>(interview.getTranscript());
        transcript.add(Map.of(
                "role", "user",
                "content", message,
                "timestamp", Instant.now().toString()
        ));

        int nextTurnNum = interview.getTurnsCount() + 1;
        List<Report> reports = reportRepository.findByVisitIdOrderByCreatedAtDesc(visitId);
        List<Map<String, Object>> reportValues = new ArrayList<>();
        List<Map<String, Object>> flaggedValues = new ArrayList<>();
        for (Report r : reports) {
            reportValues.addAll(r.getExtractedValues());
            flaggedValues.addAll(r.getFlaggedValues());
        }

        LlmService.InterviewTurnOutput turnOut = llmService.nextInterviewTurn(
                visit.getHospital(),
                visit.getDoctor(),
                visit.getPatient(),
                interview.getLanguage(),
                transcript,
                interview.getStructuredJson(),
                reportValues,
                message,
                nextTurnNum
        );

        transcript.add(Map.of(
                "role", "assistant",
                "content", turnOut.nextQuestion(),
                "timestamp", Instant.now().toString()
        ));

        interview.setTranscript(transcript);
        interview.setStructuredJson(turnOut.collected());
        interview.setTurnsCount(nextTurnNum);

        boolean forceComplete = turnOut.interviewComplete() || nextTurnNum >= maxTurns;
        if (turnOut.redFlag()) {
            visit.setRedFlag(true);
            visit.setRedFlagReason(turnOut.redFlagReason());
            visit.setPriority(VisitPriority.EMERGENCY);
            visitRepository.save(visit);

            auditService.log(principal.getId(), principal.getRole().name(), "RED_FLAG_ALERT",
                    visit.getPatient().getId(), visit.getId(), ip, turnOut.redFlagReason());
            queueService.pushRedAlert(visit);
        }

        if (forceComplete || turnOut.redFlag()) {
            LlmService.SummaryOutput summaryOut = llmService.generateDoctorSummary(
                    visit.getHospital(),
                    visit.getDoctor(),
                    visit.getPatient(),
                    interview.getLanguage(),
                    transcript,
                    turnOut.collected(),
                    flaggedValues
            );
            interview.setAiSummary(summaryOut.onePageSummary());
            interview.setSuggestedTests(summaryOut.suggestedTests());
            Map<String, Object> struct = new HashMap<>(interview.getStructuredJson());
            struct.put("explainable_flags", summaryOut.explainableFlags());
            struct.put("symptom_timeline", summaryOut.symptomTimeline());
            interview.setStructuredJson(struct);
        } else {
            // Keep progressive live summary updated for split-screen doctor preview
            LlmService.SummaryOutput liveDraft = llmService.generateDoctorSummary(
                    visit.getHospital(),
                    visit.getDoctor(),
                    visit.getPatient(),
                    interview.getLanguage(),
                    transcript,
                    turnOut.collected(),
                    flaggedValues
            );
            interview.setAiSummary(liveDraft.onePageSummary());
            interview.setSuggestedTests(liveDraft.suggestedTests());
        }

        interviewRepository.save(interview);
        queueService.broadcastDoctorQueue(visit.getDoctor().getId());

        Map<String, Object> resp = new LinkedHashMap<>();
        resp.put("visitId", visit.getId());
        resp.put("nextQuestion", turnOut.nextQuestion());
        resp.put("quickReplies", turnOut.quickReplies());
        resp.put("collected", interview.getStructuredJson());
        resp.put("redFlag", turnOut.redFlag());
        resp.put("redFlagReason", turnOut.redFlagReason());
        resp.put("emergencyContact", visit.getHospital().getEmergencyContact());
        resp.put("interviewComplete", forceComplete || turnOut.redFlag());
        resp.put("turnsCount", interview.getTurnsCount());
        resp.put("aiSummary", interview.getAiSummary());
        resp.put("suggestedTests", interview.getSuggestedTests());
        resp.put("transcript", interview.getTranscript());
        return resp;
    }
}
