package app.laptops;

import com.fasterxml.jackson.databind.JsonNode;
import java.net.http.HttpClient;
import java.time.Duration;
import java.util.function.Supplier;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
final class Providers {
    final RestClient http;

    @org.springframework.beans.factory.annotation.Autowired
    Providers() {
        var factory = new JdkClientHttpRequestFactory(HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(8)).build());
        factory.setReadTimeout(Duration.ofSeconds(35));
        http = RestClient.builder().requestFactory(factory).build();
    }

    Providers(RestClient http) { this.http = http; }

    static JsonNode call(String provider, Supplier<JsonNode> request) {
        try {
            JsonNode result = request.get();
            if (result != null && !result.isNull()) return result;
        } catch (RestClientResponseException error) {
            String message = switch (error.getStatusCode().value()) {
                case 400 -> " rejected the request. Check the model and input format.";
                case 401, 403 -> " denied access. Check the API key and account permissions.";
                case 404 -> " could not find the requested model or resource.";
                case 429 -> " rate limit or quota reached. Check the provider dashboard or try again later.";
                default -> " returned an upstream error. Try again later.";
            };
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, provider + message);
        } catch (RestClientException error) {
            // Upstream exceptions can contain request or response details.
            throw unavailable(provider);
        }
        throw unavailable(provider);
    }

    static ResponseStatusException unavailable(String provider) {
        return new ResponseStatusException(HttpStatus.BAD_GATEWAY, provider + " is unavailable. Check the provider configuration or try again.");
    }
}
