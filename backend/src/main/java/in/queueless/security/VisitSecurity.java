package in.queueless.security;

import in.queueless.entity.Doctor;
import in.queueless.entity.Report;
import in.queueless.entity.Role;
import in.queueless.entity.Visit;
import in.queueless.repository.DoctorRepository;
import in.queueless.repository.ReportRepository;
import in.queueless.repository.VisitRepository;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;

@Component("visitSecurity")
public class VisitSecurity {

    private final VisitRepository visitRepository;
    private final ReportRepository reportRepository;
    private final DoctorRepository doctorRepository;

    public VisitSecurity(
            VisitRepository visitRepository,
            ReportRepository reportRepository,
            DoctorRepository doctorRepository) {
        this.visitRepository = visitRepository;
        this.reportRepository = reportRepository;
        this.doctorRepository = doctorRepository;
    }

    public boolean isPatientVisitOwner(Long visitId, Authentication auth) {
        if (auth == null || !(auth.getPrincipal() instanceof UserPrincipal principal)) {
            return false;
        }
        return visitRepository.findByIdAndPatientUserId(visitId, principal.getId()).isPresent();
    }

    public boolean isDoctorVisitOwner(Long visitId, Authentication auth) {
        if (auth == null || !(auth.getPrincipal() instanceof UserPrincipal principal)) {
            return false;
        }
        return visitRepository.findByIdAndDoctorUserId(visitId, principal.getId()).isPresent();
    }

    public boolean isVisitOwner(Long visitId, Authentication auth) {
        return isPatientVisitOwner(visitId, auth) || isDoctorVisitOwner(visitId, auth);
    }

    public boolean isReportOwner(Long reportId, Authentication auth) {
        if (auth == null || !(auth.getPrincipal() instanceof UserPrincipal principal)) {
            return false;
        }
        Report report = reportRepository.findById(reportId).orElse(null);
        if (report == null) {
            return true; // Let service throw 404
        }
        Visit visit = report.getVisit();
        if (principal.getRole() == Role.PATIENT) {
            return report.getPatient().getUser().getId().equals(principal.getId());
        }
        if (principal.getRole() == Role.DOCTOR) {
            return visit.getDoctor().getUser().getId().equals(principal.getId());
        }
        return false;
    }

    public boolean isSameHospitalDoctor(Long doctorId, Authentication auth) {
        if (auth == null || !(auth.getPrincipal() instanceof UserPrincipal principal)) {
            return false;
        }
        if (principal.getRole() == Role.SUPER_ADMIN) {
            return true;
        }
        if (principal.getRole() != Role.HOSPITAL_ADMIN || principal.getHospitalId() == null) {
            return false;
        }
        Doctor doctor = doctorRepository.findById(doctorId).orElse(null);
        if (doctor == null) {
            return true; // Let service throw 404
        }
        return doctor.getHospital().getId().equals(principal.getHospitalId());
    }
}
