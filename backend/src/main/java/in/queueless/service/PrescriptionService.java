package in.queueless.service;

import com.lowagie.text.Document;
import com.lowagie.text.Font;
import com.lowagie.text.FontFactory;
import com.lowagie.text.Paragraph;
import com.lowagie.text.Phrase;
import com.lowagie.text.pdf.PdfPCell;
import com.lowagie.text.pdf.PdfPTable;
import com.lowagie.text.pdf.PdfWriter;
import in.queueless.dto.ClinicalDtos.CreatePrescriptionRequest;
import in.queueless.dto.ClinicalDtos.MedicineItem;
import in.queueless.entity.*;
import in.queueless.exception.ResourceNotFoundException;
import in.queueless.repository.PrescriptionRepository;
import in.queueless.repository.ReminderRepository;
import in.queueless.repository.VisitRepository;
import in.queueless.security.UserPrincipal;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.*;

@Service
public class PrescriptionService {

    private final VisitRepository visitRepository;
    private final PrescriptionRepository prescriptionRepository;
    private final ReminderRepository reminderRepository;
    private final StorageService storageService;
    private final EmailService emailService;
    private final QueueService queueService;
    private final AuditService auditService;

    public PrescriptionService(
            VisitRepository visitRepository,
            PrescriptionRepository prescriptionRepository,
            ReminderRepository reminderRepository,
            StorageService storageService,
            EmailService emailService,
            QueueService queueService,
            AuditService auditService) {
        this.visitRepository = visitRepository;
        this.prescriptionRepository = prescriptionRepository;
        this.reminderRepository = reminderRepository;
        this.storageService = storageService;
        this.emailService = emailService;
        this.queueService = queueService;
        this.auditService = auditService;
    }

    public List<String> checkAllergyWarnings(Patient patient, List<MedicineItem> medicines) {
        List<String> warnings = new ArrayList<>();
        String allergies = patient.getAllergies() != null ? patient.getAllergies().toLowerCase(Locale.ROOT) : "";
        if (allergies.isBlank() || allergies.contains("none")) {
            return warnings;
        }
        for (MedicineItem med : medicines) {
            String m = med.name().toLowerCase(Locale.ROOT);
            if (allergies.contains("penicillin") && (m.contains("amoxicillin") || m.contains("augmentin") || m.contains("ampicillin") || m.contains("penicillin"))) {
                warnings.add("Allergy advisory: Patient has documented Penicillin allergy; prescribed " + med.name());
            }
            if (allergies.contains("sulfa") && (m.contains("sulf") || m.contains("bactrim") || m.contains("cotrim"))) {
                warnings.add("Allergy advisory: Patient has documented Sulfa allergy; prescribed " + med.name());
            }
            if ((allergies.contains("nsaid") || allergies.contains("aspirin")) && (m.contains("ibuprofen") || m.contains("diclofenac") || m.contains("aspirin"))) {
                warnings.add("Allergy advisory: Patient has NSAID/Aspirin sensitivity; prescribed " + med.name());
            }
        }
        return warnings;
    }

    @Transactional
    public Map<String, Object> createAndSendPrescription(
            Long visitId,
            CreatePrescriptionRequest req,
            UserPrincipal principal,
            String ip) {

        Visit visit = visitRepository.findByIdAndDoctorUserId(visitId, principal.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Visit not found"));

        List<String> warnings = checkAllergyWarnings(visit.getPatient(), req.medicines());

        List<Map<String, Object>> medMaps = req.medicines().stream().map(m -> {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("name", m.name());
            map.put("dose", m.dose());
            map.put("frequency", m.frequency());
            map.put("duration", m.duration());
            map.put("instructions", Objects.toString(m.instructions(), ""));
            return map;
        }).toList();

        Prescription rx = prescriptionRepository.findByVisitId(visitId).orElseGet(Prescription::new);
        rx.setVisit(visit);
        rx.setMedicines(medMaps);
        rx.setAdvice(req.advice());
        rx.setFollowUpDate(req.followUpDate());

        byte[] pdfBytes = generatePrescriptionPdf(visit, rx);
        String pdfPath = storageService.storeGeneratedBytes(pdfBytes, "prescription-visit-" + visit.getId() + ".pdf");
        rx.setPdfPath(pdfPath);

        Patient patient = visit.getPatient();
        if (patient.getEmail() != null && !patient.getEmail().isBlank()) {
            emailService.sendEmailWithAttachment(
                    patient.getEmail(),
                    "Your QueueLess Prescription — " + visit.getHospital().getName(),
                    "Namaste " + (patient.getName() != null ? patient.getName() : "Patient") + ",\n\n" +
                            "Please find attached your consultation prescription from " + visit.getDoctor().getName() +
                            " (" + visit.getDoctor().getDepartment() + ").\n" +
                            (req.followUpDate() != null ? "Follow-up date: " + req.followUpDate() + "\n" : "") +
                            "\nWishing you a speedy recovery,\nQueueLess Care Team",
                    storageService.resolveFile(pdfPath),
                    "QueueLess-Prescription-" + visit.getId() + ".pdf"
            );
            rx.setEmailedAt(Instant.now());
        }

        rx = prescriptionRepository.save(rx);

        // Mark visit DONE if not already done
        if (visit.getStatus() != VisitStatus.DONE) {
            if (visit.getStartedAt() == null) {
                visit.setStartedAt(visit.getCreatedAt());
            }
            visit.setEndedAt(Instant.now());
            visit.setStatus(VisitStatus.DONE);
            visitRepository.save(visit);
            queueService.updateRollingAverageOnDone(visit);
            queueService.broadcastDoctorQueue(visit.getDoctor().getId());
        }

        schedulePostVisitReminders(visit, rx);

        auditService.log(principal.getId(), principal.getRole().name(), "PRESCRIPTION_ISSUED",
                patient.getId(), visit.getId(), ip, "Prescription generated & emailed");

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", rx.getId());
        out.put("visitId", visit.getId());
        out.put("medicines", rx.getMedicines());
        out.put("advice", rx.getAdvice());
        out.put("followUpDate", rx.getFollowUpDate());
        out.put("emailedAt", rx.getEmailedAt());
        out.put("allergyWarnings", warnings);
        return out;
    }

    @Transactional(readOnly = true)
    public byte[] getPrescriptionPdfBytes(Long visitId) {
        Visit visit = visitRepository.findById(visitId)
                .orElseThrow(() -> new ResourceNotFoundException("Visit not found"));
        Prescription rx = prescriptionRepository.findByVisitId(visitId)
                .orElseThrow(() -> new ResourceNotFoundException("Prescription not found"));
        return generatePrescriptionPdf(visit, rx);
    }

    private void schedulePostVisitReminders(Visit visit, Prescription rx) {
        Patient patient = visit.getPatient();

        Reminder medReminder = new Reminder();
        medReminder.setPatient(patient);
        medReminder.setVisit(visit);
        medReminder.setType("MEDICINE_REMINDER");
        medReminder.setChannel("EMAIL");
        medReminder.setMessage("Reminder from " + visit.getDoctor().getName() + ": Please continue your prescribed medications as directed.");
        medReminder.setSendAt(Instant.now().plus(12, ChronoUnit.HOURS));
        reminderRepository.save(medReminder);

        Reminder checkIn = new Reminder();
        checkIn.setPatient(patient);
        checkIn.setVisit(visit);
        checkIn.setType("FOLLOW_UP_CHECKIN");
        checkIn.setChannel("EMAIL");
        checkIn.setMessage("3-Day Health Check-in: How are you feeling after visiting " + visit.getDoctor().getName() + "? Open QueueLess to respond Better / Same / Worse.");
        checkIn.setSendAt(Instant.now().plus(3, ChronoUnit.DAYS));
        reminderRepository.save(checkIn);

        if (rx.getFollowUpDate() != null) {
            Reminder nextVisit = new Reminder();
            nextVisit.setPatient(patient);
            nextVisit.setVisit(visit);
            nextVisit.setType("NEXT_VISIT");
            nextVisit.setChannel("EMAIL");
            nextVisit.setMessage("Follow-up visit reminder for " + rx.getFollowUpDate() + " with " + visit.getDoctor().getName() + " at " + visit.getHospital().getName());
            Instant sendAt = rx.getFollowUpDate().minusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant();
            nextVisit.setSendAt(sendAt.isAfter(Instant.now()) ? sendAt : Instant.now().plus(1, ChronoUnit.HOURS));
            reminderRepository.save(nextVisit);
        }
    }

    private byte[] generatePrescriptionPdf(Visit visit, Prescription rx) {
        try (ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            Document doc = new Document();
            PdfWriter.getInstance(doc, baos);
            doc.open();

            Font titleFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 16, new Color(15, 118, 110));
            Font subFont = FontFactory.getFont(FontFactory.HELVETICA, 10, Color.DARK_GRAY);
            Font boldFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 11, Color.BLACK);
            Font bodyFont = FontFactory.getFont(FontFactory.HELVETICA, 10, Color.BLACK);

            Hospital h = visit.getHospital();
            Doctor d = visit.getDoctor();
            Patient p = visit.getPatient();

            doc.add(new Paragraph(h.getName(), titleFont));
            doc.add(new Paragraph(h.getAddress() + ", " + h.getCity() + " | Emergency: " + h.getEmergencyContact(), subFont));
            doc.add(new Paragraph(" "));
            doc.add(new Paragraph("Prescribing Physician: " + d.getName() + " (" + d.getDepartment() + ") | Reg. No: " + d.getRegistrationNumber(), boldFont));
            doc.add(new Paragraph("Patient: " + (p.getName() != null ? p.getName() : p.getPhone()) +
                    " | Gender: " + Objects.toString(p.getGender(), "-") +
                    " | Phone: " + p.getPhone() +
                    " | Token #" + visit.getTokenNo(), bodyFont));
            if (p.getAllergies() != null && !p.getAllergies().isBlank()) {
                doc.add(new Paragraph("Documented Allergies: " + p.getAllergies(), boldFont));
            }
            doc.add(new Paragraph(" "));

            PdfPTable table = new PdfPTable(5);
            table.setWidthPercentage(100);
            for (String header : List.of("Medicine", "Dose", "Frequency", "Duration", "Instructions")) {
                PdfPCell cell = new PdfPCell(new Phrase(header, boldFont));
                cell.setBackgroundColor(new Color(241, 245, 249));
                cell.setPadding(6);
                table.addCell(cell);
            }
            for (Map<String, Object> med : rx.getMedicines()) {
                table.addCell(new Phrase(Objects.toString(med.get("name"), ""), bodyFont));
                table.addCell(new Phrase(Objects.toString(med.get("dose"), ""), bodyFont));
                table.addCell(new Phrase(Objects.toString(med.get("frequency"), ""), bodyFont));
                table.addCell(new Phrase(Objects.toString(med.get("duration"), ""), bodyFont));
                table.addCell(new Phrase(Objects.toString(med.get("instructions"), ""), bodyFont));
            }
            doc.add(table);
            doc.add(new Paragraph(" "));

            if (rx.getAdvice() != null && !rx.getAdvice().isBlank()) {
                doc.add(new Paragraph("Clinical Advice:", boldFont));
                doc.add(new Paragraph(rx.getAdvice(), bodyFont));
                doc.add(new Paragraph(" "));
            }
            if (rx.getFollowUpDate() != null) {
                doc.add(new Paragraph("Follow-up Date: " + rx.getFollowUpDate(), boldFont));
            }
            doc.add(new Paragraph(" "));
            doc.add(new Paragraph("Generated by QueueLess Pre-Visit Clinic Platform. Prescription issued solely by the attending licensed physician.", subFont));

            doc.close();
            return baos.toByteArray();
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to generate prescription PDF", ex);
        }
    }
}
