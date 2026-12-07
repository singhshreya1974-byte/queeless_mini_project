package in.queueless.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

public final class ClinicalDtos {

    private ClinicalDtos() {}

    public record PatientConsentRequest(boolean accepted) {}

    public record PatientProfileRequest(
            @NotBlank(message = "Name is required") String name,
            @NotBlank(message = "Gender is required") String gender,
            @NotNull(message = "Date of birth is required") LocalDate dob,
            String email,
            String allergies,
            String chronicConditions
    ) {}

    public record CreateVisitRequest(
            @NotNull(message = "Hospital ID is required") Long hospitalId,
            @NotNull(message = "Doctor ID is required") Long doctorId,
            String language
    ) {}

    public record InterviewMessageRequest(
            @NotBlank(message = "Message cannot be empty") String message,
            String language
    ) {}

    public record EditSummaryRequest(
            @NotBlank(message = "Edited summary cannot be empty") String summaryEdited,
            String consultationNotes
    ) {}

    public record MedicineItem(
            @NotBlank(message = "Medicine name is required") String name,
            @NotBlank(message = "Dose is required") String dose,
            @NotBlank(message = "Frequency is required") String frequency,
            @NotBlank(message = "Duration is required") String duration,
            String instructions
    ) {}

    public record CreatePrescriptionRequest(
            @NotNull(message = "Medicines list is required") List<MedicineItem> medicines,
            String advice,
            LocalDate followUpDate
    ) {}

    public record ReminderFeedbackRequest(
            @NotBlank(message = "Feedback is required") String feedback
    ) {}

    public record QueuePositionDto(
            Long visitId,
            Integer tokenNo,
            String status,
            String priority,
            boolean redFlag,
            String redFlagReason,
            int positionInQueue,
            int estimatedWaitMinutes,
            boolean leaveNow,
            String doctorName,
            String department,
            String hospitalName,
            String hospitalEmergencyContact,
            Instant createdAt
    ) {}

    public record QueueEntryDto(
            Long visitId,
            Long patientId,
            String patientName,
            String patientPhone,
            String patientGender,
            Integer patientAge,
            String allergies,
            String chronicConditions,
            Integer tokenNo,
            String status,
            String priority,
            boolean redFlag,
            String redFlagReason,
            int estimatedWaitMinutes,
            String aiSummary,
            String summaryEdited,
            List<Map<String, Object>> suggestedTests,
            Map<String, Object> structuredJson,
            List<Map<String, Object>> transcript,
            String consultationNotes,
            Instant createdAt,
            Instant startedAt,
            Instant endedAt
    ) {}
}
