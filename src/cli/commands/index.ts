import type { Command } from "../command.js";
import { configCommand } from "./config.js";
import { gradeCommand } from "./grade.js";
import { historyCommand } from "./history.js";
import { ingestCommand } from "./ingest.js";
import { reviewCommand } from "./review.js";
import { showCommand } from "./show.js";
import { statusCommand } from "./status.js";
import { treeCommand } from "./tree.js";

export const commands: readonly Command[] = [statusCommand, ingestCommand, reviewCommand, historyCommand, gradeCommand, treeCommand, showCommand, configCommand];
