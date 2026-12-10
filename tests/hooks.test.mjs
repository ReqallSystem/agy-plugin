import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const HOOKS_DIR = join(ROOT, 'dist', 'src', 'hooks');

function runHook(script, payload, envOverrides = {}) {
  const stdout = execFileSync(process.execPath, [join(HOOKS_DIR, script)], {
    input: JSON.stringify(payload),
    encoding: 'utf-8',
    env: {
      ...process.env,
      REQALL_API_KEY: '',
      REQALL_PROJECT_NAME: '',
      ...envOverrides,
    },
  });
  return stdout.trim() ? JSON.parse(stdout) : null;
}

describe('Reqall Antigravity Hooks', () => {
  let dataDir;
  let workDir;

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), 'reqall-agy-test-data-'));
    workDir = mkdtempSync(join(tmpdir(), 'reqall-agy-test-work-'));
  });

  afterEach(() => {
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(workDir, { recursive: true, force: true });
  });

  it('SessionStart emits strict injectSteps with agy: session attribution and subscribe step', () => {
    const out = runHook(
      'session-start.js',
      {
        conversationId: 'conv-123',
        cwd: workDir,
        hookEventName: 'SessionStart',
      },
      { PLUGIN_DATA: dataDir, REQALL_PROJECT_NAME: 'acme/widget' },
    );

    assert.ok(Array.isArray(out.injectSteps));
    assert.equal(out.injectSteps.length, 1);
    const msg = out.injectSteps[0].systemMessage.systemMessage;
    assert.match(msg, /project_name="acme\/widget"/);
    assert.match(msg, /session_id="agy:conv-123"/);
    assert.match(msg, /subscribe_project/);
  });

  it('PreInvocation gates on invocationNum === 0 and remembers project_name hint', () => {
    const env = { PLUGIN_DATA: dataDir, REQALL_INTENT_INTERVAL_MIN: '0' };

    // invocationNum > 0 must short-circuit to {}
    const followUp = runHook(
      'pre-invocation.js',
      {
        conversationId: 'conv-pre',
        cwd: workDir,
        invocationNum: 2,
        lastUserInput: 'Implement a brand new authentication subsystem with OAuth2 support',
        hookEventName: 'PreInvocation',
      },
      env,
    );
    assert.deepEqual(followUp, {});

    // invocationNum === 0 extracts project_name hint and injects intent nudge
    const first = runHook(
      'pre-invocation.js',
      {
        conversationId: 'conv-pre',
        cwd: workDir,
        invocationNum: 0,
        lastUserInput: 'project_name=org/custom-app Please implement the new caching layer across the API',
        hookEventName: 'PreInvocation',
      },
      env,
    );
    assert.ok(Array.isArray(first.injectSteps));
    const msg = first.injectSteps[0].systemMessage.systemMessage;
    assert.match(msg, /project_name="org\/custom-app"/);
    assert.match(msg, /intend/);
  });

  it('PostToolUse ignores read-only and successful git bookkeeping, counts edits, and queues PostInvocation nudge', () => {
    const env = { PLUGIN_DATA: dataDir, REQALL_PROJECT_NAME: 'acme/app', REQALL_DOC_INTERVAL_MIN: '0' };

    // Read-only run_command -> no nudge queued
    const ro = runHook(
      'post-tool.js',
      {
        conversationId: 'conv-act',
        cwd: workDir,
        hookEventName: 'PostToolUse',
        toolCall: { id: 't1', name: 'run_command', args: { CommandLine: 'git status' } },
      },
      env,
    );
    assert.deepEqual(ro, {});
    assert.deepEqual(
      runHook('post-invocation.js', { conversationId: 'conv-act', cwd: workDir, hookEventName: 'PostInvocation' }, env),
      {},
    );

    // Successful git bookkeeping -> no nudge queued
    runHook(
      'post-tool.js',
      {
        conversationId: 'conv-act',
        cwd: workDir,
        hookEventName: 'PostToolUse',
        toolCall: { id: 't2', name: 'run_command', args: { CommandLine: 'git add . && git commit -m "chore" && git push' } },
      },
      env,
    );
    assert.deepEqual(
      runHook('post-invocation.js', { conversationId: 'conv-act', cwd: workDir, hookEventName: 'PostInvocation' }, env),
      {},
    );

    // Mutating write_file -> queues documenter nudge for PostInvocation
    runHook(
      'post-tool.js',
      {
        conversationId: 'conv-act',
        cwd: workDir,
        hookEventName: 'PostToolUse',
        toolCall: { id: 't3', name: 'write_file', args: { Path: join(workDir, 'src/a.ts') } },
      },
      env,
    );
    const postInv = runHook(
      'post-invocation.js',
      { conversationId: 'conv-act', cwd: workDir, hookEventName: 'PostInvocation' },
      env,
    );
    assert.ok(Array.isArray(postInv.injectSteps));
    assert.match(postInv.injectSteps[0].systemMessage.systemMessage, /reqall-documenter/);

    // Subsequent PostInvocation is empty once drained
    assert.deepEqual(
      runHook('post-invocation.js', { conversationId: 'conv-act', cwd: workDir, hookEventName: 'PostInvocation' }, env),
      {},
    );
  });

  it('PostToolUse detects implementation_plan.md artifact and queues plan intent nudge', () => {
    const env = { PLUGIN_DATA: dataDir, REQALL_PROJECT_NAME: 'acme/app' };
    const artifactDir = join(workDir, 'artifacts');

    runHook(
      'post-tool.js',
      {
        conversationId: 'conv-plan',
        cwd: workDir,
        artifactDirectoryPath: artifactDir,
        hookEventName: 'PostToolUse',
        toolCall: { id: 'p1', name: 'write_file', args: { Path: join(artifactDir, 'implementation_plan.md') } },
      },
      env,
    );

    const postInv = runHook(
      'post-invocation.js',
      { conversationId: 'conv-plan', cwd: workDir, hookEventName: 'PostInvocation' },
      env,
    );
    assert.ok(Array.isArray(postInv.injectSteps));
    assert.match(postInv.injectSteps[0].systemMessage.systemMessage, /implementation plan artifact/i);
  });

  it('Stop continues on unpersisted work, ignores USER_CANCELED, and clears once outcome links intent', () => {
    const env = { PLUGIN_DATA: dataDir, REQALL_PROJECT_NAME: 'acme/app', REQALL_PERSIST_INTERVAL_MIN: '0' };
    const transcriptPath = join(workDir, 'transcript.jsonl');

    // Record activity
    runHook(
      'post-tool.js',
      {
        conversationId: 'conv-stop',
        cwd: workDir,
        hookEventName: 'PostToolUse',
        toolCall: { id: 'e1', name: 'edit_file', args: { Path: join(workDir, 'index.ts') } },
      },
      env,
    );

    // USER_CANCELED must never be blocked
    const canceled = runHook(
      'stop.js',
      {
        conversationId: 'conv-stop',
        cwd: workDir,
        terminationReason: 'USER_CANCELED',
        continuationActive: false,
      },
      env,
    );
    assert.deepEqual(canceled, {});

    // Simulate written spec intent via eager MCP tool + transcript entry
    writeFileSync(
      transcriptPath,
      JSON.stringify({
        toolCallId: 'mcp-1',
        result: { ok: true, action: 'created', record: { id: 42, kind: 'spec', title: 'SPEC: New auth flow' } },
      }) + '\n',
    );
    const preAllow = runHook(
      'reqall-track.js',
      {
        conversationId: 'conv-stop',
        cwd: workDir,
        hookEventName: 'PreToolUse',
        toolCall: { id: 'mcp-1', name: 'mcp_reqall_upsert_record', args: { kind: 'spec', title: 'SPEC: New auth flow' } },
      },
      env,
    );
    assert.deepEqual(preAllow, { decision: 'allow' });

    runHook(
      'reqall-track.js',
      {
        conversationId: 'conv-stop',
        cwd: workDir,
        transcriptPath,
        hookEventName: 'PostToolUse',
        toolCall: { id: 'mcp-1', name: 'mcp_reqall_upsert_record', args: { kind: 'spec', title: 'SPEC: New auth flow' } },
      },
      env,
    );

    // First Stop -> emits decision: "continue" mentioning #42
    const firstStop = runHook(
      'stop.js',
      {
        conversationId: 'conv-stop',
        cwd: workDir,
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false,
      },
      env,
    );
    assert.equal(firstStop.decision, 'continue');
    assert.match(firstStop.reason, /#42 spec/);

    // Simulate outcome work record via lazy call_mcp_tool implementing #42
    runHook(
      'reqall-track.js',
      {
        conversationId: 'conv-stop',
        cwd: workDir,
        hookEventName: 'PostToolUse',
        toolCall: {
          id: 'mcp-2',
          name: 'call_mcp_tool',
          args: {
            serverName: 'reqall',
            toolName: 'upsert_record',
            arguments: {
              id: 99,
              kind: 'work',
              title: 'WORK: Implemented auth flow',
              links: [{ target_id: 42, relationship: 'implements' }],
            },
          },
        },
      },
      env,
    );

    // Verification pass (continuationActive: true) -> reconciled, allows stop!
    const verifyStop = runHook(
      'stop.js',
      {
        conversationId: 'conv-stop',
        cwd: workDir,
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: true,
      },
      env,
    );
    assert.deepEqual(verifyStop, {});
  });
});
