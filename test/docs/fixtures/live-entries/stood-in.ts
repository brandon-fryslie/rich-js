// An entry point whose every reach into Node is to something the worker stands in for.
export { nodeAsk } from "../../../../src/node/prompt.js";
export { NodeTerminalHost } from "../../../../src/node/terminal-host.js";
export const onExit = (listener: () => void): void => void process.on("exit", listener);
export const pid = (): number => process.pid;
