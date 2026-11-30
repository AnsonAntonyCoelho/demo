package app.laptops;

import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

final class Passwords {
    private static final Argon2PasswordEncoder ARGON2 = Argon2PasswordEncoder.defaultsForSpringSecurity_v5_8();
    private static final BCryptPasswordEncoder LEGACY = new BCryptPasswordEncoder();

    private Passwords() {}

    static String hash(String password) {
        return ARGON2.encode(password);
    }

    static boolean matches(String password, String hash) {
        return hash.startsWith("$argon2") ? ARGON2.matches(password, hash) : LEGACY.matches(password, hash);
    }
}
