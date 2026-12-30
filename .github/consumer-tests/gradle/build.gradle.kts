import org.springframework.boot.gradle.plugin.SpringBootPlugin

plugins {
    java
    id("org.springframework.boot")
}

val boot3 = providers.gradleProperty("bootVersion").get().startsWith("3.")

repositories {
    mavenCentral()
}

dependencies {
    val webStarter = if (boot3) "spring-boot-starter-web" else "spring-boot-starter-webmvc"
    implementation(platform(SpringBootPlugin.BOM_COORDINATES))
    implementation("org.springframework.boot:$webStarter")
    implementation("io.github.youdozi:spring-boot-startup-report:0.2.3")
    testImplementation("org.springframework.boot:spring-boot-starter-test")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

tasks.test {
    useJUnitPlatform()
    val mapper = if (boot3) "com.fasterxml.jackson.databind.ObjectMapper" else "tools.jackson.databind.ObjectMapper"
    systemProperty("expectedMapper", mapper)
    doFirst {
        val rendererJar = configurations.runtimeClasspath.get().single {
            it.name == "spring-boot-startup-report-0.2.3.jar"
        }
        systemProperty("expectedRendererJar", rendererJar.absolutePath)
    }
}

tasks.register("writeRuntimeClasspath") {
    val runtime = sourceSets.main.get().runtimeClasspath
    val output = layout.buildDirectory.file("runtime-classpath")
    dependsOn(runtime)
    outputs.file(output)
    doLast {
        output.get().asFile.writeText(runtime.asPath)
    }
}
