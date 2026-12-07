package in.queueless.entity;

import jakarta.persistence.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Entity
@Table(name = "interviews")
public class Interview {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @OneToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "visit_id", nullable = false, unique = true)
    private Visit visit;

    @Column(nullable = false, length = 32)
    private String language = "English";

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private List<Map<String, Object>> transcript = new ArrayList<>();

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "structured_json", nullable = false, columnDefinition = "jsonb")
    private Map<String, Object> structuredJson = new HashMap<>();

    @Column(name = "ai_summary", columnDefinition = "TEXT")
    private String aiSummary;

    @Column(name = "summary_edited", columnDefinition = "TEXT")
    private String summaryEdited;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "suggested_tests", nullable = false, columnDefinition = "jsonb")
    private List<Map<String, Object>> suggestedTests = new ArrayList<>();

    @Column(name = "turns_count", nullable = false)
    private Integer turnsCount = 0;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Visit getVisit() { return visit; }
    public void setVisit(Visit visit) { this.visit = visit; }
    public String getLanguage() { return language; }
    public void setLanguage(String language) { this.language = language; }
    public List<Map<String, Object>> getTranscript() { return transcript; }
    public void setTranscript(List<Map<String, Object>> transcript) { this.transcript = transcript; }
    public Map<String, Object> getStructuredJson() { return structuredJson; }
    public void setStructuredJson(Map<String, Object> structuredJson) { this.structuredJson = structuredJson; }
    public String getAiSummary() { return aiSummary; }
    public void setAiSummary(String aiSummary) { this.aiSummary = aiSummary; }
    public String getSummaryEdited() { return summaryEdited; }
    public void setSummaryEdited(String summaryEdited) { this.summaryEdited = summaryEdited; }
    public List<Map<String, Object>> getSuggestedTests() { return suggestedTests; }
    public void setSuggestedTests(List<Map<String, Object>> suggestedTests) { this.suggestedTests = suggestedTests; }
    public Integer getTurnsCount() { return turnsCount; }
    public void setTurnsCount(Integer turnsCount) { this.turnsCount = turnsCount; }
}
