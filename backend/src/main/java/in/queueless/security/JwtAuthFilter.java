package in.queueless.security;

import in.queueless.entity.Doctor;
import in.queueless.entity.DoctorStatus;
import in.queueless.entity.Role;
import in.queueless.entity.User;
import in.queueless.repository.DoctorRepository;
import in.queueless.repository.UserRepository;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.Optional;

public class JwtAuthFilter extends OncePerRequestFilter {

    private final JwtService jwtService;
    private final UserRepository userRepository;
    private final DoctorRepository doctorRepository;

    public JwtAuthFilter(JwtService jwtService, UserRepository userRepository, DoctorRepository doctorRepository) {
        this.jwtService = jwtService;
        this.userRepository = userRepository;
        this.doctorRepository = doctorRepository;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {
        String header = request.getHeader(HttpHeaders.AUTHORIZATION);
        if (header == null || !header.startsWith("Bearer ")) {
            filterChain.doFilter(request, response);
            return;
        }

        String token = header.substring(7).trim();
        Long userId = jwtService.validateAndExtractUserId(token);
        if (userId == null) {
            filterChain.doFilter(request, response);
            return;
        }

        Optional<User> userOpt = userRepository.findById(userId);
        if (userOpt.isEmpty() || !userOpt.get().isEnabled()) {
            filterChain.doFilter(request, response);
            return;
        }

        User user = userOpt.get();
        if (user.getRole() == Role.DOCTOR) {
            Optional<Doctor> docOpt = doctorRepository.findByUserId(user.getId());
            if (docOpt.isEmpty() || docOpt.get().getStatus() != DoctorStatus.ACTIVE) {
                filterChain.doFilter(request, response);
                return;
            }
        }

        UserPrincipal principal = new UserPrincipal(user);
        UsernamePasswordAuthenticationToken auth = new UsernamePasswordAuthenticationToken(
                principal, null, principal.getAuthorities());
        auth.setDetails(new WebAuthenticationDetailsSource().buildDetails(request));
        SecurityContextHolder.getContext().setAuthentication(auth);

        filterChain.doFilter(request, response);
    }
}
