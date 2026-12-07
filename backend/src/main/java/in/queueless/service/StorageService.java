package in.queueless.service;

import org.springframework.core.io.Resource;
import org.springframework.web.multipart.MultipartFile;

public interface StorageService {
    String storeValidatedReport(MultipartFile file);
    String storeGeneratedBytes(byte[] content, String filename);
    Resource loadAsResource(String relativePath);
    java.io.File resolveFile(String relativePath);
    void deleteFileIfExists(String relativePath);
}
