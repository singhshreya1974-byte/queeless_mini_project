package in.queueless.repository;

import in.queueless.entity.AuditLog;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface AuditLogRepository extends JpaRepository<AuditLog, Long> {

    @Query("SELECT a FROM AuditLog a WHERE (:action IS NULL OR a.action = :action) " +
           "AND (:role IS NULL OR a.role = :role) " +
           "ORDER BY a.createdAt DESC")
    Page<AuditLog> findFiltered(@Param("action") String action, @Param("role") String role, Pageable pageable);
}
