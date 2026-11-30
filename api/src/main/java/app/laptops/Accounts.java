package app.laptops;

import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api")
class Accounts {
    private final JdbcTemplate db;
    private final AccountCodes codes;
    private final String dummyHash = Passwords.hash("unused password");

    private final Catalog catalog;

    Accounts(JdbcTemplate db, AccountCodes codes, Catalog catalog) {
        this.db = db;
        this.codes = codes;
        this.catalog = catalog;
    }

    record Credentials(String name, String email, String password) {}
    record User(long id, String name, String email, String role) {}
    record Account(User user, String hash, boolean verified) {}
    record CodeRequest(String email, String code, String password) {}

    @PostMapping(path = "/auth/register", consumes = "application/json")
    Map<String, String> register(@RequestBody Credentials data) {
        String name = data.name() == null ? "" : data.name().strip();
        String email = email(data.email());
        if (name.isEmpty() || name.length() > 80 || !validPassword(data.password())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a name and a password of at least 8 characters and at most 72 bytes.");
        }
        try {
            db.update("insert into accounts(email, display_name, password_hash, verified) values (?,?,?,false)",
                email, name, Passwords.hash(data.password()));
        } catch (DuplicateKeyException error) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "An account already uses that email.");
        }
        return Map.of("message", verificationMessage(sendVerification(email)));
    }

    @PostMapping(path = "/auth/login", consumes = "application/json")
    User login(@RequestBody Credentials data, HttpServletRequest request) {
        List<Account> matches = find(email(data.email()));
        String password = data.password();
        String hash = matches.isEmpty() ? dummyHash : matches.getFirst().hash();
        if (password == null || password.getBytes(StandardCharsets.UTF_8).length > 72
                || !Passwords.matches(password, hash) || matches.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Email or password is incorrect.");
        }
        if (!matches.getFirst().verified()) {
            var delivery = sendVerification(matches.getFirst().user().email());
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                "Verify your email before signing in. " + verificationMessage(delivery));
        }
        return signIn(request, matches.getFirst());
    }

    private AccountCodes.Delivery sendVerification(String email) {
        try {
            return codes.send(email, AccountCodes.VERIFY);
        } catch (ResponseStatusException error) {
            if (!error.getStatusCode().equals(HttpStatus.SERVICE_UNAVAILABLE)) throw error;
            return AccountCodes.Delivery.UNAVAILABLE;
        }
    }

    private String verificationMessage(AccountCodes.Delivery delivery) {
        return switch (delivery) {
            case SENT -> "We sent a verification link to your email.";
            case LOCAL -> "A verification link was created for local testing. Email delivery is not set up.";
            case SKIPPED -> "Check your email for the most recent verification link.";
            case UNAVAILABLE -> "We couldn’t send a verification email right now. Try resending the link in a moment.";
        };
    }

    private String email(String input) {
        String email = input == null ? "" : input.strip().toLowerCase(Locale.ROOT);
        if (email.length() > 254 || !email.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid email address.");
        }
        return email;
    }

    @PostMapping(path = "/auth/resend", consumes = "application/json")
    Map<String, String> resend(@RequestBody CodeRequest input) {
        sendIfEligible(email(input.email()), AccountCodes.VERIFY);
        return Map.of("message", "If the address has an unverified account, a new link will be sent.");
    }

    @PostMapping(path = "/auth/verify", consumes = "application/json")
    Map<String, String> verify(@RequestBody CodeRequest input) {
        if (input.code() == null || !input.code().matches("[a-f0-9]{64}")
                || !codes.redeem(email(input.email()), AccountCodes.VERIFY, input.code(), null)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "This verification link is invalid or has expired.");
        }
        return Map.of("message", "Email verified. You can now sign in.");
    }

    @PostMapping(path = "/auth/forgot", consumes = "application/json")
    Map<String, String> forgot(@RequestBody CodeRequest input) {
        sendIfEligible(email(input.email()), AccountCodes.RESET);
        return Map.of("message", "If the address has a verified account, a reset code will be sent.");
    }

    private void sendIfEligible(String email, String purpose) {
        try {
            codes.send(email, purpose);
        } catch (ResponseStatusException error) {
            if (!error.getStatusCode().equals(HttpStatus.SERVICE_UNAVAILABLE)) throw error;
        }
    }

    @PostMapping(path = "/auth/reset", consumes = "application/json")
    Map<String, String> reset(@RequestBody CodeRequest input, HttpServletRequest request) {
        if (!validPassword(input.password())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a password of at least 8 characters and at most 72 bytes.");
        }
        if (input.code() == null || !input.code().matches("[0-9]{6}")
                || !codes.redeem(email(input.email()), AccountCodes.RESET, input.code(), input.password())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "This reset code is invalid or has expired.");
        }
        var session = request.getSession(false);
        if (session != null) session.invalidate();
        return Map.of("message", "Password updated. You can now sign in.");
    }

    private boolean validPassword(String password) {
        return password != null && password.length() >= 8
            && password.getBytes(StandardCharsets.UTF_8).length <= 72;
    }

    private List<Account> find(String email) {
        return db.query("select * from accounts where email=?", (row, index) -> new Account(
            new User(row.getLong("id"), row.getString("display_name"), row.getString("email"), row.getString("account_role")),
            row.getString("password_hash"), row.getBoolean("verified")), email);
    }

    private User signIn(HttpServletRequest request, Account account) {
        request.getSession();
        request.changeSessionId();
        request.getSession().setAttribute("user", account);
        return account.user();
    }

    @GetMapping("/auth/me")
    User me(HttpServletRequest request) {
        var session = request.getSession(false);
        if (session != null && session.getAttribute("user") instanceof Account account) {
            var matches = find(account.user().email());
            if (!matches.isEmpty() && matches.getFirst().verified() && matches.getFirst().hash().equals(account.hash())) {
                return matches.getFirst().user();
            }
            session.invalidate();
        }
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in to continue.");
    }

    @PostMapping(path = "/auth/logout", consumes = "application/json")
    Map<String, Boolean> logout(HttpServletRequest request) {
        var session = request.getSession(false);
        if (session != null) session.invalidate();
        return Map.of("ok", true);
    }

    @GetMapping("/account/products/{id}")
    Catalog.Product accountProduct(@PathVariable String id, HttpServletRequest request) {
        me(request);
        return catalog.accountDetail(id);
    }

    @GetMapping("/saved")
    List<String> saved(HttpServletRequest request) {
        return db.queryForList("select product_id from saved where account_id=? order by product_id",
            String.class, me(request).id());
    }

    @PutMapping("/saved/{id}")
    void save(@PathVariable String id, @RequestHeader("X-Laptop-App") String app, HttpServletRequest request) {
        if (!id.matches("[A-Z0-9-]{1,40}")) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid product ID.");
        long account = me(request).id();
        try {
            db.update("insert into saved(account_id, product_id) values (?,?)", account, id);
        } catch (DuplicateKeyException ignored) {
            // Saving the same product more than once is idempotent.
        }
    }

    @DeleteMapping("/saved/{id}")
    void unsave(@PathVariable String id, @RequestHeader("X-Laptop-App") String app, HttpServletRequest request) {
        db.update("delete from saved where account_id=? and product_id=?", me(request).id(), id);
    }

    record ProductView(String id, String name, String category, String image) {}
    record ViewedProduct(String id, String name, String category, String image, long viewCount, java.time.Instant lastViewedAt) {}

    @PostMapping(path = "/history/products", consumes = "application/json")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void recordProductView(@RequestBody ProductView view, HttpServletRequest request) {
        long account = me(request).id();
        if (view.id() == null || !view.id().matches("[A-Z0-9-]{1,40}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid product ID.");
        }
        String name = view.name() == null || view.name().isBlank() ? view.id() : view.name().strip();
        if (name.length() > 512) name = name.substring(0, 512);
        String category = "phones".equals(view.category()) ? "phones" : "laptops";
        String image = view.image();
        if (image != null && (image.length() > 2048 || !(image.startsWith("https://") || image.startsWith("/images/")))) {
            image = null;
        }
        String update = """
            update product_view_history
            set product_name=?, category=?, product_image=coalesce(?, product_image),
                last_viewed_at=CURRENT_TIMESTAMP, view_count=view_count+1
            where account_id=? and product_id=?
            """;
        if (db.update(update, name, category, image, account, view.id()) == 0) {
            try {
                db.update("""
                    insert into product_view_history(account_id, product_id, product_name, category, product_image, last_viewed_at, view_count)
                    values (?,?,?,?,?,CURRENT_TIMESTAMP,1)
                    """, account, view.id(), name, category, image);
            } catch (DuplicateKeyException ignored) {
                db.update(update, name, category, image, account, view.id());
            }
        }
    }

    @GetMapping("/history/products")
    List<ViewedProduct> viewedProducts(@RequestParam(defaultValue = "8") int limit,
                                       @RequestParam(defaultValue = "0") int offset, HttpServletRequest request) {
        if (limit < 1 || limit > 50 || offset < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a valid history page.");
        }
        return db.query("""
            select product_id, product_name, category, product_image, view_count, last_viewed_at
            from product_view_history where account_id=?
            order by last_viewed_at desc, product_id limit ? offset ?
            """, (row, index) -> new ViewedProduct(row.getString("product_id"), row.getString("product_name"),
                row.getString("category"), row.getString("product_image"), row.getLong("view_count"),
                row.getTimestamp("last_viewed_at").toInstant()),
            me(request).id(), limit, offset);
    }

    @DeleteMapping("/history/products")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void clearProductHistory(HttpServletRequest request) {
        db.update("delete from product_view_history where account_id=?", me(request).id());
    }

    record Search(String query) {}

    @PostMapping(path = "/history", consumes = "application/json")
    void remember(@RequestBody Search search, HttpServletRequest request) {
        String query = search.query() == null ? "" : search.query().strip();
        if (query.isEmpty() || query.length() > 120) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a search up to 120 characters.");
        long account = me(request).id();
        String refresh = "update search_history set searched_at=CURRENT_TIMESTAMP where account_id=? and query=?";
        if (db.update(refresh, account, query) == 0) {
            try {
                db.update("insert into search_history(account_id, query, searched_at) values (?,?,CURRENT_TIMESTAMP)", account, query);
            } catch (DuplicateKeyException ignored) {
                db.update(refresh, account, query);
            }
        }
    }

    @GetMapping("/history")
    List<String> history(HttpServletRequest request) {
        return db.queryForList("select query from search_history where account_id=? order by searched_at desc limit 8",
            String.class, me(request).id());
    }

    @DeleteMapping("/history")
    void clearHistory(@RequestHeader("X-Laptop-App") String app, HttpServletRequest request) {
        db.update("delete from search_history where account_id=?", me(request).id());
    }
}
