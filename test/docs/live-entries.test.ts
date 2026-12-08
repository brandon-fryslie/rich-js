/**
 * Which entry points the live library holds is read off their code
 * (docs/.vitepress/live-entries.ts). These run the derivation on the real
 * graph: the package's own entry points against the stand-ins the runner
 * supplies, and fixture entry points standing for a subpath added with no
 * other edit, each reaching one thing the worker lacks.
 */

import { describe, expect, it } from "vitest";
import { ENTRY_BY_SPECIFIER } from "../../scripts/repo-facts.js";
import { STAND_INS, entryReaches, type StandIns } from "../../docs/.vitepress/live-entries.js";

const FIXTURES = "test/docs/fixtures/live-entries";
const PACKAGE = "@promptctl/rich-js";

const lacksOf = (specifier: string, standIns: StandIns = STAND_INS): readonly string[] =>
  entryReaches(new Map([[specifier, ENTRY_BY_SPECIFIER.get(specifier)!]]), standIns).get(specifier)!.lacks;

const fixtureLacks = (name: string): readonly string[] =>
  entryReaches(new Map([[name, `${FIXTURES}/${name}.ts`]]), STAND_INS).get(name)!.lacks;

describe("the package's entry points against the runner's stand-ins", () => {
  it("keeps out node/save, whose writeFileSync the node:fs stand-in does not supply", () => {
    expect(lacksOf(`${PACKAGE}/node/save`)).toEqual(["src/node/save.ts imports writeFileSync from node:fs"]);
  });

  it("keeps out node/traceback, which listens for crashes the simulated process never raises", () => {
    expect(lacksOf(`${PACKAGE}/node/traceback`)).toEqual([
      'src/node/traceback.ts listens for process "uncaughtException"',
      'src/node/traceback.ts listens for process "unhandledRejection"',
    ]);
  });

  it("holds every other entry point, node/prompt and node/terminal-host among them", () => {
    const held = [...entryReaches(ENTRY_BY_SPECIFIER, STAND_INS)].filter(([, { lacks }]) => lacks.length === 0).map(([specifier]) => specifier);
    expect(held).toEqual([...ENTRY_BY_SPECIFIER.keys()].filter((specifier) => !/node\/(save|traceback)$/.test(specifier)));
    expect(held).toEqual(expect.arrayContaining([`${PACKAGE}/node/prompt`, `${PACKAGE}/node/terminal-host`]));
  });
});

describe("an entry point is held only while the stand-ins cover what it reaches", () => {
  it("drops node/prompt without the node:readline stand-in", () => {
    const standIns = { ...STAND_INS, builtins: new Map([...STAND_INS.builtins].filter(([specifier]) => specifier !== "node:readline")) };
    expect(lacksOf(`${PACKAGE}/node/prompt`, standIns)).toEqual(["src/node/prompt.ts imports node:readline"]);
  });

  it("drops node/terminal-host without the node:fs stand-in, which its exit-handler report writes through", () => {
    const standIns = { ...STAND_INS, builtins: new Map([...STAND_INS.builtins].filter(([specifier]) => specifier !== "node:fs")) };
    expect(lacksOf(`${PACKAGE}/node/terminal-host`, standIns)).toEqual(["src/node/terminal-host.ts → src/node/report.ts imports node:fs"]);
  });

  it("drops the entry points reading a member the simulated process lacks", () => {
    const standIns = { ...STAND_INS, processMembers: new Set([...STAND_INS.processMembers].filter((member) => member !== "stdin")) };
    expect(lacksOf(`${PACKAGE}/node/prompt`, standIns)).toEqual(["src/node/prompt.ts reads process.stdin"]);
    expect(lacksOf(`${PACKAGE}/node/terminal-host`, standIns)).toEqual(["src/node/terminal-host.ts reads process.stdin"]);
  });

  it("holds node/traceback once the simulated process raises what it listens for", () => {
    const standIns = { ...STAND_INS, processEvents: new Set([...STAND_INS.processEvents, "uncaughtException", "unhandledRejection"]) };
    expect(lacksOf(`${PACKAGE}/node/traceback`, standIns)).toEqual([]);
  });
});

describe("a subpath added with no other edit", () => {
  it.each([
    ["reads-cwd", `${FIXTURES}/reads-cwd.ts reads process.cwd`],
    ["imports-os", `${FIXTURES}/imports-os.ts imports node:os`],
    ["reaches-save", `${FIXTURES}/reaches-save.ts → src/node/save.ts imports writeFileSync from node:fs`],
    ["listens-for-signal", `${FIXTURES}/listens-for-signal.ts listens for process "SIGINT"`],
    ["takes-readline-whole", `${FIXTURES}/takes-readline-whole.ts imports node:readline whole`],
  ])("keeps out the fixture %s, naming what it lacks", (name, lack) => {
    expect(fixtureLacks(name)).toEqual([lack]);
  });

  it("is held when everything it reaches is stood in for", () => {
    expect(fixtureLacks("stood-in")).toEqual([]);
  });
});
