package com.maciejwalkowiak.spring.boot.startup;

import java.util.Collections;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIf;

import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.context.metrics.buffering.BufferingApplicationStartup;
import org.springframework.boot.test.context.FilteredClassLoader;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.util.ClassUtils;

import static org.assertj.core.api.Assertions.assertThat;

class StartupEventsAutoConfigurationTests {

    private final ApplicationContextRunner contextRunner = new ApplicationContextRunner()
            .withConfiguration(AutoConfigurations.of(StartupEventsAutoConfiguration.class))
            .withBean(BufferingApplicationStartup.class, () -> new BufferingApplicationStartup(10));

    @Test
    void backsOffWithoutJackson() {
        contextRunner.withClassLoader(new FilteredClassLoader("com.fasterxml.jackson.databind", "tools.jackson"))
                .run(context -> assertThat(context).doesNotHaveBean(ReportRenderer.class));
    }

    @Test
    void rendersWithJackson2WhenJackson3IsAbsent() {
        contextRunner.withClassLoader(new FilteredClassLoader("tools.jackson"))
                .run(context -> assertRenderer(context.getBean(ReportRenderer.class), ReportRenderer.JACKSON_2_MAPPER));
    }

    @Test
    @EnabledIf("hasJackson3")
    void rendersWithoutJackson2() {
        contextRunner.withClassLoader(new FilteredClassLoader("com.fasterxml.jackson.databind"))
                .run(context -> assertRenderer(context.getBean(ReportRenderer.class), ReportRenderer.JACKSON_3_MAPPER));
    }

    @Test
    @EnabledIf("hasJackson3")
    void prefersJackson3WhenBothArePresent() {
        contextRunner.run(context -> assertRenderer(context.getBean(ReportRenderer.class), ReportRenderer.JACKSON_3_MAPPER));
    }

    static boolean hasJackson3() {
        return ClassUtils.isPresent(ReportRenderer.JACKSON_3_MAPPER, StartupEventsAutoConfigurationTests.class.getClassLoader());
    }

    private void assertRenderer(ReportRenderer renderer, String mapperClass) throws Exception {
        assertThat(ReflectionTestUtils.getField(renderer, "mapper").getClass().getName()).isEqualTo(mapperClass);

        Event child = new Event(Collections.emptyList(), 2L, 1L, "child", 5L, 5L, Collections.emptyMap());
        Event parent = new Event(Collections.singletonList(child), 1L, null, "parent", 12L, 7L,
                Collections.singletonMap("beanName", "startupReportMarker"));
        JsonNode events = new ObjectMapper().readTree(renderer.serialize(Collections.singletonList(parent)));

        assertThat(events).hasSize(1);
        JsonNode event = events.get(0);
        assertThat(event.size()).isEqualTo(7);
        assertThat(event.get("id").longValue()).isEqualTo(1L);
        assertThat(event.get("parentId").isNull()).isTrue();
        assertThat(event.get("name").asText()).isEqualTo("parent");
        assertThat(event.get("value").longValue()).isEqualTo(12L);
        assertThat(event.get("actualDuration").longValue()).isEqualTo(7L);
        assertThat(event.get("tags").get("beanName").asText()).isEqualTo("startupReportMarker");
        assertThat(event.get("children").get(0).get("parentId").longValue()).isEqualTo(1L);
    }
}
