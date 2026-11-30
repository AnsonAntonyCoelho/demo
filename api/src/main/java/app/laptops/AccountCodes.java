package app.laptops;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class AccountCodes {
    static final String VERIFY = "verify";
    static final String RESET = "reset";
    private static final SecureRandom RANDOM = new SecureRandom();
    private final JdbcTemplate db;
    private final AccountMail mail;
    private final byte[] secret;

    AccountCodes(JdbcTemplate db, AccountMail mail, @Value("${ACCOUNT_CODE_SECRET:}") String configured) {
        this.db = db;
        this.mail = mail;
        if (mail.isSmtp() && configured.length() < 32) {
            throw new IllegalStateException("Set ACCOUNT_CODE_SECRET to at least 32 characters with SMTP enabled.");
        }
        secret = configured.isBlank() ? random(32) : configured.getBytes(StandardCharsets.UTF_8);
    }

    enum Delivery { SENT, LOCAL, SKIPPED, UNAVAILABLE }

    @Transactional
    Delivery send(String email, String purpose) {
        List<Long> accounts = db.queryForList("select id from accounts where email=? and verified=? for update",
            Long.class, email, purpose.equals(RESET));
        if (accounts.isEmpty()) return Delivery.SKIPPED;
        long account = accounts.getFirst();
        Instant now = Instant.now();
        var recent = db.queryForList(
            "select created_at from account_codes where account_id=? and purpose=? and created_at>=? order by created_at desc",
            Timestamp.class, account, purpose, Timestamp.from(now.minusSeconds(3600)));
        if (recent.size() >= 5 || (!recent.isEmpty() && recent.getFirst().toInstant().isAfter(now.minusSeconds(60)))) return Delivery.SKIPPED;
        String code = purpose.equals(RESET) ? String.format(java.util.Locale.ROOT, "%06d", RANDOM.nextInt(1000000))
            : HexFormat.of().formatHex(random(32));
        db.update("update account_codes set used=true where account_id=? and purpose=? and used=false", account, purpose);
        db.update("delete from account_codes where account_id=? and expires_at<? and created_at<?",
            account, Timestamp.from(now), Timestamp.from(now.minusSeconds(3600)));
        db.update("insert into account_codes(account_id,purpose,digest,created_at,expires_at) values (?,?,?,?,?)",
            account, purpose, digest(purpose, email, code), Timestamp.from(now),
            Timestamp.from(now.plusSeconds(purpose.equals(RESET) ? 600 : 86400)));
        mail.deliver(email, purpose, code);
        return mail.isSmtp() ? Delivery.SENT : Delivery.LOCAL;
    }

    record Code(long id, String digest, int attempts) {}

    @Transactional
    boolean redeem(String email, String purpose, String value, String newPassword) {
        List<Long> accounts = db.queryForList("select id from accounts where email=? and verified=? for update",
            Long.class, email, purpose.equals(RESET));
        if (accounts.isEmpty()) return false;
        long account = accounts.getFirst();
        var codes = db.query("""
            select id,digest,attempts from account_codes where account_id=? and purpose=?
            and used=false and expires_at>? order by id desc limit 1
            """, (row, index) -> new Code(row.getLong("id"), row.getString("digest"), row.getInt("attempts")),
            account, purpose, Timestamp.from(Instant.now()));
        if (codes.isEmpty() || codes.getFirst().attempts() >= 5) return false;
        Code code = codes.getFirst();
        if (!MessageDigest.isEqual(HexFormat.of().parseHex(code.digest()),
                HexFormat.of().parseHex(digest(purpose, email, value)))) {
            if (purpose.equals(RESET)) db.update("update account_codes set attempts=attempts+1 where id=?", code.id());
            return false;
        }
        db.update("update account_codes set used=true where id=?", code.id());
        if (purpose.equals(VERIFY)) db.update("update accounts set verified=true where id=?", account);
        else db.update("update accounts set password_hash=? where id=?", Passwords.hash(newPassword), account);
        return true;
    }

    private String digest(String purpose, String email, String code) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal((purpose + "\n" + email + "\n" + code).getBytes(StandardCharsets.UTF_8)));
        } catch (java.security.GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    private static byte[] random(int length) {
        byte[] bytes = new byte[length];
        RANDOM.nextBytes(bytes);
        return bytes;
    }
}
