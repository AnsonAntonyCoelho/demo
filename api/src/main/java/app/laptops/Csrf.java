package app.laptops;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Map;
import java.util.Set;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@RestController
class Csrf {
    private static final String TOKEN = Csrf.class.getName();
    private static final SecureRandom RANDOM = new SecureRandom();

    @GetMapping("/api/auth/csrf")
    Map<String, String> token(HttpServletRequest request, HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-store");
        var session = request.getSession();
        synchronized (session) {
            if (session.getAttribute(TOKEN) instanceof String value) return Map.of("token", value);
            byte[] random = new byte[32];
            RANDOM.nextBytes(random);
            String value = Base64.getUrlEncoder().withoutPadding().encodeToString(random);
            session.setAttribute(TOKEN, value);
            return Map.of("token", value);
        }
    }

    @Configuration
    static class Protection implements WebMvcConfigurer {
        private static final Set<String> READ = Set.of("GET", "HEAD", "OPTIONS");

        @Override
        public void addInterceptors(InterceptorRegistry registry) {
            registry.addInterceptor(new HandlerInterceptor() {
                @Override
                public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
                    if (READ.contains(request.getMethod())) return true;
                    var session = request.getSession(false);
                    String supplied = request.getHeader("X-XSRF-TOKEN");
                    if (session == null || !(session.getAttribute(TOKEN) instanceof String expected) || supplied == null
                            || !MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), supplied.getBytes(StandardCharsets.UTF_8))) {
                        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "The request security token expired. Try again.");
                    }
                    return true;
                }
            }).addPathPatterns("/api/**");
        }
    }
}
