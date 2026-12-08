/**
 * The scripted host's exit keeps the `onExit` contract the node host keeps,
 * because the App's exit tests run on it and rely on that contract.
 */

import { describe, it, expect } from "vitest";
import { scriptedHost } from "./scripted-host.js";

describe("scriptedHost exit", () => {
  it("contains a throwing handler, records what it threw, and runs the handlers after it", () => {
    const host = scriptedHost();
    const fault = new Error("undo failed");
    const ran: string[] = [];
    host.onExit(() => {
      ran.push("first");
      throw fault;
    });
    host.onExit(() => ran.push("second"));

    host.exit();

    expect(ran).toEqual(["first", "second"]);
    expect(host.exitFailures()).toEqual([fault]);
  });

  it("runs each handler once, however many times the program is ended", () => {
    const host = scriptedHost();
    let calls = 0;
    host.onExit(() => {
      calls += 1;
      throw new Error("undo failed");
    });

    host.exit();
    host.exit();

    expect(calls).toBe(1);
    expect(host.exitFailures()).toHaveLength(1);
  });
});
