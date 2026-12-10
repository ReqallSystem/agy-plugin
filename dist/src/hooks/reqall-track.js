#!/usr/bin/env node
/**
 * PreToolUse & PostToolUse tracker for Reqall MCP tools and reqall-documenter
 * subagent launches. Side-effect only.
 *
 * Handles both Antigravity MCP calling conventions:
 * - Lazy-loaded: toolCall.name === "call_mcp_tool" with serverName/toolName/arguments
 * - Eager:       toolCall.name === "mcp_<server>_<tool>" (or "mcp__<server>__<tool>")
 *
 * Because Antigravity's PostToolUse payload does not include the tool result
 * directly, this hook reads structured intent/link/project data from toolCall.args
 * and optionally inspects the tail of `transcriptPath` (when present and flushed)
 * to recover server-assigned record/project IDs and inline link results.
 */
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { DOCUMENTER_GRACE_MS, appendIntent, consumedOwnIds, coverUntil, emitEmpty, emitPreToolAllow, isDocumenterArgs, isIntentKind, parseProjectId, readIntents, readState, readStdin, retireOwnIds, sessionKey, updateState, } from './common.js';
const TRACKED_OPS = new Set([
    'upsert_record',
    'get_record',
    'upsert_link',
    'upsert_project',
    'subscribe_project',
    'poll_subscriptions',
]);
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
    const match = /^mcp_+([A-Za-z0-9_-]+?)_+(upsert_record|get_record|upsert_link|upsert_project|subscribe_project|poll_subscriptions)$/.exec(name);
    if (!match)
        return undefined;
    return { op: match[2], args: args ?? {} };
}
function walk(value, found, depth = 0) {
    if (depth > 8 || value === null || value === undefined)
        return;
    if (typeof value === 'string') {
        const t = value.trim();
        if (t.startsWith('{') || t.startsWith('[')) {
            try {
                walk(JSON.parse(t), found, depth + 1);
            }
            catch {
                // ignore
            }
        }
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
        for (const v of Object.values(obj))
            walk(v, found, depth + 1);
    }
}
/**
 * Best-effort scan of the tail of transcriptPath for a tool result matching
 * toolCallId. Fast O(1) bounded read (32 KiB max).
 */
function readTranscriptResult(transcriptPath, toolCallId) {
    if (!transcriptPath || !toolCallId)
        return undefined;
    let fd;
    try {
        fd = openSync(transcriptPath, 'r');
        const size = fstatSync(fd).size;
        const maxRead = 32 * 1024;
        const start = Math.max(0, size - maxRead);
        const len = size - start;
        if (len <= 0)
            return undefined;
        const buf = Buffer.alloc(len);
        readSync(fd, buf, 0, len, start);
        const lines = buf.toString('utf-8').split('\n').reverse();
        for (const line of lines) {
            if (!line.includes(toolCallId))
                continue;
            try {
                return JSON.parse(line);
            }
            catch {
                // partial line at chunk boundary
            }
        }
    }
    catch {
        // unreadable or absent
    }
    finally {
        if (fd !== undefined)
            closeSync(fd);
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
        if (mcp?.op === 'upsert_record' && toolCallId) {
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
const transcriptEntry = readTranscriptResult(input.transcriptPath, toolCallId);
if (transcriptEntry !== undefined)
    walk(transcriptEntry, found);
const failed = found.ok === false || (typeof input.error === 'string' && input.error.trim().length > 0);
if (op === 'upsert_project' && !failed) {
    const id = parseProjectId({ project: found.project });
    const name = typeof found.project?.name === 'string'
        ? found.project.name
        : typeof toolInput.name === 'string'
            ? toolInput.name
            : undefined;
    updateState(key, (st) => {
        if (id !== undefined)
            st.project_id = id;
        if (name)
            st.project_name = name;
        if (name && id !== undefined && st.subscribed_project_id === id)
            st.subscribed_project_name = name;
    });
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
            st.subscribed_project_name = st.project_id === pid || st.project_id === undefined ? st.project_name : undefined;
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
    const targets = wellFormed ? (found.linked.length > 0 ? found.linked : fromInput) : [];
    const intentIds = new Set(readIntents(key).map((i) => i.id));
    const covered = targets.filter((t) => intentIds.has(t));
    if (covered.length > 0) {
        updateState(key, (st) => {
            st.reconciled = [...new Set([...(st.reconciled ?? []), ...covered])];
        });
    }
}
else if (op === 'get_record' || op === 'upsert_record') {
    const via = op === 'get_record' ? 'consulted' : 'written';
    const id = found.id ?? (typeof toolInput.id === 'number' ? toolInput.id : undefined);
    const kind = found.kind ?? (via === 'written' ? toolInput.kind : undefined);
    const title = found.title ??
        (typeof toolInput.title === 'string' ? toolInput.title : id !== undefined ? `record ${id}` : 'untitled');
    if (id !== undefined && !failed && isIntentKind(kind)) {
        appendIntent(key, { id, kind, title, action: found.action, via });
    }
    if (via === 'written' && !failed) {
        // Also extract inline links from toolInput when transcript didn't provide per-link results.
        const inputLinks = [];
        if (Array.isArray(toolInput.links)) {
            for (const link of toolInput.links) {
                if (!link || typeof link !== 'object')
                    continue;
                const l = link;
                if (typeof l.target_id === 'number' &&
                    (l.relationship === 'implements' || l.relationship === 'blocks') &&
                    (l.target_table === undefined || l.target_table === 'records')) {
                    inputLinks.push(l.target_id);
                }
            }
        }
        const allLinked = found.linked.length > 0 ? found.linked : inputLinks;
        const intentIds = new Set(readIntents(key).map((i) => i.id));
        const covered = allLinked.filter((t) => intentIds.has(t));
        updateState(key, (st) => {
            const started = toolCallId ? st.write_started?.[toolCallId] : undefined;
            if (toolCallId && st.write_started)
                delete st.write_started[toolCallId];
            if (id !== undefined)
                st.written_ids = [...new Set([...(st.written_ids ?? []), id])].slice(-200);
            if (!isIntentKind(kind)) {
                st.persisted_at = Date.now();
                if (started !== undefined)
                    coverUntil(st, started);
                else
                    coverUntil(st, st.persisted_at);
                if (id !== undefined && typeof kind === 'string') {
                    const rest = (st.outcomes ?? []).filter((o) => o.id !== id);
                    st.outcomes = [...rest, { id, kind, title: String(title).slice(0, 160) }].slice(-20);
                }
                if (covered.length > 0)
                    st.reconciled = [...new Set([...(st.reconciled ?? []), ...covered])];
            }
        });
    }
}
emitEmpty();
//# sourceMappingURL=reqall-track.js.map