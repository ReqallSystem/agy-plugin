export interface ToolCallPayload {
    id?: string;
    name?: string;
    args?: Record<string, unknown>;
}
export interface HookInput {
    conversationId?: string;
    workspacePaths?: string[];
    transcriptPath?: string;
    artifactDirectoryPath?: string;
    modelName?: string;
    lastUserInput?: string;
    hookEventName?: string;
    cwd?: string;
    toolCall?: ToolCallPayload;
    stepIdx?: number;
    error?: string;
    result?: unknown;
    toolResponse?: unknown;
    invocationNum?: number;
    initialNumSteps?: number;
    executionNum?: number;
    terminationReason?: string;
    fullyIdle?: boolean;
    continuationActive?: boolean;
    [key: string]: unknown;
}
export declare function readStdin(): HookInput;
export declare function sessionKey(input: HookInput): string;
export declare function effectiveCwd(input: HookInput): string;
/**
 * Originating-session label for Reqall write attribution:
 * `agy:<conversationId>`, coerced to the server grammar (1–128 chars,
 * `[A-Za-z0-9][A-Za-z0-9._:-]*`).
 */
export declare function sessionLabel(input: HookInput): string;
export declare function attributionNote(input: HookInput): string;
export declare function machineProjectName(): string;
export declare function extractProjectHint(text: string | undefined): string | undefined;
export declare function sameProject(a: string | undefined, b: string | undefined): boolean;
export declare function subscriptionStale(st: SessionState, name: string): boolean;
/** Canonical environment > Git > retained selection > portable metadata/path > machine. */
export declare function projectName(input: HookInput): string;
/** Emit a systemMessage step for SessionStart, PreInvocation, or PostInvocation. */
export declare function emitInjectStep(message: string, userMarkdown?: string): void;
/** Emit an empty no-op JSON object. */
export declare function emitEmpty(): void;
/** Emit a PreToolUse allow decision. */
export declare function emitPreToolAllow(): void;
/** Emit a Stop continuation decision (blocks stop and injects reason). */
export declare function emitStopContinue(reason: string): void;
export declare function throttle(key: string, intervalMin: number): boolean;
export declare function touchThrottle(key: string): void;
export declare function touchMarker(key: string): void;
export declare function readMarker(key: string): number;
export declare function clearMarker(key: string): void;
export declare function intervalEnv(name: string, defaultMin: number): number;
/**
 * Antigravity has no SessionEnd hook, so SessionStart prunes state files
 * older than 7 days to keep PLUGIN_DATA tidy.
 */
export declare function pruneStaleState(maxAgeMs?: number): void;
export interface DocumenterRun {
    at: number;
    done?: boolean;
    wrote?: boolean;
}
export interface OutcomeEntry {
    id: number;
    kind: string;
    title: string;
}
export interface SessionState {
    project_id?: number;
    project_name?: string;
    prompt_project?: string;
    subscribed_project_id?: number;
    subscribed_project_name?: string;
    subscribed_by_hook?: boolean;
    subscriptions_unavailable?: boolean;
    written_ids?: number[];
    reconciled?: number[];
    block_at?: number;
    reblocked?: boolean;
    persisted_at?: number;
    covered_until?: number;
    write_started?: Record<string, number>;
    documenters?: Record<string, DocumenterRun>;
    outcomes?: OutcomeEntry[];
    /** Queued by PostToolUse for PostInvocation to inject via injectSteps. */
    doc_nudge_pending?: boolean;
    /** Queued by PostToolUse when an implementation_plan.md artifact is written. */
    plan_nudge_pending?: boolean;
}
export declare const DOCUMENTER_GRACE_MS: number;
export declare function isDocumenterArgs(args: Record<string, unknown> | undefined): boolean;
export declare function coverUntil(st: SessionState, t: number): void;
export declare function outcomeContext(st: SessionState): string;
export declare function readState(key: string): SessionState;
export declare function updateState(key: string, mutate: (st: SessionState) => void): SessionState;
export declare function isMutatingBash(command: unknown): boolean;
export declare function isGitBookkeeping(command: unknown, error: unknown): boolean;
export interface IntentEntry {
    id: number;
    kind: string;
    title: string;
    action?: string;
    via?: 'written' | 'consulted';
    handed_off?: boolean;
}
export declare function isIntentKind(kind: unknown): kind is string;
export declare function isWritten(e: IntentEntry): boolean;
export declare function appendIntent(key: string, entry: IntentEntry): void;
export declare function readIntents(key: string): IntentEntry[];
export declare function writeIntents(key: string, intents: IntentEntry[]): void;
export declare function fmtIntent(i: IntentEntry): string;
export declare function intentContext(intents: IntentEntry[]): string;
export declare function apiKey(): string;
export declare function apiUrl(): string;
export interface McpResult {
    ok: boolean;
    data?: unknown;
    error?: string;
    unsupported?: boolean;
}
export declare function parseSseJsonRpc(raw: string, id: string): unknown;
export declare function normalizeMcpResult(rpc: unknown): McpResult;
export declare function mcpCall(tool: string, args: Record<string, unknown>, timeoutMs?: number): Promise<McpResult>;
export interface SubscriptionEvent {
    action?: string;
    record_id?: number;
    kind?: string;
    title?: string;
    actor?: string;
    session_id?: string | null;
}
export declare function isOwnEvent(ev: SubscriptionEvent, label: string, ownIds: Set<number>): boolean;
export declare function consumedOwnIds(data: unknown, ownIds: number[]): number[];
export declare function retireOwnIds(key: string, ids: number[]): void;
export declare function formatUpdates(data: unknown, ownIds: number[], label: string, maxLen?: number): string;
export declare function parseProjectId(data: unknown): number | undefined;
//# sourceMappingURL=common.d.ts.map