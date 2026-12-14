# rich-js for coding agents

Start with the [plain-text index](/llms.txt). Pick a workflow by the result you need. Each entry links to the exact TypeScript files, including local adapters, plus the relevant guides. Fetch just the files you need. The `staging/` files are fixtures and can be large.

## Choose the smallest integration

| Goal | API | Working source |
| --- | --- | --- |
| Add a summary to a command | `Console`, `Table`, `RichText` | [Request report](/code/examples/request-inspector/report.ts.txt) |
| Show a job while keeping stdout usable | `Live`, `Progress` | [Progress guide](/code/progress.md.txt) · [Live guide](/code/live.md.txt) |
| Add keyboard navigation | `App`, `keyName`, `NodeTerminalHost` | [Input and view](/code/examples/request-inspector/app.ts.txt) |
| Follow an append-only log | `App.clock`, `Table`, `Group` | [Incident console](/code/request-inspector.txt) |
| Replay and summarize a session | `App`, `Layout`, `ListView` | [Agent explorer](/code/claude-sessions.txt) |
| Quantize and repair a palette | `ColorSpec`, `contrastRatio`, `ensureContrast` | [Theme studio](/code/theme-studio.txt) |
| Explain a terminal fallback | `askTerminalIdentity`, `terminalFeatures.onSend` | [Compatibility debugger](/code/terminal-debugger.txt) |
| Browse a project | `Layout`, `Viewport`, syntax highlighting | [Explorer files](/code/rich-explore.txt) |
| Build a form | `WidgetApp` and widgets | [Settings files](/code/rich-config.txt) |
| Compose a status template | `richTextFuncs`, `renderTemplate` | [Template files](/code/rich-template-bindings.txt) |

## Check the installed version

The site follows the repository. Check the consumer’s lockfile and installed declarations before adopting a new API. In particular, template frame arguments and scheduling options have changed since rich-js 0.35.3. Use the peer ranges of the **installed** version.

```sh
npm ls @promptctl/rich-js
```

Import renderables from `@promptctl/rich-js`, application input from `@promptctl/rich-js/host` and the local terminal adapter from `@promptctl/rich-js/node/terminal-host`. Use `/widgets` with its MobX peer and `/template-bindings` with its go-template-js peer only when needed.

## Make a small, verifiable change

Suppose a command already returns deployment results. Preserve its exit status and JSON mode. At the point where it prints a human summary, give the renderer the existing rows.

```typescript
import { Console, RichText, Table } from "@promptctl/rich-js";

function report(rows: { service: string; ok: boolean }[]) {
  const table = new Table({ title: "Deployment" });
  table.addColumn("Service");
  table.addColumn("Result");
  for (const { service, ok } of rows) {
    table.addRow(new RichText(service), ok ? "[green]Ready[/]" : "[red]Failed[/]");
  }
  return table;
}

new Console().print(report([{ service: "api", ok: true }, { service: "worker", ok: false }]));
```

Use `RichText` for literal labels. Remove terminal control characters before displaying untrusted data. Keep filesystem reads, subprocesses and state changes outside the view. For interactive updates, change state in a handler and call `app.refresh()`. Let the host handle resizing and terminal cleanup.

## Verify the result

1. Type-check against the consumer’s installed package. Run the command on representative input, including a failure.
2. Redirect output to a file. Check that errors remain visible in plain text, that machine output still parses and that the exit status is unchanged.
3. For an interactive tool, try a narrow terminal, keyboard navigation and quit. Confirm the cursor returns and the shell still accepts input.
4. Run the repository’s own tests. Report the exact commands you ran and any behavior you could only simulate.

[Build the request inspector](./request-logs) for an example with a file reader, an interactive view and a redirected report.
