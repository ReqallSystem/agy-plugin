#!/usr/bin/env node
/**
 * PostToolUse (write_file|edit_file|run_command|invoke_subagent):
 * records session activity and queues throttled documentation or plan-intent
 * nudges for PostInvocation to inject.
 *
 * Antigravity delivers failed tool calls to PostToolUse with `error` populated
 * (no separate PostToolUseFailure event). Output is always `{}`.
 */
import { basename, resolve } from 'node:path';
import { coverUntil, emitEmpty, intervalEnv, isDocumenterArgs, isGitBookkeeping, isMutatingBash, readStdin, sessionKey, throttle, touchMarker, updateState, } from './common.js';
const input = readStdin();
const sessionId = sessionKey(input);
const toolName = input.toolCall?.name ?? '';
const args = input.toolCall?.args ?? {};
const failed = typeof input.error === 'string' && input.error.trim().length > 0;
if (toolName === 'invoke_subagent') {
    if (isDocumenterArgs(args)) {
        const callId = input.toolCall?.id;
        if (callId) {
            updateState(sessionId, (st) => {
                const run = st.documenters?.[callId];
                if (!run)
                    return;
                run.done = true;
                if (!failed)
                    coverUntil(st, run.at);
            });
        }
    }
    else if (!failed) {
        touchMarker(`activity-${sessionId}`);
    }
    emitEmpty();
    process.exit(0);
}
// Detect implementation_plan.md written inside artifactDirectoryPath (Antigravity /plan flow).
if (toolName === 'write_file' || toolName === 'edit_file') {
    const targetPath = typeof args.Path === 'string' ? args.Path : '';
    const artifactDir = input.artifactDirectoryPath ?? '';
    if (targetPath &&
        artifactDir &&
        resolve(targetPath).startsWith(resolve(artifactDir)) &&
        basename(targetPath).toLowerCase() === 'implementation_plan.md') {
        touchMarker(`activity-${sessionId}`);
        updateState(sessionId, (st) => {
            st.plan_nudge_pending = true;
        });
        emitEmpty();
        process.exit(0);
    }
}
const command = args.CommandLine ?? args.command;
const mutating = toolName === 'run_command'
    ? isMutatingBash(command) && (failed || !isGitBookkeeping(command, input.error))
    : toolName === 'write_file' || toolName === 'edit_file';
if (mutating) {
    touchMarker(`activity-${sessionId}`);
    const interval = intervalEnv('REQALL_DOC_INTERVAL_MIN', 10);
    if (throttle(`doc-${sessionId}`, interval)) {
        updateState(sessionId, (st) => {
            st.doc_nudge_pending = true;
        });
    }
}
emitEmpty();
//# sourceMappingURL=post-tool.js.map