/** Make each demo usable without VitePress, the editor or a checkout. */
import { rmSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { build, runnerImport } from "vite";
import { PACKAGE_MANIFEST, REPO_ROOT } from "./repo-facts.ts";
import { stageRepoFiles } from "./repo-staging.ts";
import { workflows } from "../docs/.vitepress/workflows.ts";
import { pageSidebarRegions } from "../docs/.vitepress/sidebar.ts";
import { DEMO_ENTRY } from "../docs/.vitepress/demo-entry.ts";

stageRepoFiles();
const assets = path.join(REPO_ROOT, "docs/public");
const out = path.join(assets, "code");
const demos = workflows();
// Only this ignored directory belongs to the generator. A renamed source
// must disappear from the next deployment, even on an incremental build.
rmSync(out, { recursive: true, force: true });
const base = new URL(process.env["VITEPRESS_BASE"] ?? "/rich-js/", PACKAGE_MANIFEST.homepage);
const url = (file: string) => new URL(file, base).href;
const read = (file: string) => readFileSync(file, "utf8");
const write = (file: string, content: string) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
};

// Bundle only the tool. Its public imports resolve in the reader's project.
// [LAW:verifiable-goals] The downloads must work with an installed package.
for (const { name, download } of demos) {
  if (!download) continue;
  await build({
    configFile: false, logLevel: "warn",
    build: {
      target: "es2022", minify: false, outDir: out, emptyOutDir: false, copyPublicDir: false,
      lib: { entry: `examples/${name}/node.ts`, formats: ["es"], fileName: () => download.file },
      rollupOptions: { external: /^(node:|@promptctl\/rich-js(?:\/|$))/ },
    },
  });
}

const { module: { exampleSources } } = await runnerImport<typeof import("../docs/.vitepress/demo-card.js")>(
  "./docs/.vitepress/demo-card.ts", { configFile: false },
);
const index = [
  "# rich-js",
  "TypeScript terminal tools for Node. Read one workflow first, then fetch only the source files you need.",
  "The main entry exports Console, RichText, Table and Panel. Use @promptctl/rich-js/host for App and @promptctl/rich-js/node/terminal-host for NodeTerminalHost.",
  "These files describe this docs build. Check installed exports and peer versions before using a newer API.",
  `Start here: ${url("code/agents.md.txt")}`,
  "", "## Working programs",
];
const links = new Set(pageSidebarRegions.flatMap(group => group.items.map(item => item.link)));
for (const demo of demos) {
  const dir = path.join(REPO_ROOT, "examples", demo.name);
  const entries = new Set([DEMO_ENTRY, demo.entry]);
  const sources = new Map([...entries].flatMap(name =>
    exampleSources(dir, { name, code: read(path.join(dir, name)) }).map(file => [file.name, file.code] as const)));
  const lines = [
    `# ${demo.title}`, demo.task, demo.try, demo.adapt,
    `In a rich-js checkout (Node.js ${demo.checkoutNode}) run npm ci then ${demo.command}.`,
    `Browser entry: ${DEMO_ENTRY}. Local entry: ${demo.entry}.`,
    ...(demo.download ? [`Standalone tool (Node.js ${demo.node}): ${url("code/" + demo.download.file)}`,
      `npm install @promptctl/rich-js && node ${demo.download.file} ${demo.download.input}`] : []),
    "", "## Related guides",
  ];
  for (const guide of demo.guides) {
    if (!links.has("/" + guide)) throw new Error(`${demo.name}: unknown guide ${guide}`);
    lines.push(url(`code/${guide}.md.txt`));
  }
  lines.push("", "## Files relative to the example directory");
  for (const [name, code] of sources) {
    const file = path.posix.join("code", "examples", demo.name, name + ".txt");
    write(path.join(assets, file), code);
    lines.push(`- [${name}](${url(file)})`);
  }
  write(path.join(out, demo.name + ".txt"), lines.join("\n") + "\n");
  index.push(`- [${demo.title}](${url("code/" + demo.name + ".txt")}) — ${demo.task}`);
}

index.push("", "## Guides and API reference");
for (const group of pageSidebarRegions) {
  for (const { link, text } of group.items) {
    const file = link.slice(1) + ".md";
    // A fetched text guide has no VitePress router to supply the deployment prefix.
    const source = read(path.join(REPO_ROOT, "docs", file));
    const linked = source.replace(/\]\(\.?\/([\w./-]+)(#[^)\s]+)?\)/g, (_, slug: string, fragment = "") => {
      // VitePress accepts both ./text and ./text.md for the same guide.
      const guide = slug.replace(/\.md$/, "");
      const destination = links.has("/" + guide) ? "code/" + guide + ".md.txt" : slug;
      return "](" + url(destination) + fragment + ")";
    });
    write(path.join(out, file + ".txt"), linked);
    index.push(`- [${text}](${url("code/" + file + ".txt")})`);
  }
}
write(path.join(assets, "llms.txt"), index.join("\n") + "\n");
