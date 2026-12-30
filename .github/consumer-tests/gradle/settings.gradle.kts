pluginManagement {
    val bootVersion: String by settings
    plugins {
        id("org.springframework.boot") version bootVersion
    }
    repositories {
        mavenCentral()
    }
}

rootProject.name = "startup-report-consumer"
