package com.maciejwalkowiak.spring.boot.startup;

import java.util.Collections;

import com.demo.App;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.DefaultResourceLoader;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@SpringBootTest(classes = App.class)
class ReportRendererTests {

    @Autowired
    private ReportRenderer reportRenderer;

    @Test
    void rendersReport() {
        String report = reportRenderer.render();
        assertThat(report)
                .contains("<script id=\"startup-report-events\" type=\"application/json\">[{")
                .contains("<script id=\"startup-report-comparison-logic\">\nconst startupReportComparison")
                .doesNotContain("%comparisonScript%");
    }

    @Test
    void keepsStepLabelsInsideEmbeddedJson() {
        TimelineFactory timeline = mock(TimelineFactory.class);
        Event event = new Event(Collections.emptyList(), 1L, null, "</script>", 1, 1, Collections.emptyMap());
        when(timeline.getTimeline()).thenReturn(Collections.singletonList(event));

        String report = new ReportRenderer(timeline, new DefaultResourceLoader()).render();
        assertThat(report).contains("\"name\":\"\\u003c/script>\"");
    }

}
