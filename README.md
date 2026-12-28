# Spring Boot Startup Report

**Spring Boot Startup Report** library generates an interactive Spring Boot application startup report that lets you understand 
what contributes to the application startup time and perhaps helps to optimize it.

This fork is based on [Maciej Walkowiak's original project](https://github.com/maciejwalkowiak/spring-boot-startup-report) and retains its MIT license.

[![Open in Gitpod](https://gitpod.io/button/open-in-gitpod.svg)](https://gitpod.io/#https://github.com/maciejwalkowiak/spring-boot-startup-report)


## 🤩 Highlights

- startup report available in runtime as an interactive HTML page
- generating startup reports in integration tests
- flame chart
- search by class or an annotation

Report table lets you dig into the details of beans instantiation:

![Report](docs/images/table.png)

Flame graphs is a more visual representation of the data from the table:

![Report](docs/images/flamechart.png)

## ⚠️ Minimum Requirements

- Spring Boot 2.7, 3.x or 4.x
- A Java version supported by your Spring Boot release. The library targets Java 8.
- Jackson Databind on the application's classpath

## ✨ How to use

Spring Boot 4's `spring-boot-starter-webmvc` and `spring-boot-starter-json` provide Jackson 3.
Spring Boot 2.7 and 3.x web and JSON starters provide Jackson 2. If your app uses neither
starter, add the appropriate Databind dependency and use the version managed by Spring Boot.

- Jackson 3 uses `tools.jackson.core:jackson-databind`.
- Jackson 2 uses `com.fasterxml.jackson.core:jackson-databind`.

The report uses its own Jackson mapper and selects Jackson 3 when both versions are present.
The HTTP endpoint requires a Spring Boot web application. A non-web `@SpringBootTest`
can generate an HTML report with `spring-boot-starter-json`.

### Install the v0.2.1 GitHub release

Download these three files from the [v0.2.1 GitHub release](https://github.com/youdozi/spring-boot-startup-report/releases/tag/v0.2.1) into the same directory:

- `spring-boot-startup-report-parent-0.2.1.pom`
- `spring-boot-startup-report-0.2.1.pom`
- `spring-boot-startup-report-0.2.1.jar`

From that directory, install the parent POM first, then install the library JAR with its POM.

```sh
mvn org.apache.maven.plugins:maven-install-plugin:3.1.4:install-file \
  -Dfile=spring-boot-startup-report-parent-0.2.1.pom \
  -DpomFile=spring-boot-startup-report-parent-0.2.1.pom
mvn org.apache.maven.plugins:maven-install-plugin:3.1.4:install-file \
  -Dfile=spring-boot-startup-report-0.2.1.jar \
  -DpomFile=spring-boot-startup-report-0.2.1.pom
```

These commands install the release into your local Maven repository.

1. Add the dependency to `spring-boot-startup-report`:

```xml
<dependency>
    <groupId>com.maciejwalkowiak.spring</groupId>
    <artifactId>spring-boot-startup-report</artifactId>
    <version>0.2.1</version>
    <optional>true</optional>
</dependency>
```

2. Run application.

3. For a web application running on port `8080`, open `http://localhost:8080/startup-report`.
   Set `startup-events.path` to change the endpoint path.

> **Note**
> Add the library to the development or test configuration if the report is only needed there. Maven's `optional` flag keeps downstream projects from inheriting the dependency.

### Install from the fork checkout

From the repository root, install the library and its parent POM into your local Maven repository.

```sh
./mvnw -pl startup-report -am clean install
```

Use the checkout coordinates in your application. Apply the same coordinates with
`<scope>test</scope>` if you only need the library for integration tests.

```xml
<dependency>
    <groupId>io.github.youdozi</groupId>
    <artifactId>spring-boot-startup-report</artifactId>
    <version>0.2.2-SNAPSHOT</version>
</dependency>
```

### Prepare a Maven Central release bundle

Keep `0.2.2-SNAPSHOT` for development. To prepare `0.2.2` in a clean release checkout,
set the reactor version and build with JDK 17 and a GPG signing key available to `gpg`.

```sh
./mvnw org.codehaus.mojo:versions-maven-plugin:2.19.1:set -DnewVersion=0.2.2 -DgenerateBackupPoms=false
./mvnw -Pcentral-bundle clean deploy
```

The profile rejects snapshot versions and writes `target/central-publishing/central-bundle.zip`
locally. The ZIP contains the signed parent POM, library POM, binary, sources and Javadoc,
with checksums. The example application stays outside the bundle.

For a future manual submission, confirm publishing access to `io.github.youdozi` in the
[Central Portal](https://central.sonatype.org/register/namespace/), make the signing public key
[available to Central](https://central.sonatype.org/publish/requirements/gpg/#distributing-your-public-key),
and [upload the bundle for validation](https://central.sonatype.org/publish/publish-portal-upload/).
Once Central publishes the release, depend on `io.github.youdozi:spring-boot-startup-report:0.2.2`
through your normal Maven repository configuration.

## Using with integration tests

When library is on the classpath, it also automatically generates startup reports for each application context started during running integration tests (tests annotated with `@SpringBootTest`). 
The report is written when the test application context closes. You'll find it in
`target/startup-reports` for Maven projects and in `build/startup-reports` for Gradle.

```java
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.NONE)
class ApplicationStartupTests {
    @Test
    void startsApplication() {
    }
}
```

For integration tests that do not use `@SpringBootTest` but `@WebMvcTest`, `@DataJpaTest` or any other test slice, add `@Import(StartupEventsAutoConfiguration.class)` on the top of the test class to enable generating report.

```java
@Import(StartupEventsAutoConfiguration.class)
@WebMvcTest(OwnerController.class)
public class OwnerControllerTests {
    ...
}
```

If you need only to generate reports for tests, but do not need to have the report available in runtime under an endpoint, you can declare the dependency with a `test` scope. For the v0.2.1 GitHub release:

```xml
<dependency>
    <groupId>com.maciejwalkowiak.spring</groupId>
    <artifactId>spring-boot-startup-report</artifactId>
    <version>0.2.1</version>
    <scope>test</scope>
</dependency>
```

## Verified versions

The compatibility tests served `text/html` reports over HTTP and produced HTML files for
`@SpringBootTest` in these Maven Web MVC consumers.

| Spring Boot | JDK | Jackson Databind |
| --- | --- | --- |
| 4.0.11 | Azul Zulu 21.0.1 | 3.1.9 |
| 4.2.1 | Azul Zulu 21.0.1 | 3.1.9 |
| 3.5.16 | Amazon Corretto 17.0.8.1 | 2.21.4 |
| 3.0.13 | Amazon Corretto 17.0.8.1 | 2.14.3 |
| 2.7.18 | Azul Zulu 8u392 | 2.13.5 |

Spring Boot 4.0.11 also produced a report file in a non-web consumer with only the JSON
starter and selected Jackson 3 with Jackson 2 Databind 2.21.9 also installed.
Run `./mvnw -Pjackson3 verify` on JDK 17 or later to include the Jackson 3 classpath
tests. Other Boot patch releases, WebFlux, test slices and Gradle were outside this verification.

Sounds good? Consider [❤️ Sponsoring](https://github.com/sponsors/maciejwalkowiak) the project! Thank you!
