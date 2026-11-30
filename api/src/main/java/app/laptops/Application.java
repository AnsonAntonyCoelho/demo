package app.laptops;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class Application {
    public static void main(String[] args) {
        if (args.length > 0 && (args[0].equals("--import-csv") || args[0].equals("--sync-amazon") || args[0].equals("--grant-admin") || args[0].equals("--revoke-admin"))) {
            var app = new SpringApplication(Application.class);
            app.setWebApplicationType(org.springframework.boot.WebApplicationType.NONE);
            try (var context = app.run()) {
                context.getBean(CatalogCommand.class).run(args);
            } catch (Exception error) {
                System.err.println("Catalog command failed: " + error.getMessage());
                System.exit(1);
            }
        } else {
            SpringApplication.run(Application.class, args);
        }
    }
}
