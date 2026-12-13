# Our roots in Python Rich

[Rich](https://github.com/Textualize/rich) is the original Python library created by Will McGugan. **rich-js is an independent project. Neither the Rich project nor Textualize is affiliated with rich-js or endorses it.** Our team is responsible for the TypeScript package, its documentation and its support.

## What we owe to Rich

One of Rich’s great design achievements is how little you have to change as your output grows more ambitious. You can print a single table, put that table inside a panel, then refresh the whole composition as data arrives. The table itself stays the same. That simplicity is the result of an exceptionally thoughtful [rendering protocol](https://rich.readthedocs.io/en/stable/protocol.html).

rich-js began as a TypeScript port of Rich. Its elegant API, composable rendering model, and thoughtful approach to terminal output provided the foundation for this project. We’re deeply grateful to Will McGugan and the Rich contributors for their remarkable work.

We also owe most of our bundled themes and the formulas for deriving color palettes to [Textual](https://github.com/Textualize/textual). Our [third-party notices](https://github.com/brandon-fryslie/rich-js/blob/master/THIRD-PARTY-NOTICES) preserve the original copyright and license.

Since that first port, rich-js has grown to include a terminal application host, interactive widgets, a frame scheduler and tools for composing animation and color effects. Those additions reflect the needs of TypeScript applications. The two projects evolve separately, with their own APIs and release schedules.

[It started with a status line](./status-line) tells the story of the Claude Code plugin that drove this work. Try the same session in a terminal emulator and the DOM.

## Feature comparison

If you’re writing Python, start with [Rich’s documentation](https://rich.readthedocs.io/en/stable/introduction.html). The examples below show where ideas carry over and where the language or runtime changes the approach.

| Task | Rich for Python | rich-js for TypeScript |
| --- | --- | --- |
| Compose a report | Print tables, panels and custom objects with [Console](https://rich.readthedocs.io/en/stable/console.html). Add columns with `table.add_column()`. | Combine [tables](./tables) and [panels](./panel). Use `table.addColumn()` and pass options as an object. |
| Render a domain object | Implement [`__rich__` or `__rich_console__`](https://rich.readthedocs.io/en/stable/protocol.html) to return or yield renderables. | Implement the [Renderable interface](./protocol). A generator can delegate to child renderables with `yield*`. |
| Track changing data | [Live](https://rich.readthedocs.io/en/stable/live.html) refreshes a display inside a Python context manager. | Use [Live](./live) for a changing display or [App](./app) for input, resizing and application state. |
| Read source and diagnose errors | [Pygments powers syntax highlighting](https://github.com/Textualize/rich#syntax-highlighting). [RichHandler](https://rich.readthedocs.io/en/stable/logging.html) integrates with Python logging and can format tracebacks. | Built-in [highlighting](./syntax) covers TypeScript, JavaScript, Python and Bash. [Traceback](./traceback) formats JavaScript errors and other thrown values. |
| Save terminal output | Record the console and [export text, HTML or SVG](https://rich.readthedocs.io/en/stable/console.html#exporting). | Use the [recording console](./console) with `exportText()`, `exportHtml()` or `exportSvg()`. |
| Build an interactive application | For a full application framework, see [Textual](https://textual.textualize.io/), a separate Python project from Textualize. | Use [widgets](./widgets) for controls and focus, [animation](./animation) for motion and [frame scheduling](./frame-scheduling) to coordinate draws. |

## Try the original

With Rich installed in your Python environment, run `python -m rich`. Its showcase is an excellent introduction to the project that inspired this library. For Python questions and examples, visit [Rich on GitHub](https://github.com/Textualize/rich). For help with this TypeScript package, use the [rich-js issue tracker](https://github.com/brandon-fryslie/rich-js/issues).
