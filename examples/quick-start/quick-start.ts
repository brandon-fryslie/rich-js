import { Console, Panel, Table } from "@promptctl/rich-js";

const console = new Console();

console.print("Hello, [bold magenta]World[/]! :wave:");

const table = new Table({ title: "Releases" });
table.addColumn("Version", { style: "cyan" });
table.addColumn("Status", { justify: "right" });
table.addRow("1.2.0", "[green]✔ shipped[/]");
table.addRow("1.3.0", "[yellow]● in review[/]");

console.print(new Panel(table, { title: "rich-js", expand: false }));
