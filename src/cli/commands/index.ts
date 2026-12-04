import type { Command } from "../command.js";
import { configCommand } from "./config.js";
import { ingestCommand } from "./ingest.js";
import { showCommand } from "./show.js";
import { treeCommand } from "./tree.js";

export const commands: readonly Command[] = [ingestCommand, treeCommand, showCommand, configCommand];
