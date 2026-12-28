package com.maciejwalkowiak.spring.boot.startup;

import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.autoconfigure.condition.AnyNestedCondition;
import org.springframework.boot.autoconfigure.condition.ConditionalOnBean;
import org.springframework.boot.autoconfigure.condition.ConditionalOnClass;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.boot.context.metrics.buffering.BufferingApplicationStartup;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Conditional;
import org.springframework.core.io.ResourceLoader;

@AutoConfiguration
@Conditional(StartupEventsAutoConfiguration.JacksonAvailable.class)
@ConditionalOnBean({BufferingApplicationStartup.class})
public class StartupEventsAutoConfiguration {

    static class JacksonAvailable extends AnyNestedCondition {

        JacksonAvailable() {
            super(ConfigurationPhase.PARSE_CONFIGURATION);
        }

        @ConditionalOnClass(name = ReportRenderer.JACKSON_3_MAPPER)
        static class Jackson3 {
        }

        @ConditionalOnClass(name = ReportRenderer.JACKSON_2_MAPPER)
        static class Jackson2 {
        }
    }

    @Bean
    TagsResolver tagsResolver() {
        return new TagsResolver();
    }

    @Bean
    TimelineFactory timelineFactory(BufferingApplicationStartup applicationStartup, TagsResolver resolver) {
        return new TimelineFactory(applicationStartup, resolver);
    }

    @Bean
    ReportRenderer reportRenderer(TimelineFactory timelineFactory, ResourceLoader resourceLoader) {
        return new ReportRenderer(timelineFactory, resourceLoader);
    }

    @ConditionalOnWebApplication
    @Bean
    StartupEventsController startupEventsController(ReportRenderer reportRenderer) {
        return new StartupEventsController(reportRenderer);
    }
}
