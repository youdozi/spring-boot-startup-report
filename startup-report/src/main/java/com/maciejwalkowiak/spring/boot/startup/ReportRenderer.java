package com.maciejwalkowiak.spring.boot.startup;

import java.io.IOException;
import java.io.InputStream;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.List;

import org.springframework.core.io.Resource;
import org.springframework.core.io.ResourceLoader;
import org.springframework.util.ClassUtils;
import org.springframework.util.StreamUtils;

/**
 * Renders the startup event report to an string containing complete HTML page.
 *
 * @author Maciej Walkowiak
 */
class ReportRenderer {
    static final String JACKSON_3_MAPPER = "tools.jackson.databind.ObjectMapper";
    static final String JACKSON_2_MAPPER = "com.fasterxml.jackson.databind.ObjectMapper";

    private final TimelineFactory timelineFactory;
    private final ResourceLoader resourceLoader;
    private final Object mapper;
    private final Method writeValueAsString;

    public ReportRenderer(TimelineFactory timelineFactory, ResourceLoader resourceLoader) {
        this.timelineFactory = timelineFactory;
        this.resourceLoader = resourceLoader;

        // Both versions expose this API. Resolve it at runtime so the library can still build on Java 8.
        ClassLoader classLoader = resourceLoader.getClassLoader();
        String mapperName = ClassUtils.isPresent(JACKSON_3_MAPPER, classLoader) ? JACKSON_3_MAPPER : JACKSON_2_MAPPER;
        try {
            Class<?> mapperType = ClassUtils.forName(mapperName, classLoader);
            mapper = mapperType.getConstructor().newInstance();
            writeValueAsString = mapperType.getMethod("writeValueAsString", Object.class);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException("Could not initialize the startup report JSON mapper", e);
        }
    }

    String render() {
        try {
            String template = readResource("startup-analysis.html");
            String comparisonScript = readResource("report-comparison.cjs");
            // Keep tag and step text inside the JSON script element.
            String events = serialize(timelineFactory.getTimeline()).replace("<", "\\u003c");
            return template.replace("%comparisonScript%", comparisonScript).replace("%events%", events);
        } catch (IOException e) {
            throw new RuntimeException(e);
        }
    }

    private String readResource(String name) throws IOException {
        Resource resource = resourceLoader.getResource("classpath:/com/maciejwalkowiak/spring/boot/startup/" + name);
        try (InputStream input = resource.getInputStream()) {
            return StreamUtils.copyToString(input, StandardCharsets.UTF_8);
        }
    }

    public String serialize(List<Event> events) {
        try {
            return (String) writeValueAsString.invoke(mapper, events);
        } catch (InvocationTargetException e) {
            throw new RuntimeException(e.getCause());
        } catch (IllegalAccessException e) {
            throw new IllegalStateException("Could not access the startup report JSON mapper", e);
        }
    }
}
