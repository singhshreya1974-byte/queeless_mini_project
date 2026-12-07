package in.queueless.service;

import in.queueless.entity.AuditLog;
import in.queueless.repository.AuditLogRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuditService {

    private final AuditLogRepository auditLogRepository;

    public AuditService(AuditLogRepository auditLogRepository) {
        this.auditLogRepository = auditLogRepository;
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void log(Long userId, String role, String action, Long patientId, Long visitId, String ip, String details) {
        AuditLog entry = new AuditLog();
        entry.setUserId(userId);
        entry.setRole(role);
        entry.setAction(action);
        entry.setPatientId(patientId);
        entry.setVisitId(visitId);
        entry.setIp(ip);
        entry.setDetails(details != null && details.length() > 500 ? details.substring(0, 500) : details);
        auditLogRepository.save(entry);
    }
}
