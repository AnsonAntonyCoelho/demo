package app.laptops;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/products")
class Catalog {
    record Product(String id, String name, String brand, String price, String original, String rating,
                   int reviews, String image, String url, String description, String category, String minimumOfferPrice, String availability,
                   Map<String, String> specs, @com.fasterxml.jackson.annotation.JsonProperty(access = com.fasterxml.jackson.annotation.JsonProperty.Access.WRITE_ONLY) List<Integer> referencePrices) {}
    record Results(String source, List<Product> products) {}

    private static final String HOST = "real-time-amazon-data.p.rapidapi.com";
    private static final Map<String, String> SORTS = Map.of(
        "popular", "RELEVANCE", "deals", "RELEVANCE", "today", "RELEVANCE",
        "bestsellers", "BEST_SELLERS", "reviews", "REVIEWS", "newest", "NEWEST");
    private final CatalogStore store;
    private final Providers providers;
    private final String homepageKey;
    private final String accountKey;
    private final String productKey;
    private final AtomicInteger nextSearchKey = new AtomicInteger();

    Catalog(CatalogStore store, Providers providers,
            @Value("${RAPIDAPI_HOMEPAGE_KEY:${RAPIDAPI_KEY:}}") String homepageKey,
            @Value("${RAPIDAPI_ACCOUNT_KEY:${RAPIDAPI_KEY:}}") String accountKey,
            @Value("${RAPIDAPI_PRODUCT_KEY:${RAPIDAPI_KEY:}}") String productKey) {
        this.store = store;
        this.providers = providers;
        this.homepageKey = homepageKey;
        this.accountKey = accountKey;
        this.productKey = productKey;
    }

    Results search(String q, String sort, String category, int page) {
        return search(q, sort, category, page, null, null);
    }

    @GetMapping
    Results search(@RequestParam(defaultValue = "") String q, @RequestParam(defaultValue = "popular") String sort,
                   @RequestParam(defaultValue = "laptops") String category,
                   @RequestParam(defaultValue = "1") int page,
                   @RequestParam(required = false) Integer minPrice,
                   @RequestParam(required = false) Integer maxPrice) {
        q = q.strip();
        if (page < 1 || page > 5) {
    throw new ResponseStatusException(
        HttpStatus.BAD_REQUEST, "Choose a page from 1 to 5."
    );
}
        if (q.length() > 120 || !SORTS.containsKey(sort) || !List.of("laptops", "phones", "all").contains(category)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a query up to 120 characters and choose a supported filter.");
        }
        if ((minPrice != null || maxPrice != null)
                && (minPrice == null || maxPrice == null || minPrice <= 0 || maxPrice < minPrice || maxPrice > 100000000)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a valid price range.");
        }
        if (homepageKey.isBlank() && accountKey.isBlank()) {
            var products = page == 1 ? sampleSearch(q, sort, category) : List.<Product>of();
            if (minPrice != null) products = products.stream().filter(product -> {
                Double price = inr(product.price());
                return price != null && price >= minPrice && price <= maxPrice;
            }).toList();
            return new Results(store.hasImported() ? "catalog" : "sample", products);
        }
        String searchKey = searchKey();
        if (category.equals("all")) {
            var laptops = liveSearch(q, sort, "laptops", page, minPrice, maxPrice, searchKey);
            var phones = liveSearch(q, sort, "phones", page, minPrice, maxPrice, searchKey);
            var combined = new java.util.LinkedHashMap<String, Product>();
            for (int i = 0; i < Math.max(laptops.size(), phones.size()); i++) {
                if (i < laptops.size()) combined.putIfAbsent(laptops.get(i).id(), laptops.get(i));
                if (i < phones.size()) combined.putIfAbsent(phones.get(i).id(), phones.get(i));
            }
            return new Results("amazon", List.copyOf(combined.values()));
        }
        return new Results("amazon", liveSearch(q, sort, category, page, minPrice, maxPrice, searchKey));
    }

    private String searchKey() {
        if (homepageKey.isBlank()) return accountKey;
        if (accountKey.isBlank() || homepageKey.equals(accountKey)) return homepageKey;
        return (nextSearchKey.getAndIncrement() & 1) == 0 ? homepageKey : accountKey;
    }

    private List<Product> liveSearch(String q, String sort, String category, int page,
                                     Integer minPrice, Integer maxPrice, String searchKey) {
        String suffix = category.equals("phones") ? "smartphone" : "laptop";
        String query = q.isBlank() ? suffix : q.toLowerCase(Locale.ROOT).contains(suffix) ? q : q + " " + suffix;
        String deals = switch (sort) {
            case "deals" -> "ALL_DISCOUNTS";
            case "today" -> "TODAYS_DEALS";
            default -> "NONE";
        };
        String url = "https://" + HOST
            + "/search?query={query}&country=IN&page={page}&sort_by={sort}&product_condition=NEW&deals_and_discounts={deals}";
        var arguments = new java.util.ArrayList<Object>(List.of(query, page, SORTS.get(sort), deals));
        if (minPrice != null) {
            url += "&min_price={minPrice}&max_price={maxPrice}";
            arguments.add(minPrice);
            arguments.add(maxPrice);
        }
        String requestUrl = url;
        JsonNode response = Providers.call("Amazon listings", () -> providers.http.get()
            .uri(requestUrl, arguments.toArray())
            .header("X-RapidAPI-Key", searchKey).header("X-RapidAPI-Host", HOST)
            .retrieve().body(JsonNode.class));
        var rows = response.path("data").path("products");
        if (!rows.isArray()) throw Providers.unavailable("Amazon listings");
        var products = new java.util.LinkedHashMap<String, Product>();
        for (JsonNode row : rows) {
            Product product = product(row, category);
            if (product.id().matches("[A-Z0-9]{10}") && !product.name().isBlank()) products.putIfAbsent(product.id(), product);
            if (products.size() == 24) break;
        }
        return List.copyOf(products.values());
    }

    @GetMapping("/{id}")
    Product detail(@PathVariable String id) {
        return detail(id, productKey);
    }

    Product accountDetail(String id) {
        return detail(id, accountKey);
    }

    private Product detail(String id, String key) {
        var entry = store.find(id);
        if (entry != null) return entry.product();
        if (!id.matches("[A-Z0-9]{10}")) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Device not found.");
        if (key.isBlank()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Configure RapidAPI to load Amazon listings.");
        return amazonDetail(id, key);
    }

    Product amazonDetail(String id) {
        return amazonDetail(id, productKey);
    }

    private Product amazonDetail(String id, String key) {
        JsonNode response = Providers.call("Amazon details", () -> providers.http.get()
            .uri("https://" + HOST + "/product-details?asin={id}&country=IN", id)
            .header("X-RapidAPI-Key", key).header("X-RapidAPI-Host", HOST)
            .retrieve().body(JsonNode.class));
        Product product = product(response.path("data"), "");
        if (product.name().isBlank()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Device details are unavailable.");
        return product;
    }

    private List<Product> sampleSearch(String query, String sort, String category) {
        String term = query.toLowerCase(Locale.ROOT).replace("gaming laptop", "gaming")
            .replace("thin & light", "thin").replace("business laptop", "business");
        if (List.of("laptop", "laptops", "phone", "phones", "smartphone", "best value").contains(term)) term = "";
        String needle = term;
        boolean imported = store.hasImported();
        var matches = store.products().stream()
            .filter(p -> imported != p.id().startsWith("SAMPLE-")).filter(p -> category.equals("all") || category.equals(p.category())).filter(p ->
            (p.name() + " " + p.brand() + " " + p.description() + " " + p.specs().values()).toLowerCase(Locale.ROOT).contains(needle));
        if (sort.equals("reviews") || sort.equals("bestsellers")) matches = matches.sorted(Comparator.comparingInt(Product::reviews).reversed());
        if (sort.equals("deals") || query.equalsIgnoreCase("best value")) {
            matches = matches.sorted(Comparator.comparingDouble(Catalog::discount).reversed());
        }
        return matches.toList();
    }

    private static double discount(Product p) {
        var listed = inr(p.price());
        var original = inr(p.original());
        return listed == null || original == null ? 0 : 1 - listed.doubleValue() / original.doubleValue();
    }

    record SpecComparison(String spec, int lower, int peers) {}

    @GetMapping("/{id}/spec-comparison")
    List<SpecComparison> specComparison(@PathVariable String id) {
        var entry = store.find(id);
        if (entry == null) return List.of();
        Product product = entry.product();
        Double price = inr(product.price());
        if (price == null) return List.of();
        boolean sample = id.startsWith("SAMPLE-");
        var peers = store.products().stream().filter(p -> p.id().startsWith("SAMPLE-") == sample)
            .filter(p -> !p.id().equals(id) && p.category().equals(product.category()))
            .filter(p -> inr(p.price()) != null && Math.abs(inr(p.price()) - price) <= price * .3).toList();
        var results = new java.util.ArrayList<SpecComparison>();
        for (String spec : List.of("RAM", "Storage")) {
            long target = capacity(product.specs().get(spec));
            if (target < 0) continue;
            var values = peers.stream().map(p -> capacity(p.specs().get(spec))).filter(value -> value >= 0).toList();
            if (values.size() >= 2) results.add(new SpecComparison(spec, (int) values.stream().filter(value -> value < target).count(), values.size()));
        }
        return results;
    }

    private static long capacity(String value) {
        if (value == null || !value.matches("[0-9]{1,7} GB")) return -1;
        return Long.parseLong(value.split(" ")[0]);
    }

    record PriceCheck(String source, String date, int offers, Double median, String verdict, Double lowest, Double highest) {}

    @GetMapping("/{id}/price-check")
    PriceCheck priceCheck(@PathVariable String id, @RequestParam(required = false) Double asking) {
        return priceCheck(id, asking, null);
    }

    PriceCheck priceCheck(String id, Double asking, Product knownProduct) {
        if (asking != null && (!Double.isFinite(asking) || asking <= 0 || asking > 100000000)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid asking price in rupees.");
        }
        var local = store.find(id);
        Product product = knownProduct != null ? knownProduct : local == null ? detail(id) : local.product();
        String source = local == null ? "Amazon India seller offers for this listing" : local.priceSource();
        String date = local == null ? java.time.LocalDate.now(java.time.ZoneId.of("Asia/Kolkata")).toString() : local.observedOn();
        List<Double> offers;
        if (local != null) {
            offers = local.offers().stream().map(Integer::doubleValue).sorted().toList();
            if (source == null) source = "No comparable offers recorded for this device";
        } else {
            JsonNode response = Providers.call("Amazon offers", () -> providers.http.get()
                .uri("https://" + HOST + "/product-offers?asin={id}&country=IN&page=1", id)
                .header("X-RapidAPI-Key", productKey).header("X-RapidAPI-Host", HOST)
                .retrieve().body(JsonNode.class));
            var bySeller = new java.util.HashMap<String, Double>();
            JsonNode data = response.path("data");
            JsonNode rows = data.has("product_offers") ? data.path("product_offers") : data.path("offers");
            for (JsonNode row : rows) {
                String seller = row.path("seller_id").asText(row.path("seller_name").asText(row.path("seller").asText(row.path("offer_seller").asText("")))).strip();
                String condition = row.path("condition").asText(row.path("product_condition").asText(row.path("offer_condition").asText("")));
                Double price = inr(row.path("price").asText(row.path("product_price").asText(row.path("offer_price").asText(""))));
                if (!seller.isBlank() && condition.equalsIgnoreCase("new") && price != null) {
                    bySeller.merge(seller.toLowerCase(Locale.ROOT), price, Math::min);
                }
            }
            offers = bySeller.values().stream().sorted().toList();
        }
        Double lowest = offers.isEmpty() ? null : offers.getFirst();
        Double highest = offers.isEmpty() ? null : offers.getLast();
        if (offers.size() < 3) {
            return new PriceCheck(source, date, offers.size(), null, "Insufficient comparable offers.", lowest, highest);
        }
        int middle = offers.size() / 2;
        double median = offers.size() % 2 == 0 ? (offers.get(middle - 1) + offers.get(middle)) / 2 : offers.get(middle);
        Double price = asking;
        if (price == null) price = inr(product.price());
        String verdict = price == null ? "Enter an asking price to compare."
            : price < median * .9 ? "Below the offer baseline"
            : price > median * 1.1 ? "Above the offer baseline" : "Within 10% of the offer baseline";
        return new PriceCheck(source, date, offers.size(), median, verdict, lowest, highest);
    }

    private static Double inr(String value) {
        if (value == null || !value.strip().matches("(?:₹\\s*)?[0-9,]+(?:\\.[0-9]+)?")) return null;
        String digits = value.replaceAll("[^0-9.]", "");
        if (digits.isEmpty()) return null;
        double number = Double.parseDouble(digits);
        return number > 0 && Double.isFinite(number) ? number : null;
    }

    List<Product> sync(String query, String category) {
        if (homepageKey.isBlank()) throw new IllegalArgumentException("Set RAPIDAPI_HOMEPAGE_KEY before syncing.");
        if (!List.of("laptops", "phones").contains(category) || query.length() > 120) {
            throw new IllegalArgumentException("Use category laptops or phones and a query up to 120 characters.");
        }
        return liveSearch(query, "popular", category, 1, null, null, homepageKey);
    }

    private Product product(JsonNode row, String category) {
        String id = row.path("asin").asText("");
        String description = row.path("product_description").asText("");
        if (description.isBlank() && row.path("about_product").isArray()) {
            var bullets = new java.util.ArrayList<String>();
            row.path("about_product").forEach(item -> bullets.add(item.asText()));
            description = String.join("\n", bullets);
        }
        var specs = new java.util.LinkedHashMap<String, String>();
        for (String field : List.of("product_information", "product_details", "product_specifications")) {
            row.path(field).properties().forEach(entry -> {
                if (entry.getValue().isValueNode() && !entry.getValue().isNull()) {
                    specs.putIfAbsent(entry.getKey(), entry.getValue().asText());
                }
            });
        }
        return new Product(id, row.path("product_title").asText(""), row.path("product_byline").asText(""),
            row.path("product_price").asText(""), row.path("product_original_price").asText(""),
            row.path("product_star_rating").asText(""), row.path("product_num_ratings").asInt(),
            row.path("product_photo").asText(""), id.matches("[A-Z0-9]{10}") ? "https://www.amazon.in/dp/" + id : "", description, category, row.path("product_minimum_offer_price").asText(""),
            row.path("product_availability").asText(""), specs, List.of());
    }
}
