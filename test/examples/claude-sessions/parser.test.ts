/**
 * Pins how parseBlocks reads an assistant message Claude Code wrote one
 * content block per record: the message is all of them, not its last record,
 * and it sits where its first record does — under the prompt it answers.
 */
import { describe, expect, it } from "vitest";
import { usage } from "../../../examples/claude-sessions/data/usage.js";
import { review } from "../../../examples/claude-sessions/review.js";
import { MemoryFileSystem } from "../../../examples/_capabilities/memory-file-system.js";
import type { RawLine } from "../../../examples/claude-sessions/data/loader.js";
import { HIDDEN_RECORD_TYPES, isDrawnRecord, parseBlocks } from "../../../examples/claude-sessions/data/parser.js";
import { blockIndexOf, initialState, jumpToParent, selectedBlock, searchEnter, searchType, searchSubmit, searchNext, toggleExpand, toggleHidden, type AppState } from "../../../examples/claude-sessions/state.js";

function lines(records: readonly Record<string, unknown>[]): RawLine[] {
  return records.map((parsed, i) => ({ lineNumber: i + 1, raw: JSON.stringify(parsed), parsed }));
}

const part = (uuid: string, content: unknown, stop_reason: string, parentUuid = "p0") => ({
  type: "assistant",
  uuid,
  parentUuid,
  timestamp: "2026-10-04T07:00:00Z",
  message: { id: "msg-1", role: "assistant", model: "claude-opus-5-5", stop_reason, content: [content], usage: { input_tokens: 2, output_tokens: 9 } },
});

describe("parseBlocks", () => {
  it("reads one message written as a record per content block as all of its blocks", () => {
    const blocks = parseBlocks(lines([
      part("a1", { type: "text", text: "Running the tests first." }, "tool_use"),
      part("a2", { type: "tool_use", id: "t1", name: "Bash", input: { command: "npm test" } }, "tool_use"),
      {
        type: "user",
        uuid: "u1",
        timestamp: "2026-10-04T07:00:05Z",
        message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "14 passed", is_error: false }] },
      },
    ]));
    expect(blocks.map((block) => block.kind)).toEqual(["assistant", "tool-call"]);
    expect(blocks[0]).toMatchObject({ kind: "assistant", text: "Running the tests first." });
    expect(blocks[1]).toMatchObject({ kind: "tool-call", toolName: "Bash", result: "14 passed" });
  });

  it("places a message written as several records under the prompt it answers", () => {
    const blocks = parseBlocks(lines([
      { type: "user", uuid: "p0", parentUuid: null, timestamp: "2026-10-04T06:59:59Z", message: { role: "user", content: "Run the tests." } },
      part("a1", { type: "text", text: "Running them." }, "tool_use", "p0"),
      part("a2", { type: "tool_use", id: "t1", name: "Bash", input: { command: "npm test" } }, "tool_use", "a1"),
      part("a3", { type: "tool_use", id: "t2", name: "Bash", input: { command: "npm run lint" } }, "tool_use", "a2"),
    ]));
    const base = initialState(new MemoryFileSystem({ home: "/home/demo", root: { kind: "directory", children: {} } }));
    const state = { ...base, blocks, selectedBlockIndex: blocks.findIndex((block) => block.kind === "assistant") };
    expect(selectedBlock(jumpToParent(state))).toMatchObject({ kind: "human", text: "Run the tests." });
  });

  it("places what follows a message written as several records under that message", () => {
    const blocks = parseBlocks(lines([
      part("a1", { type: "text", text: "Done." }, "tool_use", "p0"),
      part("a2", { type: "tool_use", id: "t1", name: "Bash", input: { command: "ls" } }, "end_turn", "a1"),
      { type: "system", subtype: "turn_duration", uuid: "s1", parentUuid: "a2", timestamp: "2026-10-04T07:00:09Z", durationMs: 9000 },
    ]));
    const base = initialState(new MemoryFileSystem({ home: "/home/demo", root: { kind: "directory", children: {} } }));
    const state = { ...base, blocks, selectedBlockIndex: blocks.findIndex((block) => block.kind === "system") };
    expect(selectedBlock(jumpToParent(state))).toMatchObject({ kind: "tool-call", toolUseId: "t1" });
  });

  it("joins a message across a hidden record written between its records, hidden records shown or not", () => {
    const read = lines([
      part("a1", { type: "thinking", thinking: "check the branch" }, "tool_use"),
      { type: "attachment", uuid: "g1", parentUuid: "a1", attachment: { type: "goal_status", met: false } },
      part("a2", { type: "text", text: "Checking the branch." }, "tool_use", "g1"),
      part("a3", { type: "tool_use", id: "t1", name: "Bash", input: { command: "git status" } }, "tool_use", "a2"),
    ]);
    const kinds = (showHidden: boolean) => parseBlocks(read, { showHidden }).map((block) => block.kind);
    expect(kinds(false)).toEqual(["assistant", "tool-call"]);
    expect(kinds(true)).toEqual(["assistant", "tool-call", "record"]);
    for (const showHidden of [false, true]) {
      expect(parseBlocks(read, { showHidden })[0]).toMatchObject({ kind: "assistant", uuid: "a1", source: [read[0], read[2]] });
    }
  });

  it("keeps a message's records apart when a drawn record was written between them, in the order they were written", () => {
    const read = lines([
      part("a1", { type: "tool_use", id: "t1", name: "Skill", input: { skill: "laws:code" } }, "tool_use"),
      { type: "user", uuid: "r1", parentUuid: "a1", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "Launching skill" }] } },
      { type: "user", uuid: "m1", parentUuid: "r1", isMeta: true, message: { role: "user", content: [{ type: "text", text: "Base directory for this skill" }] } },
      { type: "progress", uuid: "g1", parentUuid: "m1" },
      part("a2", { type: "tool_use", id: "t2", name: "Bash", input: { command: "ls" } }, "tool_use", "m1"),
      { type: "user", uuid: "r2", parentUuid: "a2", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t2", content: "a.ts" }] } },
    ]);
    expect(parseBlocks(read)).toMatchObject([
      { kind: "tool-call", toolUseId: "t1", result: "Launching skill" },
      { kind: "human", uuid: "m1", isMeta: true },
      { kind: "tool-call", toolUseId: "t2", result: "a.ts" },
    ]);
    expect(parseBlocks(read, { showHidden: true }).map((block) => block.kind)).toEqual(["tool-call", "human", "record", "tool-call"]);
  });

  it("reads a call to the Agent tool, and to its old name Task, as a subagent", () => {
    const call = (id: string, name: string) => part(`a-${id}`, { type: "tool_use", id, name, input: { subagent_type: "Explore", description: "find it", prompt: "look" } }, "tool_use");
    const blocks = parseBlocks(lines([
      { ...call("t1", "Agent"), message: { ...call("t1", "Agent").message, id: "msg-1" } },
      { ...call("t2", "Task"), message: { ...call("t2", "Task").message, id: "msg-2" } },
    ]));
    expect(blocks.map((block) => block.kind)).toEqual(["subagent", "subagent"]);
    expect(blocks[0]).toMatchObject({ kind: "subagent", subagentType: "Explore", description: "find it" });
  });

  it("reads a call whose result names the agent it ran, a forked skill's, as a subagent", () => {
    const blocks = parseBlocks(lines([
      part("a1", { type: "tool_use", id: "t1", name: "Skill", input: { skill: "code-review", args: "high" } }, "tool_use"),
      { type: "user", uuid: "r1", parentUuid: "a1", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "launched" }] }, toolUseResult: { agentId: "a4df0176" } },
    ]));
    expect(blocks).toMatchObject([{ kind: "subagent", subagentType: "code-review", prompt: "high", agentId: "a4df0176" }]);
  });

  describe("a tool call answered, then a reply", () => {
    const records = [
      { type: "user", uuid: "p0", parentUuid: null, timestamp: "2026-10-04T06:59:59Z", message: { role: "user", content: "List it." } },
      part("a1", { type: "thinking", thinking: "ls will do" }, "tool_use", "p0"),
      part("a2", { type: "tool_use", id: "t1", name: "Bash", input: { command: "ls" } }, "tool_use", "a1"),
      { type: "user", uuid: "r1", parentUuid: "a2", timestamp: "2026-10-04T07:00:01Z", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "a.ts" }] } },
      { ...part("b1", { type: "text", text: "One file." }, "end_turn", "r1"), message: { ...part("b1", { type: "text", text: "One file." }, "end_turn").message, id: "msg-2" } },
      { type: "progress", uuid: "h1", parentUuid: "b1", timestamp: "2026-10-04T07:00:02Z" },
    ];
    const read = lines(records);
    const opened = (): AppState => {
      const base = initialState(new MemoryFileSystem({ home: "/home/demo", root: { kind: "directory", children: {} } }));
      return { ...base, rawLines: read, blocks: parseBlocks(read) };
    };
    const at = (state: AppState, test: (kind: string, text: string) => boolean): AppState => ({
      ...state,
      selectedBlockIndex: state.blocks.findIndex((b) => test(b.kind, "text" in b ? b.text : "")),
    });

    it("puts the reply under the call whose answer it follows", () => {
      expect(selectedBlock(jumpToParent(at(opened(), (_, text) => text === "One file.")))).toMatchObject({ kind: "tool-call", toolUseId: "t1" });
    });

    it("puts the call under the prompt, past a record no block shows", () => {
      expect(selectedBlock(jumpToParent(at(opened(), (kind) => kind === "tool-call")))).toMatchObject({ kind: "human", text: "List it." });
    });

    it("finds the call by the uuid of the result that answered it", () => {
      const { blocks } = opened();
      expect(blocks[blockIndexOf(blocks, "r1")]).toMatchObject({ kind: "tool-call", toolUseId: "t1" });
    });

    it("draws each block from its records as read, for its raw view", () => {
      const call = opened().blocks.find((b) => b.kind === "tool-call")!;
      expect(call.source).toEqual([read[2], read[3]]);
    });

    it("drops hidden matches and expansions when filtering the timeline again", () => {
      const visible = toggleHidden(opened());
      const hit = searchSubmit(searchType(searchEnter(visible), "progress"));
      expect(selectedBlock(hit)?.kind).toBe("record");
      const filtered = toggleHidden(toggleExpand(hit));
      expect(filtered.expanded.size).toBe(0);
      expect(filtered.search.matches).toEqual([]);
      expect(selectedBlock(searchNext(filtered, 1))).toBeDefined();
    });

    it("keeps the selection on its block when hidden records come and go", () => {
      const state = at(opened(), (_, text) => text === "One file.");
      const shown = toggleHidden(state);
      expect(shown.blocks.length).toBeGreaterThan(state.blocks.length);
      expect(selectedBlock(shown)).toMatchObject({ kind: "assistant", text: "One file." });
      expect(selectedBlock(toggleHidden(shown))).toMatchObject({ kind: "assistant", text: "One file." });
    });
  });

  describe("the record types Claude Code writes", () => {
    const session = (types: readonly string[]) => lines([
      ...types.map((type, i) => ({ type, uuid: `h${i}`, parentUuid: i === 0 ? null : `h${i - 1}`, timestamp: "2026-10-16T22:00:00Z" })),
      { type: "user", uuid: "p0", parentUuid: `h${types.length - 1}`, timestamp: "2026-10-16T22:00:01Z", message: { role: "user", content: "Start." } },
    ]);

    it("opens a session on its first message, past every record it keeps out", () => {
      expect(parseBlocks(session(HIDDEN_RECORD_TYPES))).toMatchObject([{ kind: "human", text: "Start." }]);
    });

    it("draws a kept-out record by its type, not as an error, when hidden records are shown", () => {
      const blocks = parseBlocks(session(["mode", "attachment"]), { showHidden: true });
      expect(blocks.map((block) => [block.kind, "recordType" in block ? block.recordType : null])).toEqual([["record", "mode"], ["record", "attachment"], ["human", null]]);
    });

    it("draws a type nobody has seen as an error, so it still reaches the reader", () => {
      const read = session(["not-yet-written"]);
      expect(parseBlocks(read)[0]).toMatchObject({ kind: "error", errorType: "not-yet-written", source: [read[0]] });
    });

    it("draws a prompt sent while a turn ran, filed as an attachment, as the human turn it is", () => {
      const queued = (uuid: string, attachment: Record<string, unknown>) => ({ type: "attachment", uuid, parentUuid: "p0", timestamp: "2026-10-16T22:00:02Z", attachment });
      const read = lines([
        { type: "user", uuid: "p0", parentUuid: null, timestamp: "2026-10-16T22:00:01Z", message: { role: "user", content: "Start." } },
        queued("q0", { type: "queued_command", prompt: "Also run lint.", isMeta: false }),
        queued("q1", { type: "hook_blocking_error", hookName: "Stop" }),
      ]);
      expect(parseBlocks(read)).toMatchObject([{ kind: "human", text: "Start." }, { kind: "human", text: "Also run lint.", isMeta: false, source: [read[1]] }]);
      expect(read.map((line) => isDrawnRecord(line.parsed))).toEqual([true, true, false]);
    });

    it("draws a known type it cannot read as malformed, not as unknown", () => {
      const read = lines([{ type: "user", uuid: "u0", parentUuid: null, timestamp: "2026-10-16T22:00:00Z" }]);
      expect(parseBlocks(read)).toMatchObject([{ kind: "error", errorType: "user", text: "(user record without a message)", source: [read[0]] }]);
    });
  });
});

it("counts recorded usage once per message and hands off the failure without command text", () => {
  const input = lines([
    part("a1", { type: "text", text: "secret" }, "tool_use"),
    part("a2", { type: "tool_use", id: "t1", name: "Bash", input: { command: "secret" } }, "tool_use", "a1"),
    { type: "user", uuid: "u1", parentUuid: "a2", message: { role: "user", content: [
      { type: "tool_result", tool_use_id: "t1", content: "secret trace", is_error: true },
    ] } },
    part("a3", { type: "tool_use", id: "t2", name: "Read", input: { file_path: "/secret/index.ts" } }, "tool_use", "u1"),
  ]);
  expect(usage(input)).toEqual({ input: 2, output: 9, cache: undefined });
  expect(usage([]).input).toBeUndefined();
  const parsed = review(parseBlocks(input), input);
  expect(parsed.failures).toEqual([1]);
  const report = parsed.summary.join("\n");
  expect(report).toContain("Bash   FAILED");
  expect(report).toContain("Read · index.ts");
  expect(report).not.toContain("secret");
});

it("keeps missing usage distinct from zero in the timeline and the message", () => {
  const message = part("a1", { type: "text", text: "Done." }, "end_turn");
  const input = lines([{ ...message, message: { ...message.message, usage: { input_tokens: 0 } } }]);
  expect(parseBlocks(input)[0]).toMatchObject({ kind: "assistant", inputTokens: 0, outputTokens: undefined });
  expect(usage(input)).toMatchObject({ input: 0, output: undefined });
});

it("retains parallel start times, repeated tool IDs and an instruction sent with a failed result", () => {
  const call = (id: string, name: string) => part(name, { type: "tool_use", name, id, input: {} }, "tool_use");
  const result = (failed: boolean) => ({
    type: "user", uuid: failed ? "failed" : "ok", message: { role: "user", content: [
      { type: "tool_result", tool_use_id: "repeat", is_error: failed, content: "recorded" },
      ...(failed ? [{ type: "text", text: "Try another way." }] : []),
    ] },
  });
  const input = lines([
    call("repeat", "Bash"), { ...call("parallel", "Read"), timestamp: "2026-10-04T07:00:08Z" },
    result(true), call("repeat", "Edit"), result(false),
  ]);
  const blocks = parseBlocks(input);
  expect(blocks).toMatchObject([
    { kind: "tool-call", timestamp: "2026-10-04T07:00:00Z", isError: true },
    { kind: "tool-call", timestamp: "2026-10-04T07:00:08Z", hasResult: false },
    { kind: "human", text: "Try another way." },
    { kind: "tool-call", hasResult: true, isError: false },
  ]);
  const summary = review(blocks, input).summary.join("\n");
  expect(summary).toMatch(/Bash   FAILED\n.*Edit   OK/);
});

it("locates a malformed tool call in its transcript", () => {
  const bad = part("a", { type: "tool_use", name: 42 }, "tool_use");
  expect(() => parseBlocks(lines([bad]))).toThrow("line 1");
});
