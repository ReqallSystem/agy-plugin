#!/usr/bin/env node
/**
 * PreToolUse & PostToolUse tracker for Reqall MCP tools and reqall-documenter
 * subagent launches. Side-effect only.
 *
 * Handles both Antigravity MCP calling conventions:
 * - Lazy-loaded: toolCall.name === "call_mcp_tool" with serverName/toolName/arguments
 * - Eager:       toolCall.name === "mcp_<server>_<tool>" (or "mcp__<server>__<tool>")
 *
 * Recovers server-assigned record/project IDs and inline link results from the
 * hook payload's `result` / `toolResponse` field when present, or from the
 * corresponding `step_index === stepIdx` entry in `transcript_full.jsonl`
 * (preferred, untruncated) / `transcript.jsonl`.
 *
 * Credits a save only when a record ID is actually proven by the response
 * (`found.id !== undefined`), excludes `proc` writes from covering prior
 * session activity so fixing a procedure never masks unsaved code edits, and
 * excludes speculative `dream` writes from both outcomes and activity coverage.
 */
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { DOCUMENTER_GRACE_MS, appendIntent, consumedOwnIds, coverUntil, emitEmpty, emitPreToolAllow, isDocumenterArgs, isIntentKind, parseProjectId, readIntents, readState, readStdin, retireOwnIds, sessionKey, updateState, } from './common.js';
const TRACKED_OPS = new Set([
    'upsert_record',
    'remember',
    'reconcile',
    'get_record',
    'upsert_link',
    'upsert_project',
    'subscribe_project',
    'poll_subscriptions',
]);
const SKIP_WALK_KEYS = new Set(['body', 'excerpt', 'thinking']);
function asObject(val) {
    if (val && typeof val === 'object' && !Array.isArray(val))
        return val;
    if (typeof val === 'string') {
        try {
            const parsed = JSON.parse(val);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
                return parsed;
        }
        catch {
            // ignore
        }
    }
    return {};
}
function resolveMcpCall(name, args) {
    if (!name)
        return undefined;
    if (name === 'call_mcp_tool') {
        const a = args ?? {};
        const server = String(a.serverName ?? a.ServerName ?? a.server ?? '').toLowerCase();
        const tool = String(a.toolName ?? a.ToolName ?? a.tool ?? '');
        if (!TRACKED_OPS.has(tool))
            return undefined;
        if (server && !server.includes('reqall'))
            return undefined;
        return { op: tool, args: asObject(a.arguments ?? a.Arguments ?? a.args) };
    }
    const match = /^mcp_+([A-Za-z0-9_-]+?)_+(upsert_record|remember|reconcile|get_record|upsert_link|upsert_project|subscribe_project|poll_subscriptions)$/.exec(name);
    if (!match)
        return undefined;
    return { op: match[2], args: args ?? {} };
}
function parseEmbeddedJson(text) {
    const t = text.trim();
    if (!t)
        return [];
    if (t.startsWith('{') || t.startsWith('[')) {
        try {
            return [JSON.parse(t)];
        }
        catch {
            // fall through to line/substring scanning
        }
    }
    // Antigravity transcript entries wrap MCP responses as prose lines followed by
    // a single-line JSON envelope, e.g.:
    //   Created At: ...
    //   Completed At: ...
    //   Created [work] #123 ...
    //   {"ok":true,"data":{...}}
    const parsed = [];
    for (const rawLine of t.split('\n')) {
        const line = rawLine.trim();
        if (!line || (line[0] !== '{' && line[0] !== '['))
            continue;
        try {
            parsed.push(JSON.parse(line));
        }
        catch {
            // ignore non-JSON line
        }
    }
    if (parsed.length > 0)
        return parsed;
    // Fallback for multi-line JSON preceded by prose.
    const objStart = t.indexOf('\n{');
    const objEnd = t.lastIndexOf('}');
    if (objStart >= 0 && objEnd > objStart) {
        try {
            return [JSON.parse(t.slice(objStart + 1, objEnd + 1))];
        }
        catch {
            // ignore
        }
    }
    return [];
}
function walk(value, found, depth = 0) {
    if (depth > 8 || value === null || value === undefined)
        return;
    if (typeof value === 'string') {
        for (const item of parseEmbeddedJson(value))
            walk(item, found, depth + 1);
        return;
    }
    if (Array.isArray(value)) {
        for (const v of value)
            walk(v, found, depth + 1);
        return;
    }
    if (typeof value === 'object') {
        const obj = value;
        if (typeof obj.ok === 'boolean' && found.ok === undefined)
            found.ok = obj.ok;
        if (obj.isError === true)
            found.ok = false;
        if (typeof obj.action === 'string' && found.action === undefined)
            found.action = obj.action;
        const rec = obj.record;
        if (rec && typeof rec === 'object') {
            const r = rec;
            if (typeof r.id === 'number')
                found.id = r.id;
            if (typeof r.kind === 'string')
                found.kind = r.kind;
            if (typeof r.title === 'string')
                found.title = r.title;
        }
        if (obj.project && typeof obj.project === 'object' && !found.project) {
            found.project = obj.project;
        }
        if (obj.subscription && typeof obj.subscription === 'object' && !found.subscription) {
            found.subscription = obj.subscription;
        }
        if (Array.isArray(obj.results) && found.poll === undefined)
            found.poll = obj;
        if (typeof obj.target_id === 'number' &&
            (obj.relationship === 'implements' || obj.relationship === 'blocks') &&
            (obj.action === 'created' || obj.action === 'existing' || obj.action === undefined) &&
            !obj.error) {
            found.linked.push(obj.target_id);
        }
        for (const [k, v] of Object.entries(obj)) {
            if (SKIP_WALK_KEYS.has(k))
                continue;
            walk(v, found, depth + 1);
        }
    }
}
function readTailLines(filePath, maxBytes) {
    let fd;
    try {
        fd = openSync(filePath, 'r');
        const size = fstatSync(fd).size;
        const start = Math.max(0, size - maxBytes);
        const len = size - start;
        if (len <= 0)
            return [];
        const buf = Buffer.alloc(len);
        readSync(fd, buf, 0, len, start);
        return buf.toString('utf-8').split('\n').reverse();
    }
    catch {
        return [];
    }
    finally {
        if (fd !== undefined)
            closeSync(fd);
    }
}
function findEntryInFile(filePath, stepIdx, toolCallId, maxBytes) {
    const lines = readTailLines(filePath, maxBytes);
    let fallbackMatch;
    for (const line of lines) {
        if (!line.trim())
            continue;
        let parsed;
        try {
            const obj = JSON.parse(line);
            if (!obj || typeof obj !== 'object' || Array.isArray(obj))
                continue;
            parsed = obj;
        }
        catch {
            // partial line at chunk boundary
            continue;
        }
        if (parsed.type === 'PLANNER_RESPONSE')
            continue;
        if (typeof stepIdx === 'number') {
            const entryStep = typeof parsed.step_index === 'number' ? parsed.step_index : parsed.stepIdx;
            if (entryStep === stepIdx)
                return parsed;
        }
        if (fallbackMatch === undefined && toolCallId) {
            if (parsed.toolCallId === toolCallId || parsed.tool_call_id === toolCallId) {
                fallbackMatch = parsed;
            }
        }
    }
    return fallbackMatch;
}
/**
 * Best-effort bounded scan of the transcript tail for the tool result entry.
 * Prefers `transcript_full.jsonl` (untruncated sibling of `transcript.jsonl`)
 * and matches by `step_index === stepIdx` (the real Antigravity transcript
 * format), falling back to `toolCallId` when `stepIdx` is absent.
 */
function readTranscriptResult(transcriptPath, stepIdx, toolCallId) {
    if (!transcriptPath || (typeof stepIdx !== 'number' && !toolCallId))
        return undefined;
    const candidates = [];
    if (/(?:^|[\\/])transcript\.jsonl$/.test(transcriptPath)) {
        candidates.push([transcriptPath.replace(/transcript\.jsonl$/, 'transcript_full.jsonl'), 256 * 1024]);
    }
    candidates.push([transcriptPath, 128 * 1024]);
    for (const [path, maxBytes] of candidates) {
        const entry = findEntryInFile(path, stepIdx, toolCallId, maxBytes);
        if (entry !== undefined)
            return entry;
    }
    return undefined;
}
const input = readStdin();
const key = sessionKey(input);
const toolName = input.toolCall?.name;
const toolCallId = input.toolCall?.id;
// PreToolUse: record submission times for upsert_record and reqall-documenter launches.
if (input.hookEventName === 'PreToolUse') {
    if (toolName === 'invoke_subagent' && isDocumenterArgs(input.toolCall?.args) && toolCallId) {
        const now = Date.now();
        updateState(key, (st) => {
            const kept = Object.entries(st.documenters ?? {}).filter(([, run]) => now - run.at < 3 * DOCUMENTER_GRACE_MS);
            st.documenters = Object.fromEntries([...kept.slice(-19), [toolCallId, { at: now }]]);
        });
    }
    else {
        const mcp = resolveMcpCall(toolName, input.toolCall?.args);
        if ((mcp?.op === 'upsert_record' || mcp?.op === 'remember') && toolCallId) {
            updateState(key, (st) => {
                const kept = Object.entries(st.write_started ?? {}).slice(-49);
                st.write_started = Object.fromEntries([...kept, [toolCallId, Date.now()]]);
            });
        }
    }
    emitPreToolAllow();
    process.exit(0);
}
// PostToolUse
const mcp = resolveMcpCall(toolName, input.toolCall?.args);
if (!mcp) {
    emitEmpty();
    process.exit(0);
}
const { op, args: toolInput } = mcp;
const found = { linked: [] };
const directResult = input.result !== undefined ? input.result : input.toolResponse;
if (directResult !== undefined)
    walk(directResult, found);
if (found.id === undefined &&
    found.ok === undefined &&
    found.project === undefined &&
    found.subscription === undefined &&
    found.poll === undefined &&
    found.linked.length === 0) {
    const transcriptEntry = readTranscriptResult(input.transcriptPath, input.stepIdx, toolCallId);
    if (transcriptEntry !== undefined)
        walk(transcriptEntry, found);
}
const failed = found.ok === false || (typeof input.error === 'string' && input.error.trim().length > 0);
if (op === 'upsert_project' && !failed) {
    const id = parseProjectId({ project: found.project });
    const name = typeof found.project?.name === 'string'
        ? found.project.name
        : typeof toolInput.name === 'string'
            ? toolInput.name
            : undefined;
    if (id !== undefined) {
        updateState(key, (st) => {
            st.project_id = id;
            if (name)
                st.project_name = name;
            if (name && st.subscribed_project_id === id)
                st.subscribed_project_name = name;
        });
    }
}
else if (op === 'subscribe_project' && !failed) {
    const pid = typeof found.subscription?.project_id === 'number'
        ? found.subscription.project_id
        : typeof toolInput.project_id === 'number'
            ? toolInput.project_id
            : undefined;
    if (pid !== undefined) {
        updateState(key, (st) => {
            st.subscribed_project_id = pid;
            st.subscribed_project_name = st.project_id === pid ? st.project_name : undefined;
        });
    }
}
else if (op === 'poll_subscriptions' && !failed) {
    const own = readState(key).written_ids ?? [];
    if (own.length > 0 && found.poll !== undefined)
        retireOwnIds(key, consumedOwnIds(found.poll, own));
}
else if (op === 'upsert_link' && !failed) {
    const rel = toolInput.relationship;
    const isRecords = (t) => t === undefined || t === 'records';
    const wellFormed = isRecords(toolInput.source_table) &&
        isRecords(toolInput.target_table) &&
        toolInput.source_id !== toolInput.target_id;
    const fromInput = typeof toolInput.target_id === 'number' && (rel === 'implements' || rel === 'blocks')
        ? [toolInput.target_id]
        : [];
    const targets = wellFormed ? (found.linked.length > 0 ? found.linked : found.ok === true ? fromInput : []) : [];
    const intentIds = new Set(readIntents(key).map((i) => i.id));
    const covered = targets.filter((t) => intentIds.has(t));
    if (covered.length > 0) {
        updateState(key, (st) => {
            st.reconciled = [...new Set([...(st.reconciled ?? []), ...covered])];
        });
    }
}
else if (op === 'reconcile' && !failed) {
    const intentIds = new Set(readIntents(key).map((i) => i.id));
    const covered = found.linked.filter((t) => intentIds.has(t));
    if (covered.length > 0) {
        updateState(key, (st) => {
            st.reconciled = [...new Set([...(st.reconciled ?? []), ...covered])];
        });
    }
}
else if (op === 'get_record' || op === 'upsert_record' || op === 'remember') {
    const via = op === 'get_record' ? 'consulted' : 'written';
    // Credit needs proof of a save/read: the record ID in the response, not just
    // the absence of an error flag or an unverified input id.
    const saved = found.id !== undefined;
    const id = found.id;
    const kind = found.kind ?? (via === 'written' ? toolInput.kind : undefined);
    const title = found.title ??
        (typeof toolInput.title === 'string' ? toolInput.title : id !== undefined ? `record ${id}` : 'untitled');
    if (saved && id !== undefined && !failed && isIntentKind(kind)) {
        appendIntent(key, { id, kind, title, action: found.action, via });
    }
    if (via === 'written') {
        const intentIds = new Set(readIntents(key).map((i) => i.id));
        const covered = saved && !failed ? found.linked.filter((t) => intentIds.has(t)) : [];
        updateState(key, (st) => {
            const started = toolCallId ? st.write_started?.[toolCallId] : undefined;
            if (toolCallId && st.write_started)
                delete st.write_started[toolCallId];
            if (!saved || failed || id === undefined)
                return;
            st.written_ids = [...new Set([...(st.written_ids ?? []), id])].slice(-200);
            // Speculative dream writes do not summarize session code work: keep them
            // in written_ids, but exclude them from outcomes, reconciliation, and
            // activity coverage.
            if (!isIntentKind(kind) && kind !== 'dream') {
                if (typeof kind === 'string') {
                    const rest = (st.outcomes ?? []).filter((o) => o.id !== id);
                    st.outcomes = [...rest, { id, kind, title: String(title).slice(0, 160) }].slice(-20);
                }
                if (covered.length > 0)
                    st.reconciled = [...new Set([...(st.reconciled ?? []), ...covered])];
                // Updating a procedure (proc) does not summarize prior code edits:
                // exclude proc from advancing persisted_at / covered_until so Stop
                // still prompts for unsaved session work.
                if (kind !== 'proc') {
                    st.persisted_at = Date.now();
                    if (started !== undefined)
                        coverUntil(st, started);
                    else if (!toolCallId)
                        coverUntil(st, st.persisted_at);
                }
            }
        });
    }
}
emitEmpty();
//# sourceMappingURL=reqall-track.js.map