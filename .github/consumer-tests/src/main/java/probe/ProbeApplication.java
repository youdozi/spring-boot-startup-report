package probe;

import java.net.URISyntaxException;
import java.nio.file.Path;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.ApplicationListener;
import org.springframework.context.annotation.Bean;

@SpringBootApplication
public class ProbeApplication {

    public static void main(String[] args) {
        var application = new SpringApplication(ProbeApplication.class);
        if (System.getProperty("expectedRendererJar") != null) {
            application.addListeners((ApplicationListener<ApplicationReadyEvent>) event ->
                    verifyRendererSource(event.getApplicationContext().getBean("reportRenderer").getClass()));
        }
        application.run(args);
    }

    static void verifyRendererSource(Class<?> renderer) {
        String expected = System.getProperty("expectedRendererJar");
        if (expected == null) {
            return;
        }
        var source = renderer.getProtectionDomain().getCodeSource();
        try {
            if (source == null || !Path.of(source.getLocation().toURI()).equals(Path.of(expected))) {
                throw new IllegalStateException("ReportRenderer code source mismatch: expected " + expected
                        + ", got " + (source == null ? null : source.getLocation()));
            }
        } catch (URISyntaxException ex) {
            throw new IllegalStateException("Invalid ReportRenderer code source", ex);
        }
        System.out.println("ReportRenderer loaded from " + expected);
    }

    @Bean
    String isolatedStartupReportMarker() {
        return "startup report probe";
    }
}
