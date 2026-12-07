# Tree

`Tree` renders a hierarchy with Unicode guide lines. Use it for file systems, dependency graphs, or any nested structure.

## Basic usage

Construct a tree with a root label. Add branches with `add()`. `add()` returns a new `Tree` — chain it to build depth:

```typescript
import { Console, Tree } from "@promptctl/rich-js";

const console = new Console();

const tree = new Tree("📂 [bold orchid]project[/]");

const src = tree.add("📂 [bold dodger_blue1]src[/]");
src.add("📄 [spring_green3]index.ts[/]");
src.add("📄 [spring_green3]console.ts[/]");

const test = tree.add("📂 [bold dodger_blue1]test[/]");
test.add("📄 [dark_orange]console.test.ts[/]");

tree.add("📄 [deep_sky_blue3]package.json[/]");
tree.add("📄 [deep_sky_blue3]tsconfig.json[/]");

console.print(tree);
```

## Labels

Labels can be plain strings (markup is supported), `RichText` objects, or **any renderable** — panels, tables, grids:

```typescript
import { Panel, Table } from "@promptctl/rich-js";

const tree = new Tree("[bold orchid]Servers[/bold orchid]");

// A table as a branch label
const infoTable = Table.grid();
infoTable.addColumn();
infoTable.addColumn("", { justify: "right" });
infoTable.addRow("[deep_sky_blue3]api-1[/deep_sky_blue3]",  "[spring_green3]healthy[/spring_green3]");
infoTable.addRow("[deep_sky_blue3]api-2[/deep_sky_blue3]",  "[spring_green3]healthy[/spring_green3]");
infoTable.addRow("[deep_sky_blue3]api-3[/deep_sky_blue3]",  "[deep_pink2]degraded[/deep_pink2]");

tree.add(infoTable);

// A panel as a branch label
tree.add(new Panel("[dark_orange]2 of 3 healthy[/dark_orange]", { expand: false, borderStyle: "dark_orange" }));

console.print(tree);
```

This is the key power — any renderable can be a node label, not just strings.

A label that draws nothing, such as an [element](/animation#enter-and-exit-an-element-arriving-staying-and-leaving) that has not arrived yet or is already gone, gets no row. A child whose subtree draws no row at all also takes no place among its siblings, so the branch ends at the last child that draws a row; one whose own label draws nothing keeps its place for the children beneath it that do. Rich ends the branch at the last child in the list, whatever it draws, so there a fork can lead to nothing.

## Styles

Give a node a `style` and its label is drawn in it, along with every label beneath it. A deeper node's style refines its ancestors' rather than replacing them, and markup in a label still wins over the style it inherits:

```typescript
const tree = new Tree("[bold]Root[/bold]", { style: "italic" });
const branch = tree.add("Branch", { style: "deep_sky_blue3" });
branch.add("Leaf");
branch.add("[spring_green3]Healthy leaf[/spring_green3]");
tree.add("Sibling", { style: "on grey23" });

console.print(tree);
```

A style's background reaches under the node's guide lines too, so the row is filled from its first guide to the end of its label.

## Guide style

Style the guide lines independently of the labels with `guideStyle`:

```typescript
const tree = new Tree("[bold]Root[/bold]", { guideStyle: "bold dodger_blue1" });
tree.add("[deep_sky_blue3]Branch one[/deep_sky_blue3]");
tree.add("[deep_sky_blue3]Branch two[/deep_sky_blue3]");
tree.add("[spring_green3]Leaf[/spring_green3]");

console.print(tree);
```

Two attributes of a guide style choose the lines rather than styling them: `bold` draws heavy guides (`┣━━`) and `doubleUnderline` draws double ones (`╠══`), and the guides themselves are drawn without either: a double underline is taken off, which leaves the guide with no underline. Like the rest of the guide style, the weight a node sets reaches every guide beneath it.

## Hiding the root

`hideRoot` leaves out the root's own label and the column its children hang from, so the tree draws as a row of top-level branches:

```typescript
const tree = new Tree("Root", { hideRoot: true });
tree.add("📂 src").add("📄 index.ts");
tree.add("📄 package.json");

console.print(tree);
```

Only a root is hidden. `add` takes the options every node has (`expanded`, `style` and `guideStyle`), its type refuses `hideRoot`, and a child is drawn with its label whatever its options carry.
