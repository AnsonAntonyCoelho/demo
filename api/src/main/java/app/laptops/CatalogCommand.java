package app.laptops;

import app.laptops.Catalog.Product;
import app.laptops.CatalogStore.Entry;
import com.fasterxml.jackson.dataformat.csv.CsvMapper;
import com.fasterxml.jackson.dataformat.csv.CsvSchema;
import java.io.IOException;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

@Component
class CatalogCommand {
    private final CatalogStore store;
    private final Catalog catalog;
    private final org.springframework.jdbc.core.JdbcTemplate db;

    CatalogCommand(CatalogStore store, Catalog catalog, org.springframework.jdbc.core.JdbcTemplate db) {
        this.store = store;
        this.catalog = catalog;
        this.db = db;
    }

    void run(String[] args) throws IOException {
        if (args.length == 2 && args[0].equals("--import-csv")) {
            List<Entry> entries = readCsv(Path.of(args[1]));
            store.save(entries, "csv");
            System.out.println("Imported " + entries.size() + " device records.");
        } else if (args.length == 3 && args[0].equals("--sync-amazon")) {
            var entries = catalog.sync(args[2], args[1]).stream().map(this::snapshot).toList();
            store.save(entries, "amazon-sync");
            System.out.println("Synced " + entries.size() + " device records.");
        } else if (args.length == 2 && List.of("--grant-admin", "--revoke-admin").contains(args[0])) {
            String email = args[1].strip().toLowerCase(java.util.Locale.ROOT);
            String role = args[0].equals("--grant-admin") ? "ADMIN" : "USER";
            if (db.update("update accounts set account_role=? where email=? and verified=true", role, email) != 1) {
                throw new IllegalArgumentException("No verified account uses that email.");
            }
            System.out.println("Account role updated to " + role + ".");
        } else {
            throw new IllegalArgumentException("Use --import-csv FILE, --sync-amazon CATEGORY QUERY, --grant-admin EMAIL, or --revoke-admin EMAIL.");
        }
    }

    private List<Entry> readCsv(Path path) throws IOException {
        var mapper = new CsvMapper();
        var result = new ArrayList<Entry>();
        var ids = new java.util.HashSet<String>();
        try (var rows = mapper.readerForMapOf(String.class).with(CsvSchema.emptySchema().withHeader()).readValues(path.toFile())) {
            while (rows.hasNextValue()) {
                @SuppressWarnings("unchecked")
                Map<String, String> row = (Map<String, String>) rows.nextValue();
                try {
                    Entry entry = entry(row);
                    if (!ids.add(entry.product().id())) throw new IllegalArgumentException("Duplicate device ID.");
                    result.add(entry);
                } catch (RuntimeException error) {
                    throw new IllegalArgumentException("CSV record " + (result.size() + 1) + ": " + error.getMessage());
                }
            }
        }
        if (result.isEmpty()) throw new IllegalArgumentException("The CSV contains no device records.");
        return result;
    }

    private Entry entry(Map<String, String> row) {
        String id = value(row, "external_id");
        String category = value(row, "category");
        String name = value(row, "name");
        String brand = value(row, "brand");
        if (!id.matches("[A-Za-z0-9-]{1,34}") || !List.of("laptops", "phones").contains(category)
                || name.isBlank() || brand.isBlank()) {
            throw new IllegalArgumentException("Provide an external_id, name, brand, and category (laptops or phones).");
        }
        var specs = new LinkedHashMap<String, String>();
        row.forEach((field, value) -> {
            if (field.startsWith("spec_") && field.length() > 5 && value != null && !value.isBlank()) {
                specs.put(field.substring(5), value.strip());
            }
        });
        String priceSource = value(row, "price_source");
        String date = value(row, "observed_on");
        String prices = value(row, "offers_inr");
        List<Integer> offers = prices.isEmpty() ? List.of() : java.util.Arrays.stream(prices.split("\\|", -1))
            .map(String::strip).map(Integer::valueOf).toList();
        if (!offers.isEmpty() && (offers.stream().anyMatch(price -> price <= 0) || priceSource.isBlank()
                || priceSource.length() > 240 || date.isBlank())) {
            throw new IllegalArgumentException("Comparable offers need positive whole-rupee values, a price_source, and observed_on.");
        }
        if (!date.isEmpty()) LocalDate.parse(date);
        Product product = new Product("LOCAL-" + id.toUpperCase(java.util.Locale.ROOT), name, brand,
            money(row, "price_inr"), money(row, "original_inr"), "", 0, value(row, "image"), "",
            value(row, "description"), category, "", "", specs, List.of());
        return new Entry(product, offers, priceSource.isEmpty() ? null : priceSource, date.isEmpty() ? null : date);
    }

    private String money(Map<String, String> row, String key) {
        String value = value(row, key);
        if (!value.isEmpty() && !value.matches("[1-9][0-9]{0,8}(?:\\.[0-9]{1,2})?")) {
            throw new IllegalArgumentException(key + " must be a positive rupee amount without commas.");
        }
        return value.isEmpty() ? "" : "₹" + value;
    }

    private String value(Map<String, String> row, String key) {
        return java.util.Objects.toString(row.get(key), "").strip();
    }

    private Entry snapshot(Product p) {
        var product = new Product("SYNC-" + p.id(), p.name(), p.brand(), p.price(), p.original(), p.rating(), p.reviews(),
            p.image(), p.url(), p.description(), p.category(), p.minimumOfferPrice(), p.availability(), p.specs(), List.of());
        return new Entry(product, List.of(), null, null);
    }
}
