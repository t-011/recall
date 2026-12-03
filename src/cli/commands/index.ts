import type { Command } from "../command.js";
import { configCommand } from "./config.js";

export const commands: readonly Command[] = [configCommand];
