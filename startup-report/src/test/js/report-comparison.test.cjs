const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const {test} = require("node:test");
const {runInNewContext} = require("node:vm");

const html = readFileSync(join(__dirname,
    "../../main/resources/com/maciejwalkowiak/spring/boot/startup/startup-analysis.html"), "utf8");
const [, script] = html.match(/<script id="startup-report-comparison-logic">([\s\S]*?)<\/script>/);
const {groupEvents, compareReports} = runInNewContext(script + "\nstartupReportComparison");

function event(id, name, value, {beanName, children = []} = {}) {
    for (const child of children) child.parentId = id;
    return {
        id, parentId: null, name, value, actualDuration: value, children,
        tags: beanName ? {beanName} : {}
    };
}

test("groups repetitions and matches by step, bean and parent path across reordered runs", () => {
    const baseline = groupEvents([
        event(1, "parent", 20, {children: [
            event(2, "instantiate", 3, {beanName: "alpha"}),
            event(3, "instantiate", 4, {beanName: "alpha"}),
            event(4, "instantiate", 6, {beanName: "beta"})
        ]}),
        event(5, "other parent", 10, {children: [event(6, "instantiate", 2, {beanName: "alpha"})]})
    ]);
    const comparison = groupEvents([
        event(20, "other parent", 10, {children: [event(21, "instantiate", 2, {beanName: "alpha"})]}),
        event(3, "parent", 25, {children: [
            event(2, "instantiate", 6, {beanName: "beta"}),
            event(1, "instantiate", 12, {beanName: "alpha"})
        ]})
    ]);

    const rows = compareReports(baseline, comparison);
    assert.equal(rows.length, 5);
    const alpha = rows.find(row => row.step[1] === "alpha" && row.parents[0][0] === "parent");
    assert.equal(alpha.before.time, 7);
    assert.equal(alpha.after.time, 12);
    assert.equal(alpha.change, 5);
    assert.equal(alpha.before.count, 2);
    assert.equal(alpha.after.count, 1);
    assert.equal(rows.filter(row => row.change === 0).length, 3);
    assert.ok(rows.every(row => row.status === ""));
});

test("distinguishes zero-time additions and removals from matches", () => {
    const baseline = groupEvents([event(1, "removed", 0), event(2, "common", 7)]);
    const comparison = groupEvents([event(1, "added", 0), event(2, "common", 5)]);
    assert.deepEqual(Array.from(compareReports(baseline, comparison),
        row => [row.step[0], row.status, row.change]), [
        ["added", "Added", 0], ["removed", "Removed", 0], ["common", "", -2]
    ]);
    assert.ok(compareReports(baseline, baseline).every(row => row.change === 0 && row.status === ""));
    assert.equal(compareReports(groupEvents([]), groupEvents([])).length, 0);
});

test("rejects damaged event trees and out-of-range durations", () => {
    assert.throws(() => groupEvents({}), /Invalid startup report data/);
    assert.throws(() => groupEvents([event(1, "step", -1)]), /Invalid startup report data/);
    assert.throws(() => groupEvents([event(1, "step", 3, {children: [{name: "broken"}]})]),
        /Invalid startup report data/);
    assert.throws(() => groupEvents([event(1, "repeat", Number.MAX_SAFE_INTEGER), event(2, "repeat", 1)]),
        /Invalid startup report duration/);
});

test("rejects duplicate IDs across different branches of the same report", () => {
    const duplicateIds = [
        event(0, "left", 10, {children: [event(2, "first", 2)]}),
        event(1, "right", 10, {children: [event(2, "second", 3)]})
    ];
    assert.throws(() => groupEvents(duplicateIds), /duplicate event ID/);
});

test("validates null root parents and exact child parents, including ID zero", () => {
    const child = event(2, "child", 2);
    const root = event(0, "root", 10, {children: [child]});
    const otherRoot = event(1, "other root", 10);
    const events = [root, otherRoot];
    assert.equal(groupEvents(events).size, 3);

    root.parentId = 1;
    assert.throws(() => groupEvents(events), /parent ID does not match/);
    root.parentId = null;
    child.parentId = 1;
    assert.throws(() => groupEvents(events), /parent ID does not match/);
    child.parentId = null;
    assert.throws(() => groupEvents(events), /parent ID does not match/);
});
