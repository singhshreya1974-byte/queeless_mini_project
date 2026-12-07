package in.queueless.repository;

import in.queueless.entity.Report;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface ReportRepository extends JpaRepository<Report, Long> {
    List<Report> findByVisitIdOrderByCreatedAtDesc(Long visitId);
    List<Report> findByPatientIdOrderByCreatedAtDesc(Long patientId);
}
