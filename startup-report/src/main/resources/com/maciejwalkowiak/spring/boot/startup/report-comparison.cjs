const startupReportComparison = (() => {
    const reportTitle = "Spring Boot Startup Analysis Report";
    const dataSelector = 'script#startup-report-events[type="application/json"]';

    function parseEvents(json) {
        let events;
        try {
            events = JSON.parse(json);
        } catch {
            throw new Error("Invalid startup report JSON.");
        }
        return groupEvents(events);
    }

    function readReport(title, data, modules) {
        if (title !== reportTitle) throw new Error("Choose a Spring Boot Startup Report HTML file.");
        if (data != null) return parseEvents(data);

        // v0.2.1 stores the JSON in the startup report's visualization module.
        for (const script of modules) {
            const match = script.match(/^\s*\/\/ used in table\s+let data = ([\s\S]*?);[^\S\r\n]*\r?\n\s*\/\/ flame chart\b/m);
            if (match) return parseEvents(match[1]);
        }
        throw new Error("The file does not contain startup report data.");
    }

    function groupEvents(events) {
        if (!Array.isArray(events)) throw new Error("Invalid startup report data.");

        const groups = new Map();
        const seenIds = new Set();
        const pending = events.map(event => ({event, parents: [], parentId: null}));
        while (pending.length) {
            const {event, parents, parentId} = pending.pop();
            if (!event || typeof event.name !== "string" || !event.name ||
                !Number.isSafeInteger(event.value) || event.value < 0 ||
                !Number.isSafeInteger(event.actualDuration) ||
                !Number.isSafeInteger(event.id) ||
                !event.tags || typeof event.tags !== "object" || Array.isArray(event.tags) ||
                Object.values(event.tags).some(value => typeof value !== "string") ||
                !Array.isArray(event.children)) {
                throw new Error("Invalid startup report data.");
            }
            if (seenIds.has(event.id)) throw new Error("Invalid startup report data: duplicate event ID.");
            if (event.parentId !== parentId) {
                throw new Error("Invalid startup report data: event parent ID does not match its position.");
            }
            seenIds.add(event.id);

            const step = [event.name, event.tags.beanName ?? ""];
            const path = [...parents, step];
            const key = JSON.stringify(path);
            const group = groups.get(key) ?? {step, parents, time: 0, count: 0};
            group.time += event.value;
            if (!Number.isSafeInteger(group.time)) throw new Error("Invalid startup report duration.");
            group.count++;
            groups.set(key, group);
            for (const child of event.children) pending.push({event: child, parents: path, parentId: event.id});
        }
        return groups;
    }

    function compareReports(baseline, comparison) {
        const keys = new Set([...baseline.keys(), ...comparison.keys()]);
        return Array.from(keys, key => {
            const before = baseline.get(key);
            const after = comparison.get(key);
            const {step, parents} = before ?? after;
            return {
                key, step, parents, before, after,
                change: (after?.time ?? 0) - (before?.time ?? 0),
                status: !before ? "Added" : !after ? "Removed" : ""
            };
        }).sort((a, b) => b.change - a.change || a.key.localeCompare(b.key));
    }

    const stepLabel = ([name, bean]) => bean ? `${name} (${bean})` : name;
    const parentPath = parents => parents.map(stepLabel).join(" → ");

    return {readReport, parseEvents, groupEvents, compareReports, dataSelector, stepLabel, parentPath};
})();

if (typeof module === "object" && module.exports) module.exports = startupReportComparison;
