#!/usr/bin/env node
/**
 * SessionStart: bootstrap Reqall project context once per session and prune
 * stale state files from PLUGIN_DATA.
 */
import { apiKey, attributionNote, emitInjectStep, machineProjectName, projectName, pruneStaleState, readState, readStdin, sessionKey, subscriptionStale, } from './common.js';
const input = readStdin();
pruneStaleState();
const sessionId = sessionKey(input);
const name = projectName(input);
const st = readState(sessionId);
const stale = subscriptionStale(st, name);
const subscribe = apiKey()
    ? ''
    : stale
        ? `(4) unsubscribe_project with project_id=${st.subscribed_project_id} and subscriber="${sessionId}" ` +
            (st.subscribed_project_name === undefined
                ? `(project name unknown), then subscribe_project `
                : `(bound to "${st.subscribed_project_name}", no longer this session's project), then subscribe_project `) +
            `with the new project_id and subscriber="${sessionId}" so later turns poll the right project. `
        : st.subscribed_project_id !== undefined
            ? ''
            : `(4) subscribe_project with that project_id and subscriber="${sessionId}" so later turns can poll ` +
                `for changes made by other sessions. `;
emitInjectStep(`[reqall] Follow the Reqall \`context\` skill with project_name="${name}": ` +
    `(1) call upsert_project using EXACTLY name="${name}", ` +
    `(2) recall context relevant to the user's task (recall when the server offers it; otherwise search, ` +
    `with include_body: true when supported), ` +
    `(3) list unfinished work for this project (unfinished when the server offers it; otherwise open records), ` +
    `and its procedures (kind=proc) when the server offers that kind. ` +
    subscribe +
    `Skip the implications check unless the task changes existing tracked work ` +
    `(implications when the server offers it; otherwise impact, with direction: "semantic" when supported). ` +
    `Reserved routing: machine-specific config/fixes -> "${machineProjectName()}", ` +
    `account-wide preferences/conventions -> ".user". conversationId="${sessionId}". ` +
    attributionNote(input));
//# sourceMappingURL=session-start.js.map