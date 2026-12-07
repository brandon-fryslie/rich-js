import { Console, Table } from "rich-ts";

const table = new Table({ title: "Releases" });
table.addColumn("Version");
table.addRow("1.2.0");
new Console().print(table);
