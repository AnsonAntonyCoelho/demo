package app.laptops;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

class PhotoIdentificationTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private final RestClient.Builder client = RestClient.builder();
    private final MockRestServiceServer upstream = MockRestServiceServer.bindTo(client).build();
    private final Providers providers = new Providers(client.build());
    private final Catalog catalog = new Catalog(null, providers, "test-search", "test-account", "test-details");
    private final AssistantApi assistant = new AssistantApi(catalog, providers, mapper, "test-gemini",
        "gemini-2.5-flash", "", "glm-4.5-flash");

    @Test
    void sendsStructuredImageRequestAndUsesModelNumberForRapidApi() throws Exception {
        gemini("""
            {"brand":"ASUS","name":"ASUS ROG Strix G16","modelNumber":"G614JV","matchStatus":"model_number_visible"}
            """);
        upstream.expect(requestTo("https://real-time-amazon-data.p.rapidapi.com/search?query=G614JV%20laptop&country=IN&page=1&sort_by=RELEVANCE&product_condition=NEW&deals_and_discounts=NONE"))
            .andExpect(method(HttpMethod.GET))
            .andExpect(header("X-RapidAPI-Key", "test-search"))
            .andRespond(withSuccess("""
                {"data":{"products":[{"asin":"B123456789","product_title":"ASUS ROG Strix G16 G614JV","product_price":"₹99,990"}]}}
                """, MediaType.APPLICATION_JSON));

        upstream.expect(requestTo("https://real-time-amazon-data.p.rapidapi.com/product-details?asin=B123456789&country=IN"))
            .andExpect(header("X-RapidAPI-Key", "test-details"))
            .andRespond(withSuccess("""
                {"data":{"asin":"B123456789","product_title":"ASUS ROG Strix G16 G614JV","product_information":{"RAM":"16 GB"}}}
                """, MediaType.APPLICATION_JSON));

        var result = assistant.identify(photo(), "1");
        assertEquals("ASUS ROG Strix G16", result.identification().name());
        assertEquals("G614JV", result.query());
        assertEquals("amazon", result.source());
        assertEquals("₹99,990", result.products().getFirst().price());
        assertEquals("16 GB", result.productDetails().specs().get("RAM"));
        assertNull(result.lookupError());
        upstream.verify();
    }

    @Test
    void searchesByNameAndPreservesIdentificationWhenRapidApiFails() throws Exception {
        gemini("""
            {"brand":"ASUS","name":"ASUS ROG Strix","modelNumber":null,"matchStatus":"name_only"}
            """);
        upstream.expect(requestTo("https://real-time-amazon-data.p.rapidapi.com/search?query=ASUS%20ROG%20Strix%20laptop&country=IN&page=1&sort_by=RELEVANCE&product_condition=NEW&deals_and_discounts=NONE"))
            .andRespond(withStatus(HttpStatus.TOO_MANY_REQUESTS));

        var result = assistant.identify(photo(), "1");
        assertEquals("ASUS ROG Strix", result.query());
        assertNull(result.identification().modelNumber());
        assertTrue(result.products().isEmpty());
        assertTrue(result.lookupError().contains("quota"));
        upstream.verify();
    }

    @Test
    void skipsLookupWhenGeminiCannotIdentifyThePhoto() throws Exception {
        gemini("""
            {"brand":null,"name":null,"modelNumber":null,"matchStatus":"unknown"}
            """);
        var result = assistant.identify(photo(), "1");
        assertEquals("unknown", result.identification().matchStatus());
        assertNull(result.query());
        assertTrue(result.products().isEmpty());
        upstream.verify();
    }

    @Test
    void rejectsInvalidGeminiJsonBeforeCallingRapidApi() throws Exception {
        gemini("I found a laptop.");
        var error = assertThrows(ResponseStatusException.class, () -> assistant.identify(photo(), "1"));
        assertTrue(error.getReason().contains("valid laptop identification JSON"));
        upstream.verify();
    }

    private void gemini(String text) throws Exception {
        var response = Map.of("candidates", List.of(Map.of("content", Map.of("parts", List.of(Map.of("text", text))))));
        upstream.expect(requestTo("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent"))
            .andExpect(method(HttpMethod.POST))
            .andExpect(header("x-goog-api-key", "test-gemini"))
            .andExpect(jsonPath("$.generationConfig.responseMimeType").value("application/json"))
            .andExpect(jsonPath("$.generationConfig.responseSchema.properties.modelNumber.nullable").value(true))
            .andExpect(jsonPath("$.contents[0].parts[1].inlineData.mimeType").value("image/jpeg"))
            .andRespond(withSuccess(mapper.writeValueAsString(response), MediaType.APPLICATION_JSON));
    }

    private MockMultipartFile photo() {
        return new MockMultipartFile("image", "laptop.jpg", "image/jpeg",
            new byte[]{(byte) 255, (byte) 216, (byte) 255, 0, 0, 0, 0, 0, 0, 0, 0, 0});
    }
}
