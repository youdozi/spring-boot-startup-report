const assert = require("node:assert/strict");
const {spawn, spawnSync} = require("node:child_process");
const {once} = require("node:events");
const {mkdtempSync, readFileSync, rmSync, writeFileSync} = require("node:fs");
const {tmpdir} = require("node:os");
const {join} = require("node:path");
const {test} = require("node:test");

const cli = join(__dirname, "../../../../tools/compare-startup-reports.mjs");
const title = "<title>Spring Boot Startup Analysis Report</title>";

function step(id, name, value, beanName, children = []) {
    for (const child of children) child.parentId = id;
    return {id, parentId: null, name, value, actualDuration: value, tags: beanName ? {beanName} : {}, children};
}

function report(events, legacy = false) {
    const json = JSON.stringify(events).replaceAll("<", "\\u003c");
    return title + (legacy ? `<script type="module">
    throw new Error("Never run this script");
    // used in table
    let data = ${json};

    // flame chart
    </script>` : `<script id="startup-report-events" type="application/json">${json}</script>`);
}

function setup(t, baseline, candidate) {
    const dir = mkdtempSync(join(tmpdir(), "startup-report-cli-"));
    t.after(() => rmSync(dir, {recursive: true, force: true}));
    const paths = [join(dir, "baseline.html"), join(dir, "candidate.html")];
    writeFileSync(paths[0], baseline);
    writeFileSync(paths[1], candidate);
    const summary = join(dir, "summary.md");
    function run(args = [], {files = paths, summaryPath = ""} = {}) {
        return spawnSync(process.execPath, [cli, ...args, ...files], {
            encoding: "utf8", env: {...process.env, GITHUB_STEP_SUMMARY: summaryPath}
        });
    }
    return {run, paths, summary};
}

test("reports repeated matches, parent paths, additions and removals across report versions", t => {
    const {run, paths} = setup(t, report([
        step(1, "parent", 100, "", [step(2, "instantiate", 20, "alpha"), step(3, "instantiate", 30, "alpha")]),
        step(4, "removed", 0)
    ], true), report([
        step(4, "added", 300),
        step(3, "parent", 100, "", [step(2, "instantiate", 79, "alpha")])
    ]));

    const result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Matched steps: 2 · Added: 1 · Removed: 1/);
    assert.match(result.stdout, /Thresholds disabled/);
    assert.match(result.stdout, /\| instantiate \(alpha\) \| parent \| 50 \| 79 \| \+29 \| \+58\.00 \| 2 → 1 \| — \|/);

    const same = run(["--min-increase-ms", "0"], {files: [paths[1], paths[1]]});
    assert.equal(same.status, 0, same.stderr);
    assert.match(same.stdout, /Matched steps: 3 · Added: 0 · Removed: 0/);
    assert.match(same.stdout, /No matched steps increased/);
});

test("uses inclusive boundaries for each threshold and AND on one matching step", t => {
    const {run} = setup(t, report([step(1, "slow", 50), step(2, "other", 5)]),
        report([step(9, "slow", 79), step(8, "other", 10)]));

    for (const [flags, expected] of [
        [["--min-increase-ms", "29.001"], 0],
        [["--min-increase-ms", "29"], 1],
        [["--min-increase-ms", "28.999"], 1],
        [["--min-increase-percent", "100.001"], 0],
        [["--min-increase-percent", "100"], 1],
        [["--min-increase-percent", "99.999"], 1],
        [["--min-increase-ms", "29", "--min-increase-percent", "58.001"], 0],
        [["--min-increase-ms", "29", "--min-increase-percent", "58"], 1],
        [["--min-increase-ms", "28.999", "--min-increase-percent", "57.999"], 1]
    ]) {
        const result = run(flags);
        assert.equal(result.status, expected, [flags.join(" "), result.stderr, result.stdout].join("\n"));
    }
});

test("excludes zero baselines and added or removed steps from thresholds", t => {
    const {run} = setup(t, report([step(1, "zero", 0), step(2, "removed", 5)]),
        report([step(1, "zero", 20), step(2, "added", 40)]));
    const result = run(["--min-increase-ms", "0", "--min-increase-percent", "0"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Added: 1 · Removed: 1/);
    assert.match(result.stdout, /Regressions: 0/);
    assert.match(result.stdout, /\| zero \| — \| 0 \| 20 \| \+20 \| — \| 1 → 1 \| — \|/);
    assert.equal(run(["--min-increase-ms", "0"]).status, 0);
});

test("rejects malformed data, missing files, and invalid arguments with exit code 2", t => {
    const {run, paths} = setup(t, report([step(1, "one", 1)]), report([step(1, "one", 1), step(1, "duplicate", 1)]));
    for (const [args, files, error] of [
        [[], paths, /Candidate .*: .*duplicate event ID/],
        [[], [paths[0], paths[1] + ".missing"], /Candidate .*: Could not read/],
        [[], [paths[0]], /Provide a baseline and a candidate/],
        [["--unknown"], paths, /Unknown option/],
        [["--min-increase-ms=-1"], paths, /non-negative decimal/],
        [["--min-increase-ms", "NaN"], paths, /non-negative decimal/],
        [["--min-increase-percent", "20", "--min-increase-percent", "25"], paths, /non-negative decimal/]
    ]) {
        const result = run(args, {files});
        assert.equal(result.status, 2);
        assert.match(result.stderr, error);
        assert.equal(result.stdout, "");
    }

    for (const [html, error] of [
        ["", /The file is empty/],
        ["<title>Other</title>", /Choose a Spring Boot Startup Report/],
        [title + '<!-- <script id="startup-report-events" type="application/json">[]</script> -->',
            /does not contain startup report data/],
        [title + '<script id="startup-report-events" type="application/json">alert(1)</script>',
            /Invalid startup report JSON/],
        [report([{...step(1, "child", 1), parentId: 3}]), /parent ID does not match/]
    ]) {
        writeFileSync(paths[1], html);
        const result = run();
        assert.equal(result.status, 2, result.stdout);
        assert.match(result.stderr, error);
    }
});

test("identifies empty baseline, candidate, or both and exits 2", t => {
    const {run, paths} = setup(t, report([], true), report([step(1, "one", 1)]));
    const result = run(["--min-increase-ms", "0"]);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /Baseline .*: No startup events found/);

    writeFileSync(paths[0], report([step(1, "one", 1)]));
    writeFileSync(paths[1], report([]));
    const candidate = run(["--min-increase-ms", "0"]);
    assert.equal(candidate.status, 2);
    assert.equal(candidate.stdout, "");
    assert.match(candidate.stderr, /Candidate .*: No startup events found/);

    writeFileSync(paths[0], report([]));
    const both = run();
    assert.equal(both.status, 2);
    assert.equal(both.stdout, "");
    assert.match(both.stderr, /Baseline .* and Candidate .*: No startup events found/);
});

test("shows unreadable paths without issuing workflow commands or control sequences", t => {
    const valid = report([step(1, "one", 1)]);
    const {run, paths} = setup(t, valid, valid);
    const missing = paths[0] + " missing\r\n::notice::test ##[warning]test\u001b[31m\u2028x\u202ey";
    for (const [files, role] of [
        [[missing, paths[1]], "Baseline"],
        [[paths[0], missing], "Candidate"]
    ]) {
        const result = run([], {files});
        assert.equal(result.status, 2);
        assert.equal(result.stdout, "");
        assert.ok(result.stderr.startsWith(role + " (" + JSON.stringify(paths[0]).slice(0, -1)));
        assert.match(result.stderr, / missing\\r\\n\\u\{3a\}:notice\\u\{3a\}:test \\u\{23\}#\[warning\]test/);
        assert.match(result.stderr, /\\u001b\[31m\\u\{2028\}x\\u\{202e\}y"\): Could not read/);
        assert.doesNotMatch(result.stderr, /::|##\[|[\r\u001b\u2028\u202e]/);
        assert.equal(result.stderr.trimEnd().split("\n").length, 2);
    }
});

test("exits 2 when stdout closes even if a step meets a threshold", {timeout: 10000}, async t => {
    const {paths} = setup(t, report([step(1, "one", 1)]), report([step(1, "one", 2)]));
    for (const args of [[], ["--min-increase-ms", "1"]]) {
        const child = spawn(process.execPath, [cli, ...args, ...paths], {
            stdio: ["ignore", "pipe", "pipe"], env: {...process.env, GITHUB_STEP_SUMMARY: ""}
        });
        const closed = once(child, "close");
        child.stdout.destroy();
        let stderr = "";
        child.stderr.setEncoding("utf8").on("data", chunk => { stderr += chunk; });
        const [code, signal] = await closed;
        assert.equal(signal, null, stderr);
        assert.equal(code, 2, stderr);
        assert.match(stderr, /Could not write to stdout \(EPIPE\)/);
    }
});

test("appends the same escaped Markdown to the step summary even on a regression", t => {
    const label = "# Header\n[click](https://example.org) | <b>bold</b> `code` www.example.org @actor &lt;";
    const bean = "bean|name";
    const baseline = report([step(1, "parent|name", 100, "", [step(2, label, 10, bean)])]);
    const candidate = report([step(1, "parent|name", 100, "", [step(2, label, 20, bean)])]);
    const {run, summary, paths} = setup(t, baseline, candidate);
    writeFileSync(summary, "# Existing");
    const result = run(["--min-increase-ms", "10"], {summaryPath: summary});
    assert.equal(result.status, 1, result.stderr);
    assert.equal(readFileSync(summary, "utf8"), "# Existing\n\n" + result.stdout);
    const row = result.stdout.trimEnd().split("\n").at(-1);
    assert.equal(row.split("|").length, 10);
    assert.match(row, /&#35; Header &#91;click&#93;\(https&#58;\/\/example\.org\)/);
    assert.match(row, /&#124; &#60;b&#62;bold&#60;\/b&#62; &#96;code&#96; www&#46;example\.org &#64;actor &#38;lt;/);
    assert.match(row, /bean&#124;name\) \| parent&#124;name/);
    assert.doesNotMatch(row, /<b>|\[click\]|https:|www\.example|@actor/);

    const failedWrite = run([], {summaryPath: join(paths[0], "summary.md")});
    assert.equal(failedWrite.status, 2);
    assert.match(failedWrite.stderr, /Could not append to GITHUB_STEP_SUMMARY/);
});
