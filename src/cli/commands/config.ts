import { readSettings, writeSetting } from "../../db/settings.js";
import { formatSetting, settingDefinitions, settingNamed, type SettingName } from "../../settings.js";
import { type Command, UsageError } from "../command.js";

export const configCommand: Command = {
  name: "config",
  usage: "config [<setting> [<value>]]",
  summary: "show or change a setting",
  async run(app, args) {
    const [key, value, ...extra] = args;
    if (extra.length > 0) throw new UsageError();
    const settings = readSettings(app.db);
    const names = Object.keys(settingDefinitions) as SettingName[];
    if (key === undefined) {
      const width = Math.max(...names.map((name) => settingDefinitions[name].key.length));
      for (const name of names) {
        const { key: shown, help } = settingDefinitions[name];
        app.terminal.print(`${shown.padEnd(width)}  ${formatSetting(settings[name]).padEnd(5)}  ${help}`);
      }
      return 0;
    }
    const name = settingNamed(key);
    if (name === undefined) throw new UsageError(`unknown setting "${key}". Settings: ${names.map((each) => settingDefinitions[each].key).join(", ")}`);
    if (value === undefined) {
      app.terminal.print(formatSetting(settings[name]));
      return 0;
    }
    const parsed = settingDefinitions[name].schema.safeParse(value);
    if (!parsed.success) throw new UsageError(`"${value}" is not a valid ${key}`);
    writeSetting(app.db, key, value);
    app.terminal.print(`${key} is now ${formatSetting(parsed.data)}`);
    return 0;
  },
};
