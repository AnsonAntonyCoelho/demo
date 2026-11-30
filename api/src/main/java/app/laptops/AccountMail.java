package app.laptops;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;

@Service
class AccountMail {
    private static final org.slf4j.Logger LOG = LoggerFactory.getLogger(AccountMail.class);
    private final JavaMailSender smtp;
    private final String from;
    private final String origin;

    AccountMail(ObjectProvider<JavaMailSender> smtp, @Value("${ACCOUNT_MAIL_FROM:}") String from,
                @Value("${app.origin:${APP_ORIGIN:http://127.0.0.1:5173}}") String origin) {
        this.smtp = smtp.getIfAvailable();
        this.from = from;
        this.origin = origin.replaceAll("/+$", "");
        if (isSmtp() && from.isBlank()) throw new IllegalStateException("Set ACCOUNT_MAIL_FROM with SMTP enabled.");
    }

    boolean isSmtp() { return smtp != null; }

    void deliver(String email, String purpose, String code) {
        boolean verify = AccountCodes.VERIFY.equals(purpose);
        String value = verify ? origin + "/?verify=" + code + "&email=" + URLEncoder.encode(email, StandardCharsets.UTF_8) : code;
        if (!isSmtp()) {
            LOG.info("Local Demo UI {} for {}: {}", purpose, email, value);
            return;
        }
        var message = new SimpleMailMessage();
        message.setFrom(from);
        message.setTo(email);
        message.setSubject(verify ? "Verify your Demo UI email" : "Reset your Demo UI password");
        message.setText(verify ? "Open this link to verify your email within 24 hours:\n" + value
            : "Your password reset code is " + value + ". It expires in 10 minutes.");
        try {
            smtp.send(message);
        } catch (MailException error) {
            LOG.warn("Account email delivery failed: {}", error.getClass().getSimpleName());
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Email delivery is temporarily unavailable.");
        }
    }
}
