import { defineLoader } from "vitepress";
import { END, policies, record } from "./.vitepress/frame-experiment.js";

async function load() {
  // [LAW:one-source-of-truth] The preview is a small projection of the
  // same experiment the reader opens. The home page ships only its dots.
  const tracks = await record("signal", "deadline", 4);
  return tracks.filter(track => ["app", "poll", "offscreen"].includes(track.policy)).map(track => ({
    name: policies[track.policy].name, samples: track.frames.map(frame => frame.time / END),
  }));
}
declare const data: Awaited<ReturnType<typeof load>>;
export { data };
export default defineLoader({ watch: [".vitepress/frame-experiment.ts", "../src/**/*.ts"], load });
