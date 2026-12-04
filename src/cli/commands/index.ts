import type { Command } from "../command.js";
import { configCommand } from "./config.js";
import { gradeCommand } from "./grade.js";
import { historyCommand } from "./history.js";
import { ingestCommand } from "./ingest.js";
import { regradeCommand } from "./regrade.js";
import { reviewCommand } from "./review.js";
import { showCommand } from "./show.js";
import { statsCommand } from "./stats.js";
import { statusCommand } from "./status.js";
import { suggestCommand } from "./suggest.js";
import { treeCommand } from "./tree.js";
import { tuneCommand } from "./tune.js";

export const commands: readonly Command[] = [
  statusCommand,
  ingestCommand,
  reviewCommand,
  historyCommand,
  gradeCommand,
  regradeCommand,
  suggestCommand,
  treeCommand,
  showCommand,
  statsCommand,
  tuneCommand,
  configCommand,
];
