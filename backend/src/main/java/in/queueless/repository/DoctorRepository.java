package in.queueless.repository;

import in.queueless.entity.Doctor;
import in.queueless.entity.DoctorStatus;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface DoctorRepository extends JpaRepository<Doctor, Long> {
    Optional<Doctor> findByUserId(Long userId);
    List<Doctor> findByHospitalIdAndStatusOrderByDepartmentAscNameAsc(Long hospitalId, DoctorStatus status);
    List<Doctor> findByHospitalIdOrderByStatusAscNameAsc(Long hospitalId);
    List<Doctor> findByHospitalIdAndDepartmentAndStatus(Long hospitalId, String department, DoctorStatus status);
    boolean existsByRegistrationNumber(String registrationNumber);
}
