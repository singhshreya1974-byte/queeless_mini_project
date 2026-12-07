package in.queueless;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import in.queueless.entity.*;
import in.queueless.repository.*;
import in.queueless.security.JwtService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import jakarta.servlet.http.Cookie;
import java.time.LocalDate;
import java.util.Map;

import static org.hamcrest.Matchers.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles({"test", "dev"})
@Import(TestSupportConfig.class)
class SecurityAndFlowIntegrationTest {

    @Autowired MockMvc mockMvc;
    @Autowired ObjectMapper objectMapper;
    @Autowired UserRepository userRepository;
    @Autowired HospitalRepository hospitalRepository;
    @Autowired DoctorRepository doctorRepository;
    @Autowired PatientRepository patientRepository;
    @Autowired VisitRepository visitRepository;
    @Autowired PasswordEncoder passwordEncoder;
    @Autowired JwtService jwtService;

    private Hospital hospital;
    private Doctor doctor1;
    private Doctor doctor2;
    private User d1User;
    private User d2User;
    private User adminUser;
    private User patientUser;
    private Visit doctor1Visit;

    @BeforeEach
    void setupData() {
        if (hospitalRepository.count() > 0) {
            hospital = hospitalRepository.findAll().get(0);
            doctor1 = doctorRepository.findAll().stream().filter(d -> d.getRegistrationNumber().equals("REG-101")).findFirst().orElseThrow();
            doctor2 = doctorRepository.findAll().stream().filter(d -> d.getRegistrationNumber().equals("REG-202")).findFirst().orElseThrow();
            d1User = userRepository.findByEmailIgnoreCase("doc1@test.in").orElseThrow();
            d2User = userRepository.findByEmailIgnoreCase("doc2@test.in").orElseThrow();
            adminUser = userRepository.findByEmailIgnoreCase("admin@test.in").orElseThrow();
            patientUser = userRepository.findByPhone("+919900112233").orElseThrow();
            doctor1Visit = visitRepository.findByDoctorIdOrderByCreatedAtDesc(doctor1.getId()).get(0);
            return;
        }

        hospital = new Hospital();
        hospital.setName("Test Apollo Clinic");
        hospital.setAddress("10 Residency Road");
        hospital.setCity("Bengaluru");
        hospital.setEmergencyContact("+91-80-1080");
        hospital = hospitalRepository.save(hospital);

        adminUser = new User();
        adminUser.setEmail("admin@test.in");
        adminUser.setPasswordHash(passwordEncoder.encode("AdminPass@1234"));
        adminUser.setRole(Role.HOSPITAL_ADMIN);
        adminUser.setHospitalId(hospital.getId());
        adminUser.setEnabled(true);
        adminUser = userRepository.save(adminUser);

        d1User = new User();
        d1User.setEmail("doc1@test.in");
        d1User.setPasswordHash(passwordEncoder.encode("DocPass@12345"));
        d1User.setRole(Role.DOCTOR);
        d1User.setHospitalId(hospital.getId());
        d1User.setEnabled(true);
        d1User = userRepository.save(d1User);

        doctor1 = new Doctor();
        doctor1.setUser(d1User);
        doctor1.setHospital(hospital);
        doctor1.setName("Dr. One");
        doctor1.setDepartment("Cardiology");
        doctor1.setRegistrationNumber("REG-101");
        doctor1.setStatus(DoctorStatus.ACTIVE);
        doctor1 = doctorRepository.save(doctor1);

        d2User = new User();
        d2User.setEmail("doc2@test.in");
        d2User.setPasswordHash(passwordEncoder.encode("DocPass@12345"));
        d2User.setRole(Role.DOCTOR);
        d2User.setHospitalId(hospital.getId());
        d2User.setEnabled(true);
        d2User = userRepository.save(d2User);

        doctor2 = new Doctor();
        doctor2.setUser(d2User);
        doctor2.setHospital(hospital);
        doctor2.setName("Dr. Two");
        doctor2.setDepartment("General Medicine");
        doctor2.setRegistrationNumber("REG-202");
        doctor2.setStatus(DoctorStatus.ACTIVE);
        doctor2 = doctorRepository.save(doctor2);

        patientUser = new User();
        patientUser.setPhone("+919900112233");
        patientUser.setRole(Role.PATIENT);
        patientUser.setEnabled(true);
        patientUser = userRepository.save(patientUser);

        Patient pat = new Patient();
        pat.setUser(patientUser);
        pat.setPhone("+919900112233");
        pat.setName("Test Patient");
        pat.setGender("Male");
        pat.setDob(LocalDate.of(1990, 1, 1));
        pat = patientRepository.save(pat);

        doctor1Visit = new Visit();
        doctor1Visit.setPatient(pat);
        doctor1Visit.setDoctor(doctor1);
        doctor1Visit.setHospital(hospital);
        doctor1Visit.setTokenNo(1);
        doctor1Visit.setStatus(VisitStatus.BOOKED);
        doctor1Visit = visitRepository.save(doctor1Visit);
    }

    @Test
    void securityProof_NoTokenReturns401_PatientOnDoctorReturns403_DoctorCrossAccessDenied() throws Exception {
        // 1. No token -> 401
        mockMvc.perform(get("/api/doctor/queue"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error").value("UNAUTHORIZED"));

        // 2. Patient on doctor API -> 403
        String patientJwt = jwtService.generateAccessToken(patientUser);
        mockMvc.perform(get("/api/doctor/queue")
                        .header("Authorization", "Bearer " + patientJwt))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error").value("FORBIDDEN"));

        // 3. Doctor 2 reading Doctor 1's visit -> 403
        String doctor2Jwt = jwtService.generateAccessToken(d2User);
        mockMvc.perform(get("/api/doctor/visits/" + doctor1Visit.getId())
                        .header("Authorization", "Bearer " + doctor2Jwt))
                .andExpect(status().isForbidden());
    }

    @Test
    void suspendedDoctorLockedOutImmediatelyEvenWithValidJwt() throws Exception {
        String doc1Jwt = jwtService.generateAccessToken(d1User);
        String adminJwt = jwtService.generateAccessToken(adminUser);

        // Before suspension -> 200
        mockMvc.perform(get("/api/doctor/queue")
                        .header("Authorization", "Bearer " + doc1Jwt))
                .andExpect(status().isOk());

        // Admin suspends doctor1
        mockMvc.perform(post("/api/admin/doctors/" + doctor1.getId() + "/suspend")
                        .header("Authorization", "Bearer " + adminJwt))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("SUSPENDED"));

        // Immediately rejected on next request with same JWT -> 401
        mockMvc.perform(get("/api/doctor/queue")
                        .header("Authorization", "Bearer " + doc1Jwt))
                .andExpect(status().isUnauthorized());

        // Restore active for other tests
        mockMvc.perform(post("/api/admin/doctors/" + doctor1.getId() + "/approve")
                        .header("Authorization", "Bearer " + adminJwt))
                .andExpect(status().isOk());
    }

    @Test
    void otpSpamReturns429WithRetryAfterHeader() throws Exception {
        String phone = "+919800001122";
        for (int i = 0; i < 3; i++) {
            mockMvc.perform(post("/api/auth/patient/send-otp")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"phone\":\"" + phone + "\"}"))
                    .andExpect(status().isOk());
        }
        mockMvc.perform(post("/api/auth/patient/send-otp")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"phone\":\"" + phone + "\"}"))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().exists("Retry-After"));
    }

    @Test
    void fullEndToEndFlow_OtpConsentBookingInterviewRedAlertReportPrescriptionAndRefreshReuse() throws Exception {
        String phone = "+919877665544";
        // 1. Send OTP
        MvcResult otpRes = mockMvc.perform(post("/api/auth/patient/send-otp")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"phone\":\"" + phone + "\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String devOtp = otpRes.getResponse().getHeader("X-Dev-Otp");
        assertNotNull(devOtp);

        // 2. Verify OTP -> get JWT + refresh cookie
        MvcResult loginRes = mockMvc.perform(post("/api/auth/patient/verify-otp")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"phone\":\"" + phone + "\",\"otp\":\"" + devOtp + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andReturn();
        JsonNode loginJson = objectMapper.readTree(loginRes.getResponse().getContentAsString());
        String patientToken = loginJson.get("accessToken").asText();
        Cookie refreshCookie = loginRes.getResponse().getCookie("refresh_token");
        assertNotNull(refreshCookie);

        // 3. Consent + Profile
        mockMvc.perform(post("/api/patient/consent")
                        .header("Authorization", "Bearer " + patientToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accepted\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.consentGiven").value(true));

        mockMvc.perform(put("/api/patient/profile")
                        .header("Authorization", "Bearer " + patientToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Aarav Mehta",
                                  "gender": "Male",
                                  "dob": "1972-04-10",
                                  "email": "aarav@example.in",
                                  "allergies": "Penicillin",
                                  "chronicConditions": "Diabetes"
                                }
                                """))
                .andExpect(status().isOk());

        // 4. Book visit with Doctor 1
        MvcResult visitRes = mockMvc.perform(post("/api/patient/visits")
                        .header("Authorization", "Bearer " + patientToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"hospitalId\":" + hospital.getId() + ",\"doctorId\":" + doctor1.getId() + ",\"language\":\"Hinglish\"}"))
                .andExpect(status().isOk())
                .andReturn();
        long visitId = objectMapper.readTree(visitRes.getResponse().getContentAsString()).get("visitId").asLong();

        // 5. AI interview -> Chest pain with sweating triggers Red Alert
        mockMvc.perform(post("/api/patient/visits/" + visitId + "/interview")
                        .header("Authorization", "Bearer " + patientToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"message\":\"Mujhe seene mein tez dard ho raha hai aur paseena aa raha hai\",\"language\":\"Hinglish\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.redFlag").value(true))
                .andExpect(jsonPath("$.interviewComplete").value(true));

        // 6. Upload PDF report (valid %PDF- magic bytes)
        MockMultipartFile pdfFile = new MockMultipartFile(
                "file", "lab.pdf", "application/pdf", "%PDF-1.4\nSample lab report".getBytes());
        mockMvc.perform(multipart("/api/patient/visits/" + visitId + "/reports")
                        .file(pdfFile)
                        .header("Authorization", "Bearer " + patientToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.flaggedValues", hasSize(greaterThan(0))));

        // 7. Doctor reviews queue (red-alert patient pinned first), edits summary, writes prescription with Penicillin warning
        String doc1Jwt = jwtService.generateAccessToken(d1User);
        mockMvc.perform(get("/api/doctor/queue")
                        .header("Authorization", "Bearer " + doc1Jwt))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.queue[0].visitId").value(visitId))
                .andExpect(jsonPath("$.queue[0].redFlag").value(true));

        mockMvc.perform(put("/api/doctor/visits/" + visitId + "/summary")
                        .header("Authorization", "Bearer " + doc1Jwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"summaryEdited\":\"Confirmed acute cardiac triage\",\"consultationNotes\":\"ECG ordered immediately\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/doctor/visits/" + visitId + "/prescription")
                        .header("Authorization", "Bearer " + doc1Jwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "medicines": [
                                    {"name": "Amoxicillin 500mg", "dose": "500mg", "frequency": "BD", "duration": "5 days", "instructions": "Test allergy warning"}
                                  ],
                                  "advice": "Urgent ECG and cardiology follow-up",
                                  "followUpDate": "2026-12-15"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.allergyWarnings", hasSize(1)));

        // 8. Patient downloads Prescription PDF
        mockMvc.perform(get("/api/patient/visits/" + visitId + "/prescription/pdf")
                        .header("Authorization", "Bearer " + patientToken))
                .andExpect(status().isOk())
                .andExpect(content().contentType(MediaType.APPLICATION_PDF));

        // 9. Refresh token rotation & reuse detection
        MvcResult refreshRes = mockMvc.perform(post("/api/auth/refresh")
                        .cookie(refreshCookie))
                .andExpect(status().isOk())
                .andReturn();
        Cookie rotatedCookie = refreshRes.getResponse().getCookie("refresh_token");
        assertNotNull(rotatedCookie);

        // Reusing old revoked cookie must fail with 401 and revoke all sessions
        mockMvc.perform(post("/api/auth/refresh")
                        .cookie(refreshCookie))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(post("/api/auth/refresh")
                        .cookie(rotatedCookie))
                .andExpect(status().isUnauthorized());
    }
}
