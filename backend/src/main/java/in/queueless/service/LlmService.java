package in.queueless.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import in.queueless.entity.Doctor;
import in.queueless.entity.Hospital;
import in.queueless.entity.Patient;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

import java.time.LocalDate;
import java.time.Period;
import java.util.*;

@Service
public class LlmService {

    private static final Logger log = LoggerFactory.getLogger(LlmService.class);

    public record InterviewTurnOutput(
            String nextQuestion,
            List<String> quickReplies,
            Map<String, Object> collected,
            boolean redFlag,
            String redFlagReason,
            boolean interviewComplete
    ) {}

    public record SummaryOutput(
            String onePageSummary,
            List<String> explainableFlags,
            List<Map<String, Object>> suggestedTests,
            List<String> symptomTimeline
    ) {}

    private final ObjectMapper objectMapper;
    private final RedFlagEngine redFlagEngine;
    private final String claudeApiKey;
    private final String claudeModel;
    private final boolean mockMode;
    private final int maxTokens;
    private final RestClient restClient;

    public LlmService(
            ObjectMapper objectMapper,
            RedFlagEngine redFlagEngine,
            @Value("${app.ai.claude-api-key:}") String claudeApiKey,
            @Value("${app.ai.claude-model:claude-3-5-sonnet-latest}") String claudeModel,
            @Value("${app.ai.mock-mode:true}") boolean mockMode,
            @Value("${app.ai.max-tokens:800}") int maxTokens) {
        this.objectMapper = objectMapper;
        this.redFlagEngine = redFlagEngine;
        this.claudeApiKey = claudeApiKey;
        this.claudeModel = claudeModel;
        this.mockMode = mockMode;
        this.maxTokens = maxTokens;
        this.restClient = RestClient.builder()
                .baseUrl("https://api.anthropic.com")
                .build();
    }

    public InterviewTurnOutput nextInterviewTurn(
            Hospital hospital,
            Doctor doctor,
            Patient patient,
            String language,
            List<Map<String, Object>> transcript,
            Map<String, Object> currentCollected,
            List<Map<String, Object>> reportValues,
            String latestPatientMessage,
            int turnNumber) {

        // Rule-based emergency safety check runs in parallel and CANNOT be overridden by the LLM
        RedFlagEngine.RedFlagResult rf = redFlagEngine.evaluate(latestPatientMessage);
        if (rf.triggered()) {
            Map<String, Object> updated = new HashMap<>(currentCollected != null ? currentCollected : Map.of());
            updated.putIfAbsent("chief_complaint", latestPatientMessage);
            String emergencyMsg = switch (normalizeLang(language)) {
                case "Hindi" -> "तुरंत इमरजेंसी डेस्क पर जाएं! आपके लक्षण गंभीर हो सकते हैं। अस्पताल इमरजेंसी नंबर: " + hospital.getEmergencyContact();
                case "Hinglish" -> "Kripya turant hospital ke emergency desk par jayein! Aapke lakshan gambhir ho sakte hain. Emergency contact: " + hospital.getEmergencyContact();
                default -> "Please go to the hospital emergency desk immediately! Emergency contact: " + hospital.getEmergencyContact();
            };
            return new InterviewTurnOutput(emergencyMsg, List.of(), updated, true, rf.reason(), true);
        }

        if (mockMode || claudeApiKey == null || claudeApiKey.isBlank()) {
            return runMockInterviewer(doctor, patient, language, transcript, currentCollected, latestPatientMessage, turnNumber);
        }

        String systemPrompt = buildSystemPrompt(hospital, doctor, patient, language, reportValues);
        String userPayload = buildTurnPrompt(transcript, currentCollected, latestPatientMessage, turnNumber);

        for (int attempt = 0; attempt < 2; attempt++) {
            try {
                String raw = callClaude(systemPrompt, userPayload);
                return parseTurnJson(raw);
            } catch (Exception ex) {
                log.warn("Claude interview JSON parse/call failed on attempt {}: {}", attempt + 1, ex.getMessage());
            }
        }

        // Safe generic fallback if Claude response was unparseable twice
        Map<String, Object> safeCollected = new HashMap<>(currentCollected != null ? currentCollected : Map.of());
        String fallbackQ = "Hinglish".equalsIgnoreCase(language)
                ? "Kya aapko koi aur takleef ya dawai ki jankari doctor ko batani hai?"
                : "Is there any other symptom, current medicine, or allergy you would like the doctor to know?";
        return new InterviewTurnOutput(
                fallbackQ,
                List.of("No, that covers everything", "I take regular medicines", "I have more symptoms"),
                safeCollected,
                false,
                null,
                turnNumber >= 8
        );
    }

    public SummaryOutput generateDoctorSummary(
            Hospital hospital,
            Doctor doctor,
            Patient patient,
            String language,
            List<Map<String, Object>> transcript,
            Map<String, Object> collected,
            List<Map<String, Object>> flaggedValues) {

        if (mockMode || claudeApiKey == null || claudeApiKey.isBlank()) {
            return buildMockSummary(doctor, patient, transcript, collected, flaggedValues);
        }

        String sys = "You are a clinical intake summarization assistant for " + hospital.getName() +
                " (" + doctor.getDepartment() + ", " + doctor.getName() + "). Never diagnose definitively. " +
                "Return ONLY valid JSON: {\"one_page_summary\": string, \"explainable_flags\": [string], " +
                "\"suggested_tests\": [{\"test\": string, \"reason\": string}], \"symptom_timeline\": [string]}.";
        try {
            String userMsg = "Patient age=" + computeAge(patient.getDob()) + ", gender=" + patient.getGender()
                    + ", allergies=" + patient.getAllergies() + ", chronic=" + patient.getChronicConditions()
                    + "\nCollected=" + objectMapper.writeValueAsString(collected)
                    + "\nFlaggedReportValues=" + objectMapper.writeValueAsString(flaggedValues)
                    + "\nTranscript=" + objectMapper.writeValueAsString(transcript);
            String raw = callClaude(sys, userMsg);
            String cleaned = stripCodeFences(raw);
            Map<String, Object> map = objectMapper.readValue(cleaned, new TypeReference<>() {});
            String summary = String.valueOf(map.getOrDefault("one_page_summary", ""));
            List<String> flags = castStringList(map.get("explainable_flags"));
            List<Map<String, Object>> tests = castMapList(map.get("suggested_tests"));
            List<String> timeline = castStringList(map.get("symptom_timeline"));
            if (!summary.isBlank()) {
                return new SummaryOutput(summary, flags, tests, timeline);
            }
        } catch (Exception ex) {
            log.warn("Claude summary generation failed, falling back to structured builder: {}", ex.getMessage());
        }
        return buildMockSummary(doctor, patient, transcript, collected, flaggedValues);
    }

    public InterviewTurnOutput parseTurnJson(String raw) throws Exception {
        String cleaned = stripCodeFences(raw);
        Map<String, Object> map = objectMapper.readValue(cleaned, new TypeReference<>() {});
        String nextQ = Objects.toString(map.get("next_question"), "").trim();
        if (nextQ.isBlank()) {
            throw new IllegalArgumentException("Missing next_question");
        }
        List<String> quickReplies = castStringList(map.get("quick_replies"));
        Map<String, Object> collected = map.get("collected") instanceof Map<?, ?> m
                ? objectMapper.convertValue(m, new TypeReference<>() {})
                : new HashMap<>();
        boolean redFlag = Boolean.TRUE.equals(map.get("red_flag"));
        String reason = map.get("red_flag_reason") != null ? String.valueOf(map.get("red_flag_reason")) : null;
        boolean complete = Boolean.TRUE.equals(map.get("interview_complete"));

        // Re-check red flag text deterministically
        RedFlagEngine.RedFlagResult rf = redFlagEngine.evaluate(String.valueOf(collected.getOrDefault("chief_complaint", "")));
        if (rf.triggered()) {
            redFlag = true;
            reason = rf.reason();
            complete = true;
        }
        return new InterviewTurnOutput(nextQ, quickReplies, collected, redFlag, reason, complete);
    }

    public String stripCodeFences(String raw) {
        if (raw == null) return "";
        String trimmed = raw.trim();
        if (trimmed.startsWith("```")) {
            trimmed = trimmed.replaceFirst("^```[a-zA-Z]*\\s*", "");
            trimmed = trimmed.replaceFirst("\\s*```$", "");
        }
        return trimmed.trim();
    }

    private String callClaude(String systemPrompt, String userMessage) {
        Map<String, Object> body = Map.of(
                "model", claudeModel,
                "max_tokens", maxTokens,
                "system", systemPrompt,
                "messages", List.of(Map.of("role", "user", "content", userMessage))
        );
        Map<String, Object> resp = restClient.post()
                .uri("/v1/messages")
                .header("x-api-key", claudeApiKey)
                .header("anthropic-version", "2023-06-01")
                .contentType(MediaType.APPLICATION_JSON)
                .body(body)
                .retrieve()
                .body(new org.springframework.core.ParameterizedTypeReference<>() {});
        if (resp == null || !(resp.get("content") instanceof List<?> contentList) || contentList.isEmpty()) {
            throw new IllegalStateException("Empty Claude response");
        }
        Object first = contentList.get(0);
        if (first instanceof Map<?, ?> block) {
            return Objects.toString(block.get("text"), "");
        }
        throw new IllegalStateException("Unexpected Claude block format");
    }

    private String buildSystemPrompt(Hospital hospital, Doctor doctor, Patient patient, String language, List<Map<String, Object>> reportValues) {
        int age = computeAge(patient.getDob());
        return "You are a compassionate pre-visit clinical intake assistant for " + hospital.getName() +
                ", department " + doctor.getDepartment() + ", collecting structured history before the patient sees " +
                doctor.getName() + ". Reply in " + normalizeLang(language) + ". " +
                "NEVER diagnose, prescribe, name diseases to the patient, or reassure about causes. " +
                "Ask ONE short question at a time, acknowledge the previous answer briefly, never repeat answered questions or info already on file. " +
                "Patient context: age=" + age + ", gender=" + patient.getGender() + ", allergies=" + patient.getAllergies() +
                ", chronic=" + patient.getChronicConditions() + ", parsedReports=" + reportValues + ". " +
                "On any emergency red flag set red_flag=true and tell the patient to seek emergency care immediately. " +
                "Return ONLY valid JSON: {\"next_question\": string, \"quick_replies\": [string], " +
                "\"collected\": {\"chief_complaint\",\"onset\",\"location\",\"severity\",\"timing\",\"aggravating\",\"relieving\",\"associated\":[],\"tried\":[],\"history\":[],\"medicines\":[],\"allergies\":[]}, " +
                "\"red_flag\": boolean, \"red_flag_reason\": string|null, \"interview_complete\": boolean}.";
    }

    private String buildTurnPrompt(List<Map<String, Object>> transcript, Map<String, Object> collected, String latestMsg, int turnNumber) {
        try {
            return "Turn #" + turnNumber + " of max 15.\nAlready collected: " +
                    objectMapper.writeValueAsString(collected) +
                    "\nTranscript so far: " + objectMapper.writeValueAsString(transcript) +
                    "\nLatest patient reply: " + latestMsg;
        } catch (Exception e) {
            return "Turn #" + turnNumber + " latest reply: " + latestMsg;
        }
    }

    private InterviewTurnOutput runMockInterviewer(
            Doctor doctor,
            Patient patient,
            String language,
            List<Map<String, Object>> transcript,
            Map<String, Object> currentCollected,
            String latestMsg,
            int turnNumber) {

        Map<String, Object> collected = new HashMap<>(currentCollected != null ? currentCollected : new HashMap<>());
        String lang = normalizeLang(language);
        String lower = latestMsg == null ? "" : latestMsg.toLowerCase(Locale.ROOT);

        // Pre-populate known profile info so we never re-ask allergies/chronic conditions already on record
        if (patient.getAllergies() != null && !patient.getAllergies().isBlank()) {
            collected.putIfAbsent("allergies", List.of(patient.getAllergies()));
        }
        if (patient.getChronicConditions() != null && !patient.getChronicConditions().isBlank()) {
            collected.putIfAbsent("history", List.of(patient.getChronicConditions()));
        }

        // First user reply sets chief_complaint & branches clinically
        if (!collected.containsKey("chief_complaint") || String.valueOf(collected.get("chief_complaint")).isBlank()) {
            collected.put("chief_complaint", latestMsg);
        }

        String complaint = String.valueOf(collected.getOrDefault("chief_complaint", "")).toLowerCase(Locale.ROOT);
        String track = detectTrack(complaint, doctor.getDepartment());
        collected.put("clinical_track", track);

        // Extract answers from previous turn context
        if (turnNumber >= 2) {
            if (!collected.containsKey("onset") && (lower.contains("day") || lower.contains("din") || lower.contains("hour")
                    || lower.contains("week") || lower.contains("hafte") || lower.contains("morning") || lower.contains("subah") || lower.contains("kal") || lower.contains("today"))) {
                collected.put("onset", latestMsg);
            } else if (!collected.containsKey("severity") && (lower.matches(".*\\b([1-9]|10)\\b.*") || lower.contains("mild") || lower.contains("moderate") || lower.contains("severe") || lower.contains("tez") || lower.contains("halka"))) {
                collected.put("severity", latestMsg);
            } else if (!collected.containsKey("associated") && turnNumber == 3) {
                collected.put("associated", List.of(latestMsg));
            } else if (!collected.containsKey("aggravating") && turnNumber == 4) {
                collected.put("aggravating", latestMsg);
            } else if (!collected.containsKey("tried") && turnNumber == 5) {
                collected.put("tried", List.of(latestMsg));
            } else if (!collected.containsKey("medicines") && turnNumber >= 6) {
                collected.put("medicines", List.of(latestMsg));
            }
        }

        // Vague answer narrowing ("kaafi time se", "thoda")
        if (turnNumber == 2 && (lower.contains("kaafi") || lower.contains("long time") || lower.contains("bahut din"))) {
            String narrowQ = switch (lang) {
                case "Hindi" -> "समझा। थोड़ा स्पष्ट बताएं—क्या यह 2-3 दिन से है, 1-2 हफ्ते से, या 1 महीने से ज़्यादा?";
                case "Hinglish" -> "Samjha. Thoda exact batayein—kya yeh 2-3 din se hai, 1-2 hafte se, ya 1 mahine se zyada?";
                default -> "Got it. Roughly how many days or weeks ago did this first start?";
            };
            return new InterviewTurnOutput(narrowQ, List.of("2-3 days", "About 1 week", "More than a month"), collected, false, null, false);
        }

        // Decide next targeted clinical question based on missing fields and track
        if (!collected.containsKey("onset")) {
            collected.put("onset_asked", true);
            String q = switch (track) {
                case "CHEST" -> switch (lang) {
                    case "Hindi" -> "यह सीने की तकलीफ कब शुरू हुई और क्या यह आराम करने पर भी रहती है या चलने-फिरने पर बढ़ती है?";
                    case "Hinglish" -> "Yeh seene ki takleef kab shuru hui aur kya chalne-phirne par badhti hai ya aaram mein bhi rehti hai?";
                    default -> "When did this chest discomfort start, and does it worsen with exertion or stay the same at rest?";
                };
                case "PEDIATRIC" -> switch (lang) {
                    case "Hindi" -> "बच्चे को यह खांसी/तकलीफ कितने दिनों से है और क्या बच्चा ठीक से खा-पी रहा है?";
                    case "Hinglish" -> "Bachche ko yeh takleef kitne din se hai aur kya woh theek se doodh ya khana le raha hai?";
                    default -> "How many days has your child had these symptoms, and are they feeding and drinking fluids normally?";
                };
                default -> switch (lang) {
                    case "Hindi" -> "यह परेशानी कब शुरू हुई और क्या यह अचानक शुरू हुई या धीरे-धीरे बढ़ी?";
                    case "Hinglish" -> "Samjha. Yeh takleef kab shuru hui—achanak hui ya dheere-dheere badhi?";
                    default -> "I understand. When did these symptoms start, and did they come on suddenly or gradually?";
                };
            };
            return new InterviewTurnOutput(q, List.of("Today / suddenly", "2-3 days ago", "Over 1 week ago"), collected, false, null, false);
        }

        if (!collected.containsKey("severity")) {
            String q = switch (lang) {
                case "Hindi" -> "1 से 10 के पैमाने पर (1 हल्का, 10 बहुत तेज़) अभी आपकी तकलीफ कितनी है?";
                case "Hinglish" -> "1 se 10 ke scale par (1 matlab halka, 10 matlab bahut tez) abhi yeh takleef kitni hai?";
                default -> "On a scale of 1 to 10 (10 being worst), how severe does this feel right now?";
            };
            return new InterviewTurnOutput(q, List.of("3 - Mild", "6 - Moderate", "8 - Severe"), collected, false, null, false);
        }

        if (!collected.containsKey("associated")) {
            String q = switch (track) {
                case "FEVER" -> switch (lang) {
                    case "Hinglish" -> "Bukhar ke saath kya thand lagna, body pain, sookhi khansi ya gala kharab bhi hai?";
                    case "Hindi" -> "बुखार के साथ क्या ठंड लगना, शरीर दर्द, खांसी या गले में खराश भी है?";
                    default -> "Along with the fever, do you also have chills, body aches, cough, or a sore throat?";
                };
                case "HEADACHE" -> switch (lang) {
                    case "Hinglish" -> "Sar dard ke saath kya roshni se dikkat, ulti jaisa mann, ya nazar dhundhli lag rahi hai?";
                    case "Hindi" -> "सिर दर्द के साथ क्या रोशनी से परेशानी, मितली या धुंधला दिखना भी है?";
                    default -> "With the headache, are you experiencing nausea, light sensitivity, or blurred vision?";
                };
                case "STOMACH" -> switch (lang) {
                    case "Hinglish" -> "Pet dard kis jagah zyada hai, aur kya ulti, loose motion ya jalan bhi ho rahi hai?";
                    case "Hindi" -> "पेट दर्द किस हिस्से में है, और क्या उल्टी, दस्त या सीने में जलन भी है?";
                    default -> "Where in your abdomen is the pain strongest, and do you have nausea, acidity, or loose stools?";
                };
                case "CHEST" -> switch (lang) {
                    case "Hinglish" -> "Kya iske saath saans phoolna, chakkar, ya baayein haath ya jabde mein dard ja raha hai?";
                    case "Hindi" -> "क्या इसके साथ सांस फूलना, चक्कर या बाएं हाथ/जबड़े में दर्द जा रहा है?";
                    default -> "Are you having any shortness of breath, dizziness, or discomfort spreading to your arm or jaw?";
                };
                default -> switch (lang) {
                    case "Hinglish" -> "Iske saath aur kya lakshan hain—jaise bukhar, kamzori, ya neend/bhook mein badlav?";
                    case "Hindi" -> "इसके साथ कोई और लक्षण हैं—जैसे बुखार, कमज़ोरी या भूख में कमी?";
                    default -> "Are there any accompanying symptoms such as fever, fatigue, nausea, or appetite changes?";
                };
            };
            return new InterviewTurnOutput(q, List.of("No other symptoms", "Yes, mild fatigue", "Yes, nausea / chills"), collected, false, null, false);
        }

        if (!collected.containsKey("tried")) {
            String q = switch (lang) {
                case "Hinglish" -> "Kya aapne iske liye koi ghar ka upay ya dawai abhi tak li hai, aur usse aaram mila?";
                case "Hindi" -> "क्या आपने इसके लिए अभी तक कोई दवा या घरेलू उपाय किया है, और उससे आराम मिला?";
                default -> "Have you tried any medicines or home remedies so far, and did anything help or worsen it?";
            };
            return new InterviewTurnOutput(q, List.of("No medicines taken yet", "Paracetamol, temporary relief", "Pain worsens with activity"), collected, false, null, false);
        }

        if (!collected.containsKey("medicines") && turnNumber < 7) {
            String q = switch (lang) {
                case "Hinglish" -> "Koi regular dawai chal rahi hai jo " + doctor.getName() + " ko jaanni chahiye? (Records mein: " +
                        (patient.getChronicConditions() != null ? patient.getChronicConditions() : "none") + ")";
                case "Hindi" -> "क्या कोई नियमित दवा चल रही है जो डॉक्टर को पता होनी चाहिए?";
                default -> "Are you currently taking any daily medications that " + doctor.getName() + " should review?";
            };
            return new InterviewTurnOutput(q, List.of("No daily medications", "Yes, regular diabetes/BP meds", "Not sure of names"), collected, false, null, false);
        }

        String doneMsg = switch (lang) {
            case "Hinglish" -> "Dhanyavaad! Maine aapki poori jankari " + doctor.getName() + " ke liye ek-page summary mein taiyaar kar di hai. Kripya ab koi purani lab report upload karein ya submit karein.";
            case "Hindi" -> "धन्यवाद! मैंने आपकी पूरी जानकारी " + doctor.getName() + " के लिए तैयार कर दी है। कृपया यदि कोई पुरानी रिपोर्ट हो तो अपलोड करें या विज़िट सबमिट करें।";
            default -> "Thank you! I have prepared a concise clinical summary for " + doctor.getName() + ". You can now upload any prior lab reports or submit your check-in.";
        };
        return new InterviewTurnOutput(doneMsg, List.of(), collected, false, null, true);
    }

    private SummaryOutput buildMockSummary(
            Doctor doctor,
            Patient patient,
            List<Map<String, Object>> transcript,
            Map<String, Object> collected,
            List<Map<String, Object>> flaggedValues) {

        int age = computeAge(patient.getDob());
        String complaint = Objects.toString(collected.getOrDefault("chief_complaint", "General clinical consultation"));
        String onset = Objects.toString(collected.getOrDefault("onset", "Not specified"));
        String severity = Objects.toString(collected.getOrDefault("severity", "Not rated"));
        Object assoc = collected.getOrDefault("associated", List.of());
        Object tried = collected.getOrDefault("tried", List.of());
        Object meds = collected.getOrDefault("medicines", List.of());

        StringBuilder sb = new StringBuilder();
        sb.append("Patient: ").append(patient.getName() != null ? patient.getName() : patient.getPhone())
                .append(" (").append(age > 0 ? age + "y " : "").append(patient.getGender() != null ? patient.getGender() : "").append(")\n");
        sb.append("Chief Complaint: ").append(complaint).append("\n");
        sb.append("HPI: Onset ").append(onset).append(" | Severity: ").append(severity)
                .append(" | Associated: ").append(assoc).append(" | Treatments tried: ").append(tried).append("\n");
        sb.append("PMH & Allergies: Chronic conditions: ")
                .append(patient.getChronicConditions() != null ? patient.getChronicConditions() : "None reported")
                .append(" | Allergies: ")
                .append(patient.getAllergies() != null ? patient.getAllergies() : "None reported").append("\n");
        sb.append("Current Medications: ").append(meds).append("\n");
        if (flaggedValues != null && !flaggedValues.isEmpty()) {
            sb.append("Flagged Lab Values: ").append(flaggedValues).append("\n");
        }
        sb.append("Note: Pre-visit intake summary only — for physician review and clinical decision.");

        List<String> flags = new ArrayList<>();
        if (age >= 50 && complaint.toLowerCase(Locale.ROOT).contains("chest")) {
            flags.add("Chest discomfort + age " + age + (patient.getChronicConditions() != null ? " + " + patient.getChronicConditions() : ""));
        }
        if (patient.getAllergies() != null && !patient.getAllergies().isBlank() && !"None known".equalsIgnoreCase(patient.getAllergies())) {
            flags.add("Documented allergy alert: " + patient.getAllergies());
        }
        if (flaggedValues != null && !flaggedValues.isEmpty()) {
            flags.add(flaggedValues.size() + " abnormal lab parameter(s) extracted from uploaded report");
        }

        List<Map<String, Object>> tests = suggestTestsForTrack(String.valueOf(collected.getOrDefault("clinical_track", "GENERAL")), doctor.getDepartment());
        List<String> timeline = List.of(
                "Onset: " + onset,
                "Peak / Current severity: " + severity,
                "Pre-visit intake completed for " + doctor.getName()
        );

        return new SummaryOutput(sb.toString(), flags, tests, timeline);
    }

    private List<Map<String, Object>> suggestTestsForTrack(String track, String dept) {
        if ("CHEST".equals(track) || "Cardiology".equalsIgnoreCase(dept)) {
            return List.of(
                    Map.of("test", "12-Lead ECG", "reason", "Your doctor may ask for this to check heart rhythm and electrical activity."),
                    Map.of("test", "Troponin-I & Lipid Profile", "reason", "Your doctor may ask for this to evaluate cardiac markers and baseline risk.")
            );
        }
        if ("FEVER".equals(track)) {
            return List.of(
                    Map.of("test", "Complete Blood Count (CBC)", "reason", "Your doctor may ask for this to check white cell and platelet counts."),
                    Map.of("test", "CRP / Malaria-Dengue NS1 (if persistent)", "reason", "Your doctor may ask for this depending on fever duration.")
            );
        }
        if ("STOMACH".equals(track)) {
            return List.of(
                    Map.of("test", "Liver Function Test (LFT) & Ultrasound Abdomen", "reason", "Your doctor may ask for this to evaluate upper abdominal organs.")
            );
        }
        return List.of(
                Map.of("test", "Complete Blood Count (CBC) & Basic Metabolic Panel", "reason", "Your doctor may ask for this as a baseline pre-consultation workup.")
        );
    }

    private String detectTrack(String complaint, String department) {
        if (complaint.contains("chest") || complaint.contains("seene") || complaint.contains("chhati") || complaint.contains("palpitation")) {
            return "CHEST";
        }
        if (complaint.contains("fever") || complaint.contains("bukhar") || complaint.contains("बुखार")) {
            return "FEVER";
        }
        if (complaint.contains("headache") || complaint.contains("sar dard") || complaint.contains("migraine")) {
            return "HEADACHE";
        }
        if (complaint.contains("stomach") || complaint.contains("pet") || complaint.contains("abdomen") || complaint.contains("acidity")) {
            return "STOMACH";
        }
        if ("Pediatrics".equalsIgnoreCase(department) || complaint.contains("child") || complaint.contains("bachch") || complaint.contains("baby")) {
            return "PEDIATRIC";
        }
        return "GENERAL";
    }

    private String normalizeLang(String lang) {
        if (lang == null) return "English";
        if (lang.equalsIgnoreCase("hindi")) return "Hindi";
        if (lang.equalsIgnoreCase("hinglish")) return "Hinglish";
        return "English";
    }

    private int computeAge(LocalDate dob) {
        if (dob == null) return 0;
        return Period.between(dob, LocalDate.now()).getYears();
    }

    private List<String> castStringList(Object obj) {
        if (obj instanceof List<?> list) {
            return list.stream().map(String::valueOf).toList();
        }
        return List.of();
    }

    private List<Map<String, Object>> castMapList(Object obj) {
        if (obj instanceof List<?> list) {
            return objectMapper.convertValue(list, new TypeReference<>() {});
        }
        return List.of();
    }
}
