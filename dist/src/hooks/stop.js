#!/usr/bin/env node
/**
 * Stop: continue the loop when work is owed to Reqall, then verify it.
 *
 * Antigravity Stop contract:
 * - Only acts on normal turn completion (`terminationReason === "NO_TOOL_CALL"`,
 *   or omitted in tests). Never blocks USER_CANCELED, ERROR, MAX_INVOCATIONS,
 *   MAX_FORCED_INVOCATIONS, MAX_TOKEN_BUDGET_EXCEEDED, or TERMINAL_CUSTOM_HOOK.
 * - Uses `continuationActive` (Antigravity's loop-safety flag) to run the
 *   verification pass on the second entry.
 * - Emits `{"decision": "continue", "reason": "..."}` to hold the turn, or `{}`
 *   to let the turn end cleanly.
 */
import { DOCUMENTER_GRACE_MS, clearMarker, emitEmpty, emitStopContinue, fmtIntent, intentContext, intervalEnv, isWritten, outcomeContext, projectName, readIntents, readMarker, readState, readStdin, sessionKey, sessionLabel, throttle, touchThrottle, updateState, writeIntents, } from './common.js';
const input = readStdin();
// Never interrupt cancellations, errors, token/invocation limits, or custom terminations.
if (input.terminationReason && input.terminationReason !== 'NO_TOOL_CALL') {
    emitEmpty();
    process.exit(0);
}
const sessionId = sessionKey(input);
const activityKey = `activity-${sessionId}`;
const persistKey = `persist-${sessionId}`;
const intentKey = sessionId;
if (!input.continuationActive) {
    const name = projectName(input);
    const intents = readIntents(intentKey);
    const state = readState(sessionId);
    const reason = `[reqall] Unpersisted work: follow the Reqall \`persist\` skill with project_name="${name}" ` +
        `before finishing (Reqall writes carry session_id="${sessionLabel(input)}" where the ` +
        `schema lists it). If none of it merits a record, say "Nothing to persist." and finish.` +
        outcomeContext(state) +
        intentContext(intents);
    const activity = readMarker(activityKey);
    const reconciled = new Set(state.reconciled ?? []);
    const owed = intents.filter((i) => isWritten(i) && !reconciled.has(i.id));
    const covered = activity > 0 && (state.covered_until ?? 0) >= activity;
    const now = Date.now();
    const documenterRunning = Object.values(state.documenters ?? {}).some((run) => !run.done && run.at >= activity && now - run.at < DOCUMENTER_GRACE_MS);
    const intentsSettled = activity === 0 && intents.some(isWritten);
    if (owed.length === 0 && (covered || intentsSettled)) {
        clearMarker(activityKey);
        touchThrottle(persistKey);
        if (intents.length > 0)
            writeIntents(intentKey, []);
        updateState(sessionId, (st) => {
            delete st.block_at;
            delete st.reblocked;
            delete st.reconciled;
        });
        emitEmpty();
    }
    else if (owed.length === 0 && activity > 0 && documenterRunning) {
        // Documenter is still running; leave the marker for the next Stop.
        emitEmpty();
    }
    else if (activity > 0 || owed.length > 0) {
        const interval = intervalEnv('REQALL_PERSIST_INTERVAL_MIN', 30);
        if (throttle(persistKey, interval)) {
            updateState(sessionId, (st) => {
                st.block_at = Date.now();
                st.reblocked = false;
            });
            emitStopContinue(reason);
        }
        else {
            emitEmpty();
        }
    }
    else {
        const idleInterval = intervalEnv('REQALL_IDLE_PERSIST_INTERVAL_MIN', 0);
        if (idleInterval > 0 && throttle(persistKey, idleInterval)) {
            emitStopContinue(reason);
        }
        else {
            emitEmpty();
        }
    }
}
else {
    const st = readState(sessionId);
    if (st.block_at) {
        clearMarker(activityKey);
        const intents = readIntents(intentKey);
        const reconciled = new Set(st.reconciled ?? []);
        const uncovered = intents.filter((i) => isWritten(i) && !reconciled.has(i.id));
        if (uncovered.length > 0 && !st.reblocked) {
            updateState(sessionId, (s) => (s.reblocked = true));
            const persisted = (st.persisted_at ?? 0) >= st.block_at;
            emitStopContinue(`[reqall] Persist ran but no outcome record links to ${uncovered.map(fmtIntent).join('; ')}. ` +
                (persisted
                    ? `Add the link inline via upsert_record on the existing work/todo record (id + links: ` +
                        `[{target_id: <intent id>, relationship: "implements" | "blocks"}]). `
                    : `Upsert the session's work record with links: [{target_id: <intent id>, relationship: "implements"}], ` +
                        `or a todo/open gap with relationship "blocks". `) +
                `If genuinely nothing was done toward this intent, say so and finish.`);
        }
        else {
            writeIntents(intentKey, uncovered);
            updateState(sessionId, (s) => {
                delete s.block_at;
                delete s.reblocked;
                delete s.reconciled;
            });
            emitEmpty();
        }
    }
    else {
        emitEmpty();
    }
}
//# sourceMappingURL=stop.js.map