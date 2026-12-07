/*
 * Run the published package the way a consumer at one end of the supported
 * range receives it: on that end's Node, beside that end's peers.
 *
 * `test/seam/node-floor.test.ts` checks that `engines.node` agrees with what
 * the install tree *declares*, and `test/seam/peer-floor.test.ts` pins the
 * suite to the lowest peer each range admits; neither executes the package a
 * consumer installs. So `src/` reaching for an API newer than the floor
 * (`Object.groupBy`, `Promise.withResolvers`), or a peer's newest in-range
 * release breaking what `src/` asks of it, leaves every assertion there green
 * while the package breaks for everyone at that end. This is the half that
 * runs. `action.yml` beside this file packs the tarball, installs it into an
 * empty project as `plan.mjs` planned, and runs this file from there, so what
 * is imported is the artifact a consumer receives, not the checkout.
 *
 * [LAW:no-silent-failure] It asserts on rendered text, not on "nothing threw".
 * An install that loads and renders nothing passes a did-not-throw probe.
 *
 * [LAW:one-source-of-truth] Which subpaths to load is read off the installed
 * manifest's `exports`; which Node and which peers this ought to be is
 * `install-plan.json`, and neither is a mode: a subpath may fail to import only
 * because the plan left its peer out. The renders below are the one list here,
 * and `test/seam/consumer-probe.test.ts` holds them to `PEER_PROVIDERS`.
 *
 * Every subpath is loaded twice: by `import()`, the way an ES module consumes
 * it, and by `require()`, the way a CommonJS project does.
 *
 * WHAT THIS CANNOT SEE. What executes is every loaded module's top level and
 * whatever the renders below reach; an API newer than the floor, or a peer
 * call, inside a function nothing here calls stays unseen. Nothing here
 * type-checks a CommonJS TypeScript project against the declarations;
 * `docs/introduction.md` says which `module` settings do.
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const plan = JSON.parse(readFileSync("install-plan.json", "utf8"));
const PACKAGE = plan.package;
// A probe that ran on whatever Node was on PATH would prove nothing about the floor.
if (plan.node !== null && process.version !== `v${plan.node}`) {
  throw new Error(`running on ${process.version}, but the plan's Node is v${plan.node}`);
}

const readManifest = (name) => JSON.parse(readFileSync(path.join("node_modules", name, "package.json"), "utf8"));
const manifest = readManifest(PACKAGE);
const leftOut = plan.peers.filter((p) => !p.installed).map((p) => p.name);
const installed = Object.fromEntries(
  plan.peers.filter((p) => p.installed).map((p) => [p.name, readManifest(p.name).version]),
);
// Before any assertion can throw: at the ceiling the plan holds only ranges, so
// a failure below is attributable only if the versions npm resolved are on record.
process.stdout.write(`${JSON.stringify({ event: "consumer-install", end: plan.end, node: process.version, peers: installed })}\n`);

/** The left-out peer whose absence made this import fail, if that is why it failed. */
function leftOutPeer(error) {
  if (error?.code !== "ERR_MODULE_NOT_FOUND") return undefined;
  return leftOut.find((peer) => error.message.includes(`'${peer}'`));
}

const subpaths = Object.keys(manifest.exports);
// [LAW:one-source-of-truth] exception: this restates `publishedSpecifier` in
// scripts/repo-facts.ts, which bare node cannot import here.
const specifiers = Object.fromEntries(
  subpaths.map((subpath) => [subpath, subpath === "." ? PACKAGE : `${PACKAGE}/${subpath.slice(2)}`]),
);
const imports = await Promise.allSettled(subpaths.map((subpath) => import(specifiers[subpath])));
const loaded = {};
const needsPeer = {};
const failures = [];
imports.forEach((result, i) => {
  const subpath = subpaths[i];
  if (result.status === "fulfilled") return void (loaded[subpath] = result.value);
  const peer = leftOutPeer(result.reason);
  if (peer === undefined) return void failures.push(`${subpath}: ${result.reason?.stack ?? result.reason}`);
  needsPeer[subpath] = peer;
});
if (failures.length > 0) {
  throw new Error(`subpaths failed to load on ${process.version}:\n${failures.join("\n")}`);
}

/*
 * A CommonJS consumer's `require()` of every subpath. Node states whether it
 * can `require()` an ES module (`process.features.require_module`), and that
 * statement picks the one outcome each subpath must have.
 *
 * - Without require(esm), it must throw ERR_REQUIRE_ESM, the error the docs
 *   promise names the problem on that Node. It throws on resolving the file,
 *   before any peer is read, so a subpath whose peer was left out gets it too.
 *   Any other error, ERR_PACKAGE_PATH_NOT_EXPORTED above all, is the
 *   newcomer's dead end the `default` condition in `exports` exists to remove.
 * - With require(esm), it must return the namespace `import()` returned. That
 *   covers the CommonJS road all the way, because it is then the same module
 *   instance, and the renders below check it. A subpath whose `import()`
 *   failed on a left-out peer must fail on that same peer.
 */
const require = createRequire(import.meta.url);
const requireOf = (subpath) => {
  try {
    return { exports: require(specifiers[subpath]) };
  } catch (error) {
    return { error };
  }
};
/** What `require()` of `subpath` gave, what this Node must give, and whether they agree: one judgement, one wording. */
function requireVerdict(subpath, outcome) {
  const { exports, error } = outcome;
  const threw = "error" in outcome;
  const got = threw
    ? (error?.code ?? error?.name ?? String(error))
    : subpath in loaded && exports !== loaded[subpath]
      ? "a different instance than import()"
      : "loaded";
  if (!process.features.require_module) return { got, want: "ERR_REQUIRE_ESM", ok: got === "ERR_REQUIRE_ESM" };
  if (subpath in needsPeer) {
    const peer = needsPeer[subpath];
    return { got, want: `ERR_MODULE_NOT_FOUND for ${peer}`, ok: threw && leftOutPeer(error) === peer };
  }
  return { got, want: "loaded", ok: got === "loaded" };
}
const requires = subpaths.map((subpath) => {
  const outcome = requireOf(subpath);
  return { subpath, outcome, verdict: requireVerdict(subpath, outcome) };
});
const requireFailures = requires
  .filter(({ verdict }) => !verdict.ok)
  .map(({ subpath, outcome, verdict }) => {
    const stack = "error" in outcome ? `\n${outcome.error?.stack ?? ""}` : "";
    return `${subpath}: expected ${verdict.want}, got ${verdict.got}${stack}`;
  });
if (requireFailures.length > 0) {
  throw new Error(`CommonJS consumers on ${process.version}:\n${requireFailures.join("\n")}`);
}
const required = Object.fromEntries(requires.map(({ subpath, verdict }) => [subpath, verdict.got]));

const plain = { width: 60, colorSystem: null };
const { Panel, Table, renderToString } = loaded["."];

/**
 * One render per subpath whose own code is the thing at risk: the core, and
 * each subpath behind a peer, driven through that peer. Each returns the text
 * and the needles it must hold.
 */
const renders = {
  ".": () => {
    const table = new Table();
    table.addColumn("Runtime");
    table.addColumn("Status");
    table.addRow(process.version, "rendered");
    const text = renderToString(new Panel(table, { title: "consumer probe" }), plain);
    return [text, ["consumer probe", "Runtime", process.version, "─"]];
  },
  // A mobx action changes observable state and the next draw must show it, so
  // this reaches mobx's decorators and actions, not only its import. No
  // reaction runs: a newest mobx that broke reaction scheduling, which
  // WidgetApp's repaint rests on, passes here.
  "./widgets": ({ Checkbox, WidgetKeyEvent }) => {
    const box = new Checkbox({ label: "peer probe" });
    const before = renderToString(box, plain);
    box.handleKey(new WidgetKeyEvent({ key: "space", character: " ", shift: false, ctrl: false, meta: false }, 0));
    const after = renderToString(box, plain);
    return [`${before}${after}`, ["[ ] peer probe", "[✓] peer probe"]];
  },
  // `renderTemplate` folds a template that fails into an `[error: …]` line
  // rather than throwing, so the text itself is the assertion.
  "./template-bindings": ({ createRichTextEngine, renderTemplate }) => {
    const segments = renderTemplate(createRichTextEngine(), '{{ fg "red" "peer probe" }}', {});
    const text = segments.map((s) => s.text).join("");
    // The text alone would pass a `fg` that returned its argument unstyled.
    const red = segments.some((s) => s.text.includes("peer probe") && s.style?.color?.name === "red");
    const needles = text.startsWith("[error") ? ["a template that did not fail"] : ["peer probe"];
    return [text, red ? needles : [...needles, "a red \"peer probe\" segment"]];
  },
};

const checked = [];
for (const [subpath, draw] of Object.entries(renders)) {
  if (subpath in needsPeer) continue;
  if (!(subpath in loaded)) throw new Error(`the probe renders ${subpath}, which the package does not export`);
  const [text, needles] = draw(loaded[subpath]);
  process.stdout.write(text.endsWith("\n") ? text : `${text}\n`);
  const missing = needles.filter((needle) => !text.includes(needle));
  if (missing.length > 0) {
    throw new Error(`${subpath}'s render is missing ${missing.map((m) => JSON.stringify(m)).join(", ")}:\n${text}`);
  }
  checked.push(subpath);
}

// [LAW:nothing-unseen] A run that passes ends in this record: which end, which Node, which package and peers,
// what loaded, what require() gave, rendered and was skipped. One that fails ends in its thrown error, after
// `consumer-install` has said what was installed.
process.stdout.write(
  `${JSON.stringify({
    event: "consumer-probe",
    outcome: "ok",
    end: plan.end,
    node: process.version,
    engines: manifest.engines.node,
    package: `${manifest.name}@${manifest.version}`,
    peers: installed,
    loaded: Object.keys(loaded),
    needsPeer,
    required,
    rendered: checked,
  })}\n`,
);
