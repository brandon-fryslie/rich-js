// An entry point listening for an event the simulated process never raises.
export const onInterrupt = (listener: () => void): void => void process.on("SIGINT", listener);
