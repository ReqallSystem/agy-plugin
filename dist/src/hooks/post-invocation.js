#!/usr/bin/env node
/**
 * PostInvocation: drains pending nudges queued by PostToolUse and injects them
 * into the trajectory via Antigravity's `injectSteps` contract.
 *
 * Antigravity's PostToolUse hook cannot inject system messages directly (it only
 * supports `overwriteResult`), whereas PostInvocation runs right after tool
 * calls finish and supports `injectSteps`.
 */
import { attributionNote, emitEmpty, emitInjectStep, machineProjectName, projectName, readState, readStdin, sessionKey, updateState, } from './common.js';
const input = readStdin();
const sessionId = sessionKey(input);
const st = readState(sessionId);
if (!st.plan_nudge_pending && !st.doc_nudge_pending) {
    emitEmpty();
    process.exit(0);
}
const hadPlan = Boolean(st.plan_nudge_pending);
const hadDoc = Boolean(st.doc_nudge_pending);
updateState(sessionId, (s) => {
    delete s.plan_nudge_pending;
    delete s.doc_nudge_pending;
});
const name = projectName(input);
const chunks = [];
if (hadPlan) {
    chunks.push(`[reqall] An implementation plan artifact was updated. Once the user approves the plan, ` +
        `follow the Reqall \`intend\` skill with project_name="${name}" BEFORE editing source ` +
        `files: search for an existing spec/arch covering the plan and update/link it, otherwise ` +
        `upsert ONE record (kind spec for new behavior, arch for a structural decision) with inline ` +
        `links to related records. ${attributionNote(input)}`);
}
if (hadDoc) {
    chunks.push(`[reqall] Recent tool activity may be worth persisting. When you reach a natural pause, ` +
        `launch the \`reqall-documenter\` subagent via invoke_subagent (with Model: "flash" when ` +
        `available) passing a concise summary of all work in this session not yet recorded in ` +
        `Reqall and project_name="${name}". It follows the \`document\` skill and silently skips ` +
        `trivial changes. Routing: machine-specific config/fixes -> "${machineProjectName()}", ` +
        `account-wide preferences/conventions -> ".user", repo work -> the given project_name. ` +
        `Include verbatim: ${attributionNote(input)}`);
}
if (chunks.length > 0)
    emitInjectStep(chunks.join('\n\n'));
else
    emitEmpty();
//# sourceMappingURL=post-invocation.js.map