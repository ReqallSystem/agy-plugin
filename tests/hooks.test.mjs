import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
    assert.match(msg, /procedures \(kind=proc\)/);
    // The whole-question tools are named with their older-server fallbacks.
    assert.match(msg, /recall when the server offers it; otherwise search/);
    assert.match(msg, /unfinished when the server offers it; otherwise open records/);
    assert.match(msg, /implications when the server offers it; otherwise impact/);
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

    // Simulate written spec intent via eager MCP tool + real Antigravity transcript
    // format (truncated transcript.jsonl + complete sibling transcript_full.jsonl
    // matched by step_index === stepIdx, with prose before JSON).
    const fullTranscriptPath = join(workDir, 'transcript_full.jsonl');
    writeFileSync(
      transcriptPath,
      JSON.stringify({
        step_index: 10,
        source: 'MODEL',
        type: 'GENERIC',
        status: 'DONE',
        content: 'Created At: 2026-12-16T19:33:29-06:00\n<truncated>',
        truncated_fields: ['content'],
      }) + '\n',
    );
    writeFileSync(
      fullTranscriptPath,
      JSON.stringify({
        step_index: 9,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        tool_calls: [{ name: 'mcp_reqall_upsert_record', args: { kind: 'spec', title: 'SPEC: New auth flow' } }],
      }) +
        '\n' +
        JSON.stringify({
          step_index: 10,
          source: 'MODEL',
          type: 'GENERIC',
          status: 'DONE',
          content:
            'Created At: 2026-12-16T19:33:29-06:00\n' +
            'Completed At: 2026-12-16T19:33:30-06:00\n' +
            'Created [spec] #42 SPEC: New auth flow (status: open)\n' +
            JSON.stringify({
              ok: true,
              data: {
                action: 'created',
                record: {
                  id: 42,
                  kind: 'spec',
                  title: 'SPEC: New auth flow',
                  body: 'Body mentioning {"ok":false} as an example must not corrupt parsing',
                },
              },
            }),
        }) +
        '\n',
    );
    const preAllow = runHook(
      'reqall-track.js',
      {
        conversationId: 'conv-stop',
        cwd: workDir,
        hookEventName: 'PreToolUse',
        stepIdx: 10,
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
        stepIdx: 10,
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

    // Simulate outcome work record via lazy call_mcp_tool implementing #42,
    // verified via transcript_full.jsonl step_index === 12.
    writeFileSync(
      fullTranscriptPath,
      JSON.stringify({
        step_index: 12,
        source: 'MODEL',
        type: 'GENERIC',
        status: 'DONE',
        content:
          'Created At: 2026-12-16T19:33:35-06:00\n' +
          'Completed At: 2026-12-16T19:33:36-06:00\n' +
          'Created [work] #99 WORK: Implemented auth flow (status: resolved) Links: 1 created, 0 existing, 0 failed\n' +
          JSON.stringify({
            ok: true,
            data: {
              action: 'created',
              record: { id: 99, kind: 'work', title: 'WORK: Implemented auth flow' },
              links: [{ target_id: 42, relationship: 'implements', action: 'created' }],
            },
          }),
      }) + '\n',
      { flag: 'a' },
    );
    runHook(
      'reqall-track.js',
      {
        conversationId: 'conv-stop',
        cwd: workDir,
        transcriptPath,
        stepIdx: 12,
        hookEventName: 'PostToolUse',
        toolCall: {
          id: 'mcp-2',
          name: 'call_mcp_tool',
          args: {
            serverName: 'reqall_reqall',
            toolName: 'upsert_record',
            arguments: {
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

  it('reqall-track refuses unverified/duplicate_candidate writes and excludes proc from activity coverage', () => {
    const env = { PLUGIN_DATA: dataDir, REQALL_PROJECT_NAME: 'acme/app', REQALL_PERSIST_INTERVAL_MIN: '0' };

    // 1. Edit a file -> activity is owed
    runHook(
      'post-tool.js',
      {
        conversationId: 'conv-cov',
        cwd: workDir,
        hookEventName: 'PostToolUse',
        toolCall: { id: 'e1', name: 'edit_file', args: { Path: join(workDir, 'app.ts') } },
      },
      env,
    );

    // 2. Unverified upsert_record (no result and no transcript) must NOT credit coverage
    runHook(
      'reqall-track.js',
      {
        conversationId: 'conv-cov',
        cwd: workDir,
        hookEventName: 'PreToolUse',
        toolCall: { id: 'w-unverified', name: 'call_mcp_tool', args: { serverName: 'reqall', toolName: 'upsert_record', arguments: { kind: 'work', title: 'WORK: Unverified' } } },
      },
      env,
    );
    runHook(
      'reqall-track.js',
      {
        conversationId: 'conv-cov',
        cwd: workDir,
        hookEventName: 'PostToolUse',
        toolCall: { id: 'w-unverified', name: 'call_mcp_tool', args: { serverName: 'reqall', toolName: 'upsert_record', arguments: { kind: 'work', title: 'WORK: Unverified' } } },
      },
      env,
    );

    // 3. duplicate_candidate response via direct result payload must NOT credit coverage
    runHook(
      'reqall-track.js',
      {
        conversationId: 'conv-cov',
        cwd: workDir,
        hookEventName: 'PreToolUse',
        toolCall: { id: 'w-dup', name: 'call_mcp_tool', args: { serverName: 'reqall', toolName: 'upsert_record', arguments: { kind: 'work', title: 'WORK: Dup' } } },
      },
      env,
    );
    runHook(
      'reqall-track.js',
      {
        conversationId: 'conv-cov',
        cwd: workDir,
        hookEventName: 'PostToolUse',
        toolCall: { id: 'w-dup', name: 'call_mcp_tool', args: { serverName: 'reqall', toolName: 'upsert_record', arguments: { kind: 'work', title: 'WORK: Dup' } } },
        result: JSON.stringify({
          ok: false,
          error: { code: 'duplicate_candidate', candidates: [{ id: 77, title: 'WORK: Existing' }] },
        }),
      },
      env,
    );

    // 4. Verified proc update via direct result payload must NOT cover prior code edit
    runHook(
      'reqall-track.js',
      {
        conversationId: 'conv-cov',
        cwd: workDir,
        hookEventName: 'PreToolUse',
        toolCall: { id: 'w-proc', name: 'call_mcp_tool', args: { serverName: 'reqall', toolName: 'upsert_record', arguments: { kind: 'proc', title: 'PROC: Release' } } },
      },
      env,
    );
    runHook(
      'reqall-track.js',
      {
        conversationId: 'conv-cov',
        cwd: workDir,
        hookEventName: 'PostToolUse',
        toolCall: { id: 'w-proc', name: 'call_mcp_tool', args: { serverName: 'reqall', toolName: 'upsert_record', arguments: { kind: 'proc', title: 'PROC: Release' } } },
        result:
          'Updated [proc] #88 PROC: Release (status: active)\n' +
          JSON.stringify({ ok: true, data: { action: 'updated', record: { id: 88, kind: 'proc', title: 'PROC: Release' } } }),
      },
      env,
    );

    // Stop must STILL continue because none of the above proved code work was persisted
    const stopStillOwed = runHook(
      'stop.js',
      {
        conversationId: 'conv-cov',
        cwd: workDir,
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false,
      },
      env,
    );
    assert.equal(stopStillOwed.decision, 'continue');
    assert.match(stopStillOwed.reason, /#88 proc/);

    // 5. Verified work save via direct result payload DOES cover the activity
    runHook(
      'reqall-track.js',
      {
        conversationId: 'conv-cov',
        cwd: workDir,
        hookEventName: 'PreToolUse',
        toolCall: { id: 'w-ok', name: 'call_mcp_tool', args: { serverName: 'reqall', toolName: 'upsert_record', arguments: { kind: 'work', title: 'WORK: Done' } } },
      },
      env,
    );
    runHook(
      'reqall-track.js',
      {
        conversationId: 'conv-cov',
        cwd: workDir,
        hookEventName: 'PostToolUse',
        toolCall: { id: 'w-ok', name: 'call_mcp_tool', args: { serverName: 'reqall', toolName: 'upsert_record', arguments: { kind: 'work', title: 'WORK: Done' } } },
        result:
          'Created [work] #91 WORK: Done (status: resolved)\n' +
          JSON.stringify({ ok: true, data: { action: 'created', record: { id: 91, kind: 'work', title: 'WORK: Done' } } }),
      },
      env,
    );

    // Now a fresh Stop (continuationActive: false) stays quiet because activity is covered
    const stopCovered = runHook(
      'stop.js',
      {
        conversationId: 'conv-cov',
        cwd: workDir,
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false,
      },
      env,
    );
    assert.deepEqual(stopCovered, {});
  });

  it('procedures (proc kind) are documented across context, persist, document, documenter, and rules', () => {
    const contextSkill = readFileSync(join(ROOT, 'skills', 'context', 'SKILL.md'), 'utf-8');
    assert.match(contextSkill, /kind: "proc"/);
    assert.match(contextSkill, /inactive.*archived/i);
    assert.match(contextSkill, /older server/i);

    for (const rel of [
      join('skills', 'persist', 'SKILL.md'),
      join('skills', 'document', 'SKILL.md'),
      join('agents', 'reqall-documenter.md'),
    ]) {
      const text = readFileSync(join(ROOT, rel), 'utf-8');
      assert.match(text, /`proc`|\| proc \|/, `${rel} mentions proc kind`);
      assert.match(text, /PROC:/, `${rel} mentions PROC: prefix`);
      assert.match(text, /`inactive`/, `${rel} retires obsolete procedures`);
      assert.match(text, /older server/i, `${rel} falls back on older servers`);
    }

    const persistSkill = readFileSync(join(ROOT, 'skills', 'persist', 'SKILL.md'), 'utf-8');
    assert.match(persistSkill, /Procedures worked out, corrected, or found to be obsolete/);

    const rules = readFileSync(join(ROOT, 'rules', 'AGENTS.md'), 'utf-8');
    assert.match(rules, /kind: "proc"/);
    assert.match(rules, /PROC:/);
  });

  it('check and sleep skills disable model invocation, and check covers evidence & guardrails', () => {
    const sleep = readFileSync(join(ROOT, 'skills', 'sleep', 'SKILL.md'), 'utf-8');
    const sleepFrontmatter = sleep.split('---', 3)[1];
    assert.match(sleepFrontmatter, /^name: sleep$/m);
    assert.match(sleepFrontmatter, /^disable-model-invocation: true$/m);

    const skill = readFileSync(join(ROOT, 'skills', 'check', 'SKILL.md'), 'utf-8');
    const frontmatter = skill.split('---', 3)[1];
    assert.match(frontmatter, /^name: check$/m);
    assert.match(frontmatter, /^disable-model-invocation: true$/m);
    assert.match(frontmatter, /ONLY when the user explicitly asks/i);
    assert.match(skill, /If neither `reconcile` nor `check_project` is\s+offered, the server is older: say so and stop/);
    assert.match(skill, /ask once before writing/);
    assert.match(skill, /Do not add a link to make the check pass/);
    assert.match(skill, /Do not move private evidence into a wider audience/);
    assert.match(skill, /Never delete a record here/);
    assert.match(skill, /`blocked_by_total`/);
    assert.match(skill, /session_id="agy:<conversationId>"/);
    assert.match(skill, /rules\/AGENTS\.md/);
    // Evidence table must match the server's (reqall_net server/src/lib/link-rules.ts).
    assert.match(skill, /\| `todo`, `issue` \| `resolved`/);
    assert.match(skill, /\| `arch` \| `resolved` or `active` \|/);
    assert.match(skill, /\| `work` \| any status \|/);
    assert.match(skill, /\| `info`, `proc`, `test` \| any status except `inactive` \|/);
    assert.match(skill, /\| `spec` \| never/);
  });

  it('dream writes stay in written_ids without covering prior code edits or entering outcomes', () => {
    const env = { PLUGIN_DATA: dataDir, REQALL_PERSIST_INTERVAL_MIN: '0' };
    runHook(
      'post-tool.js',
      {
        conversationId: 'conv-dream',
        cwd: workDir,
        toolCall: { name: 'edit_file', args: { Path: join(workDir, 'src/a.ts') } },
      },
      env,
    );
    runHook(
      'reqall-track.js',
      {
        conversationId: 'conv-dream',
        cwd: workDir,
        hookEventName: 'PreToolUse',
        toolCall: { id: 'd-1', name: 'call_mcp_tool', args: { serverName: 'reqall', toolName: 'upsert_record', arguments: { kind: 'dream', title: 'DREAM: test' } } },
      },
      env,
    );
    runHook(
      'reqall-track.js',
      {
        conversationId: 'conv-dream',
        cwd: workDir,
        hookEventName: 'PostToolUse',
        toolCall: { id: 'd-1', name: 'call_mcp_tool', args: { serverName: 'reqall', toolName: 'upsert_record', arguments: { kind: 'dream', title: 'DREAM: test' } } },
        result:
          'Created [dream] #99 DREAM: test (status: open)\n' +
          JSON.stringify({ ok: true, data: { action: 'created', record: { id: 99, kind: 'dream', title: 'DREAM: test' } } }),
      },
      env,
    );
    const state = JSON.parse(readFileSync(join(dataDir, 'state-conv-dream'), 'utf-8'));
    assert.deepEqual(state.written_ids, [99]);
    assert.equal(state.outcomes, undefined);
    assert.equal(state.persisted_at, undefined);
    assert.equal(state.covered_until, undefined);
    const stop = runHook(
      'stop.js',
      {
        conversationId: 'conv-dream',
        cwd: workDir,
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false,
      },
      env,
    );
    assert.equal(stop.decision, 'continue', 'dream writes must not mask unsaved code edits');
  });

  it('dream skill and sleep dream review policy meet contract', () => {
    const dream = readFileSync(join(ROOT, 'skills', 'dream', 'SKILL.md'), 'utf-8');
    const frontmatter = dream.split('---', 3)[1];
    assert.match(frontmatter, /^name: dream$/m);
    assert.match(frontmatter, /^disable-model-invocation: true$/m);
    assert.match(dream, /If `dream_sample` is not\s+offered, the server is older: say so and stop/);
    assert.match(dream, /body_truncated: true/);
    assert.match(dream, /duplicate_candidate/);
    assert.match(dream, /project\.can_write/);
    assert.match(dream, /relationship: "related"/);
    assert.match(dream, /session_id="agy:<conversationId>"/);

    const sleep = readFileSync(join(ROOT, 'skills', 'sleep', 'SKILL.md'), 'utf-8');
    assert.match(sleep, /## DREAM review policy/);
    assert.match(sleep, /\bkeep_dream\b/);
    assert.match(sleep, /\bdream_review\b/);
    assert.match(sleep, /Never promote a dream to `spec`[\s\S]*or `arch` without explicit user confirmation/);

    const rules = readFileSync(join(ROOT, 'rules', 'AGENTS.md'), 'utf-8');
    assert.match(rules, /include_dreams: true/);
  });

  it('reqall-track tracks remember writes and reconcile links identically to upsert_record and upsert_link', () => {
    const env = { PLUGIN_DATA: dataDir, REQALL_PROJECT_NAME: 'acme/intent-tools' };

    // Record a substantive edit so Stop requires persistence.
    runHook(
      'post-tool.js',
      {
        conversationId: 'conv-intent',
        cwd: workDir,
        hookEventName: 'PostToolUse',
        toolCall: { id: 'e-1', name: 'edit_file', args: { Path: '/tmp/a.ts' } },
      },
      env,
    );

    // Create a spec via `remember` (PreToolUse + PostToolUse).
    runHook(
      'reqall-track.js',
      {
        conversationId: 'conv-intent',
        cwd: workDir,
        hookEventName: 'PreToolUse',
        toolCall: { id: 'r-spec', name: 'call_mcp_tool', args: { serverName: 'reqall', toolName: 'remember', arguments: { kind: 'spec', title: 'SPEC: Widget' } } },
      },
      env,
    );
    runHook(
      'reqall-track.js',
      {
        conversationId: 'conv-intent',
        cwd: workDir,
        hookEventName: 'PostToolUse',
        toolCall: { id: 'r-spec', name: 'call_mcp_tool', args: { serverName: 'reqall', toolName: 'remember', arguments: { kind: 'spec', title: 'SPEC: Widget' } } },
        result:
          'Created [spec] #501 SPEC: Widget (status: open)\n' +
          JSON.stringify({ ok: true, data: { action: 'created', record: { id: 501, kind: 'spec', title: 'SPEC: Widget' } } }),
      },
      env,
    );

    // Save work via `remember` (without inline link yet).
    runHook(
      'reqall-track.js',
      {
        conversationId: 'conv-intent',
        cwd: workDir,
        hookEventName: 'PreToolUse',
        toolCall: { id: 'r-work', name: 'call_mcp_tool', args: { serverName: 'reqall', toolName: 'remember', arguments: { kind: 'work', title: 'WORK: Built widget' } } },
      },
      env,
    );
    runHook(
      'reqall-track.js',
      {
        conversationId: 'conv-intent',
        cwd: workDir,
        hookEventName: 'PostToolUse',
        toolCall: { id: 'r-work', name: 'call_mcp_tool', args: { serverName: 'reqall', toolName: 'remember', arguments: { kind: 'work', title: 'WORK: Built widget' } } },
        result:
          'Created [work] #502 WORK: Built widget (status: resolved)\n' +
          JSON.stringify({ ok: true, data: { action: 'created', record: { id: 502, kind: 'work', title: 'WORK: Built widget' } } }),
      },
      env,
    );

    // Reconcile the work -> spec link via `reconcile`.
    runHook(
      'reqall-track.js',
      {
        conversationId: 'conv-intent',
        cwd: workDir,
        hookEventName: 'PostToolUse',
        toolCall: { id: 'rec-1', name: 'call_mcp_tool', args: { serverName: 'reqall', toolName: 'reconcile', arguments: { project_name: 'acme/intent-tools' } } },
        result:
          'Links: 1 created, 0 existing, 0 failed.\n' +
          JSON.stringify({
            ok: true,
            data: {
              project: { id: 1, name: 'acme/intent-tools' },
              links_applied: [
                { source_id: 502, source_table: 'records', target_id: 501, target_table: 'records', relationship: 'implements', action: 'created' },
              ],
              rules: [],
              limit: 20,
              offset: 0,
            },
          }),
      },
      env,
    );

    const state = JSON.parse(readFileSync(join(dataDir, 'state-conv-intent'), 'utf-8'));
    assert.deepEqual(state.written_ids, [501, 502]);
    assert.deepEqual(state.reconciled, [501]);
    assert.ok(typeof state.persisted_at === 'number');

    const stop = runHook(
      'stop.js',
      {
        conversationId: 'conv-intent',
        cwd: workDir,
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false,
      },
      env,
    );
    assert.deepEqual(stop, {}, 'Stop should allow termination after remember + reconcile covered edit and intent');
  });

  it('manifest, package.json, and package-lock.json versions stay in sync', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8'));
    const manifest = JSON.parse(readFileSync(join(ROOT, 'plugin.json'), 'utf-8'));
    const lock = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf-8'));
    assert.equal(manifest.version, pkg.version);
    assert.equal(lock.version, pkg.version);
    assert.equal(lock.packages[''].version, pkg.version);
  });
});
