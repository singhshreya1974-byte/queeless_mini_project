package in.queueless.config;

import in.queueless.entity.Doctor;
import in.queueless.entity.DoctorStatus;
import in.queueless.entity.Patient;
import in.queueless.entity.Role;
import in.queueless.entity.User;
import in.queueless.repository.DoctorRepository;
import in.queueless.repository.PatientRepository;
import in.queueless.repository.UserRepository;
import in.queueless.security.JwtService;
import in.queueless.security.UserPrincipal;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;

import java.util.Arrays;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Configuration
@EnableWebSocketMessageBroker
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

    private static final Pattern PATIENT_TOPIC = Pattern.compile("^/topic/patient/(\\d+)/.*");
    private static final Pattern DOCTOR_TOPIC = Pattern.compile("^/topic/doctor/(\\d+)/.*");
    private static final Pattern HOSPITAL_TOPIC = Pattern.compile("^/topic/hospital/(\\d+)/.*");

    private final JwtService jwtService;
    private final UserRepository userRepository;
    private final DoctorRepository doctorRepository;
    private final PatientRepository patientRepository;
    private final String corsOrigins;

    public WebSocketConfig(
            JwtService jwtService,
            UserRepository userRepository,
            DoctorRepository doctorRepository,
            PatientRepository patientRepository,
            @Value("${app.security.cors-origins:http://localhost:3000,http://localhost:5173}") String corsOrigins) {
        this.jwtService = jwtService;
        this.userRepository = userRepository;
        this.doctorRepository = doctorRepository;
        this.patientRepository = patientRepository;
        this.corsOrigins = corsOrigins;
    }

    @Override
    public void configureMessageBroker(MessageBrokerRegistry registry) {
        registry.enableSimpleBroker("/topic", "/queue");
        registry.setApplicationDestinationPrefixes("/app");
    }

    @Override
    public void registerStompEndpoints(StompEndpointRegistry registry) {
        String[] origins = Arrays.stream(corsOrigins.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty() && !"*".equals(s))
                .toArray(String[]::new);
        registry.addEndpoint("/ws").setAllowedOrigins(origins);
    }

    @Override
    public void configureClientInboundChannel(ChannelRegistration registration) {
        registration.interceptors(new ChannelInterceptor() {
            @Override
            public Message<?> preSend(Message<?> message, MessageChannel channel) {
                StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
                if (accessor == null) return message;

                if (StompCommand.CONNECT.equals(accessor.getCommand())) {
                    String authHeader = accessor.getFirstNativeHeader("Authorization");
                    if (authHeader == null || !authHeader.startsWith("Bearer ")) {
                        throw new AccessDeniedException("Missing Bearer token on STOMP CONNECT");
                    }
                    Long userId = jwtService.validateAndExtractUserId(authHeader.substring(7).trim());
                    if (userId == null) {
                        throw new AccessDeniedException("Invalid JWT on STOMP CONNECT");
                    }
                    User user = userRepository.findById(userId)
                            .filter(User::isEnabled)
                            .orElseThrow(() -> new AccessDeniedException("User disabled or not found"));
                    if (user.getRole() == Role.DOCTOR) {
                        Doctor doc = doctorRepository.findByUserId(user.getId())
                                .filter(d -> d.getStatus() == DoctorStatus.ACTIVE)
                                .orElseThrow(() -> new AccessDeniedException("Doctor account not active"));
                    }
                    UserPrincipal principal = new UserPrincipal(user);
                    accessor.setUser(new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities()));
                } else if (StompCommand.SUBSCRIBE.equals(accessor.getCommand())) {
                    String dest = accessor.getDestination();
                    if (!(accessor.getUser() instanceof UsernamePasswordAuthenticationToken authToken)
                            || !(authToken.getPrincipal() instanceof UserPrincipal principal)) {
                        throw new AccessDeniedException("Unauthenticated STOMP subscription");
                    }
                    verifyTopicAccess(dest, principal);
                }
                return message;
            }
        });
    }

    private void verifyTopicAccess(String destination, UserPrincipal principal) {
        if (destination == null) {
            throw new AccessDeniedException("Missing destination");
        }
        Matcher patientMatch = PATIENT_TOPIC.matcher(destination);
        if (patientMatch.matches()) {
            long targetPatientId = Long.parseLong(patientMatch.group(1));
            if (principal.getRole() != Role.PATIENT) {
                throw new AccessDeniedException("Only owning patient may subscribe to patient topic");
            }
            Patient p = patientRepository.findByUserId(principal.getId())
                    .orElseThrow(() -> new AccessDeniedException("Patient profile not found"));
            if (!p.getId().equals(targetPatientId)) {
                throw new AccessDeniedException("Cannot subscribe to another patient's topic");
            }
            return;
        }

        Matcher doctorMatch = DOCTOR_TOPIC.matcher(destination);
        if (doctorMatch.matches()) {
            long targetDoctorId = Long.parseLong(doctorMatch.group(1));
            if (principal.getRole() != Role.DOCTOR) {
                throw new AccessDeniedException("Only owning doctor may subscribe to doctor topic");
            }
            Doctor d = doctorRepository.findByUserId(principal.getId())
                    .orElseThrow(() -> new AccessDeniedException("Doctor profile not found"));
            if (!d.getId().equals(targetDoctorId)) {
                throw new AccessDeniedException("Cannot subscribe to another doctor's topic");
            }
            return;
        }

        Matcher hospitalMatch = HOSPITAL_TOPIC.matcher(destination);
        if (hospitalMatch.matches()) {
            long targetHospitalId = Long.parseLong(hospitalMatch.group(1));
            if (principal.getRole() == Role.SUPER_ADMIN) {
                return;
            }
            if (principal.getRole() == Role.HOSPITAL_ADMIN && Long.valueOf(targetHospitalId).equals(principal.getHospitalId())) {
                return;
            }
            throw new AccessDeniedException("Cannot subscribe to another hospital's alerts");
        }

        throw new AccessDeniedException("Subscription to unrecognized topic denied");
    }
}
