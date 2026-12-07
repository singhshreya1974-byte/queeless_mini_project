package in.queueless.controller;

import in.queueless.entity.Doctor;
import in.queueless.entity.DoctorStatus;
import in.queueless.entity.Hospital;
import in.queueless.exception.ResourceNotFoundException;
import in.queueless.repository.DoctorRepository;
import in.queueless.repository.HospitalRepository;
import in.queueless.repository.VisitRepository;
import in.queueless.service.QueueService;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/hospitals")
public class HospitalPublicController {

    private final HospitalRepository hospitalRepository;
    private final DoctorRepository doctorRepository;
    private final VisitRepository visitRepository;

    public HospitalPublicController(
            HospitalRepository hospitalRepository,
            DoctorRepository doctorRepository,
            VisitRepository visitRepository) {
        this.hospitalRepository = hospitalRepository;
        this.doctorRepository = doctorRepository;
        this.visitRepository = visitRepository;
    }

    @GetMapping
    public List<Hospital> listHospitals() {
        return hospitalRepository.findAll();
    }

    @GetMapping("/{hospitalId}")
    public Hospital getHospital(@PathVariable Long hospitalId) {
        return hospitalRepository.findById(hospitalId)
                .orElseThrow(() -> new ResourceNotFoundException("Hospital not found"));
    }

    @GetMapping("/{hospitalId}/doctors")
    @org.springframework.transaction.annotation.Transactional(readOnly = true)
    public List<Map<String, Object>> listHospitalDoctors(
            @PathVariable Long hospitalId,
            @RequestParam(required = false) String department) {
        if (!hospitalRepository.existsById(hospitalId)) {
            throw new ResourceNotFoundException("Hospital not found");
        }
        List<Doctor> doctors = (department != null && !department.isBlank())
                ? doctorRepository.findByHospitalIdAndDepartmentAndStatus(hospitalId, department, DoctorStatus.ACTIVE)
                : doctorRepository.findByHospitalIdAndStatusOrderByDepartmentAscNameAsc(hospitalId, DoctorStatus.ACTIVE);

        return doctors.stream().map(d -> {
            long queueLen = visitRepository.countActiveQueueForDoctor(d.getId(), QueueService.ACTIVE_QUEUE_STATUSES);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", d.getId());
            m.put("hospitalId", d.getHospital().getId());
            m.put("name", d.getName());
            m.put("department", d.getDepartment());
            m.put("avgConsultMinutes", d.getAvgConsultMinutes());
            m.put("queueLength", queueLen);
            m.put("estimatedWaitMinutes", queueLen * d.getAvgConsultMinutes());
            m.put("schedule", d.getSchedule());
            m.put("available", true);
            return m;
        }).toList();
    }
}
