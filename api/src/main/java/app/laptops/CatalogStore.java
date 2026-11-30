package app.laptops;

import app.laptops.Catalog.Product;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.sql.init.dependency.DependsOnDatabaseInitialization;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

@Repository
@DependsOnDatabaseInitialization
class CatalogStore {
    private final JdbcTemplate db;
    private final ObjectMapper mapper;
    private final boolean postgres;

    record Entry(Product product, List<Integer> offers, String priceSource, String observedOn) {}

    CatalogStore(JdbcTemplate db, ObjectMapper mapper, @Value("${spring.datasource.url}") String url) throws IOException {
        this.db = db;
        this.mapper = mapper;
        postgres = url.startsWith("jdbc:postgresql:");
        String jsonType = postgres ? "jsonb" : "text";
        db.execute("""
            create table if not exists devices (
              id varchar(40) primary key,
              source varchar(20) not null,
              product %s not null,
              comparison_offers %s not null,
              price_source varchar(240),
              observed_on date,
              updated_at timestamp not null default current_timestamp
            )
            """.formatted(jsonType, jsonType));
        try (var input = new ClassPathResource("sample.json").getInputStream()) {
            var samples = mapper.readValue(input, new TypeReference<List<Product>>() {});
            for (Product product : samples) insertSample(product);
        }
    }

    private void insertSample(Product product) {
        var entry = new Entry(product, product.referencePrices(), "Illustrative sample offers", "2026-11-18");
        String sql = "insert into devices(id, source, product, comparison_offers, price_source, observed_on) "
            + "select ?, 'sample', " + jsonParam() + ", " + jsonParam() + ", ?, cast(? as date) "
            + "where not exists (select 1 from devices where id=?)";
        if (postgres) sql += " on conflict (id) do nothing";
        db.update(sql, product.id(), json(product), json(entry.offers()), entry.priceSource(), entry.observedOn(), product.id());
    }

    List<Product> products() {
        return db.query("select product from devices order by case when source='sample' then 1 else 0 end, length(id), id",
            (row, index) -> readProduct(row.getString("product")));
    }

    Entry find(String id) {
        return db.query("select product, comparison_offers, price_source, observed_on from devices where id=?",
            (row, index) -> new Entry(readProduct(row.getString("product")), readOffers(row.getString("comparison_offers")),
                row.getString("price_source"), row.getString("observed_on")), id).stream().findFirst().orElse(null);
    }

    boolean hasImported() {
        return Boolean.TRUE.equals(db.queryForObject("select exists(select 1 from devices where source<>'sample')", Boolean.class));
    }

    @Transactional
    void save(List<Entry> entries, String source) {
        String values = "values (?, ?, " + jsonParam() + ", " + jsonParam() + ", ?, ?, current_timestamp)";
        String columns = "(id, source, product, comparison_offers, price_source, observed_on, updated_at)";
        String statement = postgres ? "insert into devices " + columns + " " + values + """
            on conflict (id) do update set source=excluded.source, product=excluded.product,
            comparison_offers=excluded.comparison_offers, price_source=excluded.price_source,
            observed_on=excluded.observed_on, updated_at=excluded.updated_at
            """ : "merge into devices " + columns + " key(id) " + values;
        for (Entry entry : entries) {
            db.update(statement, entry.product().id(), source, json(entry.product()), json(entry.offers()), entry.priceSource(),
                entry.observedOn() == null ? null : LocalDate.parse(entry.observedOn()));
        }
    }

    Map<String, Long> counts() {
        var counts = new java.util.LinkedHashMap<String, Long>();
        db.query("select source, count(*) as total from devices group by source order by source", row -> {
            counts.put(row.getString("source"), row.getLong("total"));
        });
        return counts;
    }

    private String jsonParam() { return postgres ? "cast(? as jsonb)" : "?"; }

    private Product readProduct(String json) {
        try { return mapper.readValue(json, Product.class); }
        catch (JsonProcessingException error) { throw new IllegalStateException("Invalid device data in storage.", error); }
    }

    private List<Integer> readOffers(String json) {
        try { return mapper.readValue(json, new TypeReference<List<Integer>>() {}); }
        catch (JsonProcessingException error) { throw new IllegalStateException("Invalid offer data in storage.", error); }
    }

    private String json(Object value) {
        try { return mapper.writeValueAsString(value); }
        catch (JsonProcessingException error) { throw new IllegalArgumentException("Cannot store catalog data.", error); }
    }
}
