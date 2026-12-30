import argparse
import hashlib
import json
import os
import re
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.request import urlopen
from xml.etree import ElementTree

FIXTURES = Path(__file__).resolve().parent
ROOT = FIXTURES.parent.parent
CHECKOUT_GROUP_ID = "io.github.youdozi"
RELEASE_GROUP_ID = "com.maciejwalkowiak.spring"
ARTIFACT = "spring-boot-startup-report"
RELEASE = "0.2.1"
RELEASE_URL = "https://github.com/youdozi/spring-boot-startup-report/releases/download"
INSTALL_FILE = "org.apache.maven.plugins:maven-install-plugin:3.1.4:install-file"


def install_release(maven, assets):
    jar = f"{ARTIFACT}-{RELEASE}.jar"
    pom = f"{ARTIFACT}-{RELEASE}.pom"
    parent = f"{ARTIFACT}-parent-{RELEASE}.pom"
    for name in (jar, pom, parent, "SHA256SUMS"):
        subprocess.run(
            ["curl", "-q", "--fail", "--silent", "--show-error", "--location",
             "--proto", "=https", "--proto-redir", "=https", "--retry", "3",
             "--output", name, f"{RELEASE_URL}/v{RELEASE}/{name}"],
            cwd=assets, check=True,
        )

    manifest = dict(
        (name, digest) for digest, name in
        (line.split() for line in (assets / "SHA256SUMS").read_text().splitlines())
    )
    if set(manifest) != {jar, pom, parent}:
        raise ValueError(f"Unexpected release checksum entries: {sorted(manifest)}")
    for name in (jar, pom, parent):
        digest = hashlib.sha256((assets / name).read_bytes()).hexdigest()
        if manifest[name] != digest:
            raise ValueError(f"SHA-256 mismatch for {name}")
        print(f"SHA-256 verified: {digest}  {name}", flush=True)

    maven(INSTALL_FILE, f"-Dfile={parent}", f"-DpomFile={parent}", cwd=assets)
    maven(INSTALL_FILE, f"-Dfile={jar}", f"-DpomFile={pom}", cwd=assets)
    return RELEASE, assets / jar


def verify_html(report, description):
    assert "<html" in report.lower(), description
    embedded = re.search(r'<script id="startup-report-events" type="application/json">(.*?)</script>',
                         report, re.DOTALL)
    if embedded:
        events = json.loads(embedded[1])
    else:
        source = report.split("let data = ", 1)[1]
        events, end = json.JSONDecoder().raw_decode(source)
        assert source[end] == ";", description
    assert isinstance(events, list) and events, description
    keys = {"id", "parentId", "name", "value", "actualDuration", "tags", "children"}
    marker = False
    count = 0

    def visit(event, parent):
        nonlocal count, marker
        count += 1
        assert set(event) == keys, (description, event.keys())
        assert event["parentId"] == parent, (description, event["id"], parent)
        assert all(type(event[key]) is int for key in ("id", "value", "actualDuration")), description
        assert isinstance(event["name"], str) and isinstance(event["tags"], dict), description
        assert isinstance(event["children"], list), description
        if event["name"] == "spring.beans.instantiate" and event["tags"].get("beanName") == "isolatedStartupReportMarker":
            marker = True
        for child in event["children"]:
            visit(child, event["id"])

    for event in events:
        visit(event, None)
    assert marker, f"{description}: isolatedStartupReportMarker event missing"
    print(f"{description}: {count} events, including isolatedStartupReportMarker")


def verify_http(app, target, runtime, renderer_jar=None):
    logfile = target / "runtime.log"
    java = Path(os.environ["JAVA_HOME"]) / "bin/java" if "JAVA_HOME" in os.environ else "java"
    java_options = [f"-DexpectedRendererJar={renderer_jar}"] if renderer_jar else []
    command = [java, *java_options, "-cp", os.pathsep.join(map(str, runtime)),
               "probe.ProbeApplication", "--server.address=127.0.0.1", "--server.port=0"]
    with logfile.open("wb") as stream, subprocess.Popen(command, cwd=app, stdout=stream,
                                                       stderr=subprocess.STDOUT) as process:
        try:
            deadline = time.monotonic() + 60
            while time.monotonic() < deadline:
                logs = logfile.read_text(encoding="utf-8")
                match = re.search(r"Tomcat started on port:?\s+(\d+)", logs)
                renderer_verified = not renderer_jar or f"ReportRenderer loaded from {renderer_jar}" in logs.splitlines()
                if match and "Started ProbeApplication in" in logs and renderer_verified:
                    break
                if process.poll() is not None:
                    raise RuntimeError(f"JVM exited with {process.returncode}")
                time.sleep(0.2)
            else:
                raise RuntimeError("JVM startup timed out")

            if renderer_jar:
                print(f"Standalone JVM: ReportRenderer loaded from {renderer_jar}", flush=True)
            url = f"http://127.0.0.1:{match[1]}/startup-report"
            with urlopen(url, timeout=5) as response:
                assert response.status == 200 and response.headers.get_content_type() == "text/html", url
                print(f"Standalone JVM: HTTP {response.status} {response.headers['Content-Type']} from {url}")
                report = response.read().decode("utf-8")
            verify_html(report, "Standalone HTTP report")
        except Exception:
            print(logfile.read_text(encoding="utf-8"), flush=True)
            raise
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()


def verify_reports(app, target, runtime, renderer_jar=None):
    report = target / "startup-reports/startup-report-probe.TestReportProbeTest.html"
    verify_html(report.read_text(encoding="utf-8"), "SpringBootTest report")
    verify_http(app, target, runtime, renderer_jar)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("source", choices=("checkout", "release"))
    parser.add_argument("boot", choices=("3", "4"))
    args = parser.parse_args()
    app = FIXTURES / f"boot-{args.boot}"

    with tempfile.TemporaryDirectory(prefix="startup-report-consumer-") as temporary:
        work = Path(temporary).resolve()
        repository = work / "repository"
        settings = work / "settings.xml"
        settings.write_text("<settings/>\n", encoding="utf-8")

        def maven(*goals, cwd):
            subprocess.run(
                [ROOT / "mvnw", "-B", "-ntp", "-s", settings, "-gs", settings,
                 f"-Dmaven.repo.local={repository}", *goals],
                cwd=cwd, env={**os.environ, "MAVEN_BASEDIR": str(ROOT)}, check=True,
            )

        if args.source == "checkout":
            maven("-pl", "startup-report", "-am", "clean", "install", cwd=ROOT)
            group_id = CHECKOUT_GROUP_ID
            version = ElementTree.parse(ROOT / "pom.xml").findtext(
                "{http://maven.apache.org/POM/4.0.0}version")
            expected_jar = ROOT / "startup-report/target" / f"{ARTIFACT}-{version}.jar"
        else:
            group_id = RELEASE_GROUP_ID
            version, expected_jar = install_release(maven, work)

        maven("clean", "test", "dependency:build-classpath", "-DincludeScope=runtime",
              "-Dmdep.outputFile=target/runtime-classpath", f"-Dstartup-report.version={version}",
              f"-Dstartup-report.groupId={group_id}", cwd=app)
        target = app / "target"
        runtime = [Path(entry) for entry in (target / "runtime-classpath").read_text().strip().split(os.pathsep)]
        expected_path = repository / group_id.replace(".", "/") / ARTIFACT / version / f"{ARTIFACT}-{version}.jar"
        installed = [path for path in runtime if path.parent.parent.name == ARTIFACT]
        assert installed == [expected_path], installed
        assert installed[0].read_bytes() == expected_jar.read_bytes(), installed
        print(f"Runtime JAR matches {args.source}: {installed[0]}")

        jackson2 = [path.name for path in runtime if "com/fasterxml/jackson/core/jackson-databind" in path.as_posix()]
        jackson3 = [path.name for path in runtime if "tools/jackson/core/jackson-databind" in path.as_posix()]
        assert bool(jackson2) == (args.boot == "3"), jackson2
        assert bool(jackson3) == (args.boot == "4"), jackson3
        assert all(path.parent.parent.name != "spring-boot-jackson2" for path in runtime), runtime
        print(f"Runtime Databind: {', '.join(jackson2 + jackson3)}")

        verify_reports(app, target, [target / "classes", *runtime])


if __name__ == "__main__":
    main()
