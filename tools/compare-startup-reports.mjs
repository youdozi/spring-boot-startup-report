import {appendFileSync, readFileSync} from "node:fs";
import {finished} from "node:stream/promises";
import {parseArgs} from "node:util";
import {parseFragment} from "parse5";
import comparison from "../startup-report/src/main/resources/com/maciejwalkowiak/spring/boot/startup/report-comparison.cjs";

const {readReport, compareReports, stepLabel, parentPath} = comparison;
const usage = "Usage: node tools/compare-startup-reports.mjs [--min-increase-ms N] " +
    "[--min-increase-percent N] [--] BASELINE.html CANDIDATE.html";

function reportLabel(role, path) {
    return `${role} (${JSON.stringify(path)})`;
}

function loadReport(path, label) {
    let html;
    try {
        html = readFileSync(path, "utf8");
    } catch (error) {
        throw new Error(`${label}: Could not read the report (${error.code ?? "file error"}).`);
    }
    if (!html.trim()) throw new Error(`${label}: The file is empty.`);

    const pending = [parseFragment(html)];
    let title;
    let data;
    const modules = [];
    while (pending.length) {
        const node = pending.pop();
        if (node.tagName === "title" && title === undefined) {
            title = node.childNodes.map(child => child.value ?? "").join("");
        }
        if (node.tagName === "script") {
            const attribute = name => node.attrs.find(attr => attr.name === name && !attr.namespace)?.value;
            const type = attribute("type");
            const source = node.childNodes.map(child => child.value ?? "").join("");
            if (data === undefined && type === "application/json" && attribute("id") === "startup-report-events") {
                data = source;
            }
            if (type === "module" && attribute("src") === undefined) modules.push(source);
        }
        const children = node.childNodes ?? [];
        for (let i = children.length - 1; i >= 0; i--) pending.push(children[i]);
    }

    try {
        return readReport(title, data, modules);
    } catch (error) {
        throw new Error(`${label}: ${error.message}`);
    }
}

function decimalThreshold(values, flag) {
    if (!values) return null;
    if (values.length !== 1 || !/^\d+(?:\.\d+)?$/.test(values[0])) {
        throw new Error(`Provide one non-negative decimal for --${flag}.`);
    }
    const [whole, fraction = ""] = values[0].split(".");
    return {value: BigInt(whole + fraction), scale: 10n ** BigInt(fraction.length)};
}

function meetsThreshold(change, baseline, absolute, relative) {
    if (!baseline || (!absolute && !relative)) return false;
    const increase = BigInt(change);
    return (!absolute || increase * absolute.scale >= absolute.value) &&
        (!relative || increase * 100n * relative.scale >= BigInt(baseline) * relative.value);
}

function markdownCell(text) {
    return text.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim()
        .replace(/[&<>`[\]!*_~|\\#@:]/g, char => `&#${char.charCodeAt(0)};`)
        .replace(/www\./gi, match => match.slice(0, -1) + "&#46;");
}

function summarize(rows, absolute, relative) {
    const additions = rows.filter(row => row.status === "Added").length;
    const removals = rows.filter(row => row.status === "Removed").length;
    const increases = rows.filter(row => !row.status && row.change > 0);
    const regressions = increases.filter(row => meetsThreshold(row.change, row.before.time, absolute, relative));
    const lines = [
        "### Startup report comparison",
        "",
        `Matched steps: ${rows.length - additions - removals} · Added: ${additions} · Removed: ${removals}`,
        "",
        absolute || relative ? `Regressions: ${regressions.length}` : "Thresholds disabled.",
        ""
    ];
    if (!increases.length) {
        lines.push("No matched steps increased in duration.");
    } else {
        const shown = increases.slice(0, 10);
        lines.push(increases.length > shown.length ? "Largest matched increases (top 10)." : "Largest matched increases.");
        if (regressions.length && !shown.includes(regressions[0])) {
            shown.push(regressions[0]);
            lines.push("The largest regression is also shown.");
        }
        lines.push("",
            "| Step | Parent path | Baseline (ms) | Candidate (ms) | Increase (ms) | Increase (%) | Occurrences | Regression |",
            "| --- | --- | ---: | ---: | ---: | ---: | --- | --- |");
        const flagged = new Set(regressions);
        for (const row of shown) {
            const {before, after, change, parents, step} = row;
            const percent = before.time ? "+" + (change / before.time * 100).toFixed(2) : "—";
            lines.push(`| ${markdownCell(stepLabel(step))} | ${markdownCell(parentPath(parents)) || "—"} | ` +
                `${before.time} | ${after.time} | +${change} | ${percent} | ${before.count} → ${after.count} | ` +
                `${flagged.has(row) ? "Yes" : "—"} |`);
        }
    }
    return {markdown: lines.join("\n") + "\n", regression: regressions.length > 0};
}

async function writeStdout(text) {
    try {
        await finished(process.stdout.end(text), {cleanup: true});
    } catch (error) {
        throw new Error(`Could not write to stdout (${error.code ?? "output error"}).`);
    }
}

try {
    if (process.argv.length === 3 && process.argv[2] === "--help") {
        await writeStdout(usage + "\n");
    } else {
        const {values, positionals} = parseArgs({
            options: {
                "min-increase-ms": {type: "string", multiple: true},
                "min-increase-percent": {type: "string", multiple: true}
            },
            allowPositionals: true
        });
        if (positionals.length !== 2) throw new Error("Provide a baseline and a candidate HTML file.");

        const absolute = decimalThreshold(values["min-increase-ms"], "min-increase-ms");
        const relative = decimalThreshold(values["min-increase-percent"], "min-increase-percent");
        const [baselinePath, candidatePath] = positionals;
        const baselineLabel = reportLabel("Baseline", baselinePath);
        const candidateLabel = reportLabel("Candidate", candidatePath);
        const baseline = loadReport(baselinePath, baselineLabel);
        const candidate = loadReport(candidatePath, candidateLabel);
        const empty = [];
        if (!baseline.size) empty.push(baselineLabel);
        if (!candidate.size) empty.push(candidateLabel);
        if (empty.length) throw new Error(`${empty.join(" and ")}: No startup events found.`);

        const rows = compareReports(baseline, candidate);
        const {markdown, regression} = summarize(rows, absolute, relative);

        await writeStdout(markdown);
        if (process.env.GITHUB_STEP_SUMMARY) {
            try {
                appendFileSync(process.env.GITHUB_STEP_SUMMARY, "\n\n" + markdown, "utf8");
            } catch (error) {
                throw new Error(`Could not append to GITHUB_STEP_SUMMARY (${error.code ?? "file error"}).`);
            }
        }
        process.exitCode = regression ? 1 : 0;
    }
} catch (error) {
    // Escape line breaks, terminal controls, and workflow command prefixes in untrusted diagnostics.
    console.error(error.message.replace(/:(?=:)|#(?=#\[)|[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,
        char => `\\u{${char.codePointAt(0).toString(16)}}`));
    console.error(usage);
    process.exitCode = 2;
}
