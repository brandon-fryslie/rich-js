// An entry point importing a builtin nothing stands in for.
import { hostname } from "node:os";
export const host = (): string => hostname();
