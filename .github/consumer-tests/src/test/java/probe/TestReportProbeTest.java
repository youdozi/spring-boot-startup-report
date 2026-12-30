package probe;

import java.lang.reflect.Field;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import org.springframework.test.annotation.DirtiesContext;

import static org.junit.jupiter.api.Assertions.assertEquals;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.NONE)
@DirtiesContext
class TestReportProbeTest {

    @Autowired
    private ApplicationContext context;

    @Test
    void usesExpectedJacksonMapper() throws Exception {
        Object renderer = context.getBean("reportRenderer");
        ProbeApplication.verifyRendererSource(renderer.getClass());
        Field mapper = renderer.getClass().getDeclaredField("mapper");
        mapper.setAccessible(true);
        assertEquals(System.getProperty("expectedMapper"), mapper.get(renderer).getClass().getName());
    }
}
