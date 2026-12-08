/**
 * Contract of a hand-back's runner: every step is attempted whatever another
 * throws, what each threw is returned in the order it was thrown, and those
 * errors are raised as one — itself alone, or all of them in that order.
 *
 * [LAW:behavior-not-structure] Asserted on which steps ran and what reached
 * the caller.
 */

import { describe, expect, it } from "vitest";

import { attemptEach } from "../../src/core/attempt.js";
import { raised } from "../../src/core/attempt-all.js";

describe("attemptEach", () => {
  it("runs every step though steps before and after the last throw, and returns what each threw in order", () => {
    const ran: number[] = [];
    const first = new Error("first");
    const second = new Error("second");
    const step = (n: number, error?: Error) => () => {
      ran.push(n);
      if (error !== undefined) throw error;
    };
    expect(attemptEach([step(1, first), step(2), step(3, second), step(4)])).toEqual([first, second]);
    expect(ran).toEqual([1, 2, 3, 4]);
  });

  it("returns nothing when no step throws", () => {
    expect(attemptEach([() => {}, () => {}])).toEqual([]);
  });
});

describe("raised", () => {
  it("is the one error itself", () => {
    const only = new Error("only");
    expect(raised([only], "the test")).toBe(only);
  });

  it("is every error in order, in one AggregateError naming what ended", () => {
    const errors = [new Error("a"), new Error("b")];
    const error = raised(errors, "the test") as AggregateError;
    expect(error).toBeInstanceOf(AggregateError);
    expect(error.errors).toEqual(errors);
    expect(error.message).toBe("the test ended with 2 errors");
  });
});
