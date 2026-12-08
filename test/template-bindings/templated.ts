import { createEngine } from "@promptctl/go-template-js";
import type { Renderable } from "../../src/core/protocol.js";
import { RichText } from "../../src/core/text.js";
import { renderTemplate, richTextFuncs, templateFrame, withAnimation, type TemplateFrame } from "../../src/template-bindings/index.js";

/**
 * A way to draw templates as renderables, each drawn in the frame it is handed,
 * over the binding's style and animation functions. Each call has its own engine
 * and its own frame, so two suites never read each other's.
 *
 * The frame reaches the engine through a cell `render` assigns before it evaluates,
 * because `withAnimation` takes the frame as a getter bound when the engine is built
 * (rich-animation-27tq.bo6).
 */
export function templates(): (source: string) => Renderable {
  let drawnIn: TemplateFrame = { time: 0 };
  const engine = createEngine<RichText>(withAnimation({ fromString: (s) => new RichText(s), isT: (v) => v instanceof RichText, toString: (rt) => rt.plain, funcs: richTextFuncs() }, () => drawnIn));
  return (source) => ({
    render: (options) => {
      drawnIn = templateFrame(options);
      return renderTemplate(engine, source, {}, options);
    },
  });
}
