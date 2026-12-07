package in.queueless.service;

import in.queueless.exception.BadRequestException;
import in.queueless.exception.ResourceNotFoundException;
import jakarta.annotation.PostConstruct;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.springframework.core.io.UrlResource;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.MalformedURLException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardCopyOption;
import java.util.UUID;

@Service
public class LocalDiskStorageService implements StorageService {

    private static final long MAX_BYTES = 10L * 1024L * 1024L;
    private final Path rootLocation;

    public LocalDiskStorageService(@Value("${app.storage.path:/app/storage}") String storagePath) {
        this.rootLocation = Paths.get(storagePath).toAbsolutePath().normalize();
    }

    @PostConstruct
    public void init() throws IOException {
        Files.createDirectories(rootLocation);
        Files.createDirectories(rootLocation.resolve("reports"));
        Files.createDirectories(rootLocation.resolve("prescriptions"));

        Path sampleTarget = rootLocation.resolve("sample-lab-report.txt");
        if (!Files.exists(sampleTarget)) {
            ClassPathResource res = new ClassPathResource("sample-lab-report.txt");
            if (res.exists()) {
                try (InputStream in = res.getInputStream()) {
                    Files.copy(in, sampleTarget, StandardCopyOption.REPLACE_EXISTING);
                }
            }
        }
    }

    @Override
    public String storeValidatedReport(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new BadRequestException("File is empty");
        }
        if (file.getSize() > MAX_BYTES) {
            throw new BadRequestException("File exceeds 10 MB limit");
        }
        try {
            byte[] header = new byte[8];
            int read;
            try (InputStream in = file.getInputStream()) {
                read = in.read(header);
            }
            String ext = detectExtensionByMagicBytes(header, read);
            if (ext == null) {
                throw new BadRequestException("Unsupported file content. Only PDF, JPG, and PNG reports are allowed.");
            }
            String relPath = "reports/" + UUID.randomUUID() + ext;
            Path dest = resolveSafe(relPath);
            try (InputStream in = file.getInputStream()) {
                Files.copy(in, dest, StandardCopyOption.REPLACE_EXISTING);
            }
            return relPath;
        } catch (IOException ex) {
            throw new IllegalStateException("Failed to store uploaded report", ex);
        }
    }

    @Override
    public String storeGeneratedBytes(byte[] content, String filename) {
        try {
            String safeName = Paths.get(filename).getFileName().toString();
            String relPath = "prescriptions/" + safeName;
            Path dest = resolveSafe(relPath);
            Files.write(dest, content);
            return relPath;
        } catch (IOException ex) {
            throw new IllegalStateException("Failed to write generated file", ex);
        }
    }

    @Override
    public Resource loadAsResource(String relativePath) {
        try {
            Path file = resolveSafe(relativePath);
            Resource resource = new UrlResource(file.toUri());
            if (resource.exists() && resource.isReadable()) {
                return resource;
            }
            throw new ResourceNotFoundException("File not found");
        } catch (MalformedURLException ex) {
            throw new ResourceNotFoundException("Invalid file path");
        }
    }

    @Override
    public File resolveFile(String relativePath) {
        return resolveSafe(relativePath).toFile();
    }

    @Override
    public void deleteFileIfExists(String relativePath) {
        if (relativePath == null || relativePath.isBlank()) return;
        try {
            Files.deleteIfExists(resolveSafe(relativePath));
        } catch (IOException ignored) {
            // Best effort cleanup
        }
    }

    private Path resolveSafe(String relativePath) {
        Path resolved = rootLocation.resolve(relativePath).normalize();
        if (!resolved.startsWith(rootLocation)) {
            throw new BadRequestException("Invalid storage path");
        }
        return resolved;
    }

    public static String detectExtensionByMagicBytes(byte[] header, int len) {
        if (len >= 4 && header[0] == '%' && header[1] == 'P' && header[2] == 'D' && header[3] == 'F') {
            return ".pdf";
        }
        if (len >= 3 && (header[0] & 0xFF) == 0xFF && (header[1] & 0xFF) == 0xD8 && (header[2] & 0xFF) == 0xFF) {
            return ".jpg";
        }
        if (len >= 4 && (header[0] & 0xFF) == 0x89 && header[1] == 'P' && header[2] == 'N' && header[3] == 'G') {
            return ".png";
        }
        return null;
    }
}
