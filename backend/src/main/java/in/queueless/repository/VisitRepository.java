package in.queueless.repository;

import in.queueless.entity.Visit;
import in.queueless.entity.VisitStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface VisitRepository extends JpaRepository<Visit, Long> {

    List<Visit> findByPatientIdOrderByCreatedAtDesc(Long patientId);

    List<Visit> findByDoctorIdAndStatusInOrderByPriorityDescTokenNoAsc(Long doctorId, Collection<VisitStatus> statuses);

    List<Visit> findByDoctorIdOrderByCreatedAtDesc(Long doctorId);

    List<Visit> findByHospitalIdAndCreatedAtAfterOrderByCreatedAtDesc(Long hospitalId, Instant since);

    List<Visit> findByHospitalIdAndRedFlagTrueOrderByCreatedAtDesc(Long hospitalId);

    List<Visit> findByStatusAndCreatedAtBefore(VisitStatus status, Instant cutoff);

    @Query("SELECT COALESCE(MAX(v.tokenNo), 0) FROM Visit v WHERE v.doctor.id = :doctorId AND v.createdAt >= :dayStart")
    Integer findMaxTokenNoForDoctorSince(@Param("doctorId") Long doctorId, @Param("dayStart") Instant dayStart);

    @Query("SELECT COUNT(v) FROM Visit v WHERE v.doctor.id = :doctorId AND v.status IN :statuses")
    long countActiveQueueForDoctor(@Param("doctorId") Long doctorId, @Param("statuses") Collection<VisitStatus> statuses);

    Optional<Visit> findByIdAndPatientUserId(Long id, Long userId);

    Optional<Visit> findByIdAndDoctorUserId(Long id, Long userId);
}
