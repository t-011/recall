import type { Command } from "../command.js";
import { configCommand } from "./config.js";
import { ingestCommand } from "./ingest.js";
import { reviewCommand } from "./review.js";
import { showCommand } from "./show.js";
import { treeCommand } from "./tree.js";

export const commands: readonly Command[] = [ingestCommand, reviewCommand, treeCommand, showCommand, configCommand];
