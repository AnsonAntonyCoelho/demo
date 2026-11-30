package app.laptops;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
class Admin {
    private final Accounts accounts;
    private final CatalogStore catalog;
    private final JdbcTemplate db;

    Admin(Accounts accounts, CatalogStore catalog, JdbcTemplate db) {
        this.accounts = accounts;
        this.catalog = catalog;
        this.db = db;
    }

    record AccountSummary(String name, String email, String role, boolean verified) {}

    @GetMapping("/api/admin/overview")
    Map<String, Object> overview(HttpServletRequest request) {
        if (!accounts.me(request).role().equals("ADMIN")) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Administrator access is required.");
        }
        var recent = db.query("""
            select display_name,email,account_role,verified from accounts
            order by id desc limit 50
            """, (row, index) -> new AccountSummary(row.getString("display_name"), row.getString("email"),
            row.getString("account_role"), row.getBoolean("verified")));
        return Map.of("devices", catalog.counts(), "accounts", recent,
            "accountCount", db.queryForObject("select count(*) from accounts", Long.class));
    }
}
