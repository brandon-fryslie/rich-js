/// <reference lib="dom" />
import { defineComponent, h, ref } from "vue";
import { useData, withBase } from "vitepress";
import { data as demos } from "../demos.data.ts";

// [LAW:one-source-of-truth] Follow the demo's guide links in reverse. A new
// example becomes discoverable from the API it uses in the same edit.
export const GuideTools = defineComponent({
  setup() {
    const { page } = useData();
    return () => {
      const path = page.value.relativePath;
      const related = demos.filter(demo => demo.guides.includes(path.replace(/\.md$/, "")));
      return h("nav", { class: "guide-tools", "aria-label": "Guide resources" }, [
        h("a", { href: withBase(`/code/${path}.txt`), target: "_blank", rel: "noopener" }, "View Markdown ↗"),
        related.length ? h("details", { key: path }, [
          h("summary", `Working demos (${related.length})`),
          ...related.map(demo => h("a", { href: withBase(`/demos/${demo.name}`) }, demo.title + " →")),
        ]) : null,
      ]);
    };
  },
});

export const InstallCommand = defineComponent({
  setup() {
    const command = "npm install @promptctl/rich-js";
    const status = ref("Copy");
    async function copy() {
      try {
        await navigator.clipboard.writeText(command);
        status.value = "Copied";
      } catch {
        status.value = "Select the command to copy";
      }
    }
    return () => h("div", { class: "install-command" }, [
      h("code", command),
      h("button", { type: "button", onClick: copy, "aria-live": "polite" }, status.value),
    ]);
  },
});
