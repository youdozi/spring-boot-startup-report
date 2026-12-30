import argparse
import hashlib
import os
import shutil
import subprocess
import tempfile
from pathlib import Path
from xml.etree import ElementTree

from verify import ARTIFACT, FIXTURES, verify_reports

GROUP = "io.github.youdozi"
VERSION = "0.2.3"
CENTRAL = "https://repo.maven.apache.org/maven2"


def verify_download(cache, log, module, extension):
    name = f"{module}-{VERSION}.{extension}"
    url = f"{CENTRAL}/{GROUP.replace('.', '/')}/{module}/{VERSION}/{name}"
    assert f"Downloading {url} " in log, f"Gradle download missing for {url}"
    paths = list((cache / GROUP / module / VERSION).glob(f"*/{name}"))
    assert len(paths) == 1, f"Expected one cached artifact for {url}: {paths}"
    published_sha256 = subprocess.check_output(
        ["curl", "-q", "--fail", "--silent", "--show-error", "--retry", "3",
         "--max-time", "30", f"{url}.sha256"], text=True,
    ).strip()
    digest = hashlib.sha256(paths[0].read_bytes()).hexdigest()
    assert digest == published_sha256, f"SHA-256 mismatch for {url}: {digest}"
    print(f"Gradle download matches Maven Central: SHA-256 {digest} {url}", flush=True)
    return paths[0]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("gradle", type=Path)
    parser.add_argument("boot_version", choices=("3.5.16", "4.0.11"))
    args = parser.parse_args()

    with tempfile.TemporaryDirectory(prefix="startup-report-gradle-") as temporary:
        work = Path(temporary).resolve()
        app = work / "app"
        shutil.copytree(FIXTURES / "gradle", app)
        shutil.copytree(FIXTURES / "src", app / "src")
        gradle_home = work / "gradle-home"
        gradle_home.mkdir()
        environment = {**os.environ, "GRADLE_USER_HOME": str(gradle_home)}
        environment.pop("GRADLE_RO_DEP_CACHE", None)
        print(f"Spring Boot {args.boot_version}: using empty GRADLE_USER_HOME {gradle_home}", flush=True)

        build = subprocess.run(
            [args.gradle.resolve(), "--no-daemon", "--no-build-cache", "--console=plain", "--info",
             f"-PbootVersion={args.boot_version}", "test", "writeRuntimeClasspath"],
            cwd=app, env=environment, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
        )
        if build.returncode:
            print(build.stdout, flush=True)
            build.check_returncode()

        target = app / "build"
        runtime = [Path(entry) for entry in (target / "runtime-classpath").read_text().split(os.pathsep)]
        cache = gradle_home / "caches/modules-2/files-2.1"
        verify_download(cache, build.stdout, ARTIFACT, "pom")
        verify_download(cache, build.stdout, f"{ARTIFACT}-parent", "pom")
        jar = verify_download(cache, build.stdout, ARTIFACT, "jar")
        installed = [path for path in runtime if path.name.startswith(f"{ARTIFACT}-")]
        assert installed == [jar], installed

        tests = ElementTree.parse(target / "test-results/test/TEST-probe.TestReportProbeTest.xml").getroot()
        assert tests.get("tests") == "1" and all(
            tests.get(attribute) == "0" for attribute in ("failures", "errors", "skipped")
        ), tests.attrib
        assert f"ReportRenderer loaded from {jar}" in tests.findtext("system-out", "").splitlines(), jar
        print(f"SpringBootTest renderer mapper assertion passed, ReportRenderer loaded from {jar}", flush=True)
        verify_reports(app, target, runtime, jar)


if __name__ == "__main__":
    main()
