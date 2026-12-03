import { z } from "zod";

export const settingDefinitions = {
  dailyCap: {
    key: "daily-cap",
    help: "US dollars recall may spend on Claude each day",
    fallback: "2",
    schema: z.coerce.number().positive(),
  },
  gradeOverride: {
    key: "grade-override",
    help: "after a review, let you replace the grader's grade with your own",
    fallback: "on",
    schema: z.stringbool({ truthy: ["on", "true", "yes"], falsy: ["off", "false", "no"] }),
  },
} as const;

type Definitions = typeof settingDefinitions;
export type SettingName = keyof Definitions;
export type Settings = { [Name in SettingName]: z.output<Definitions[Name]["schema"]> };

export function parseSettings(stored: ReadonlyMap<string, string>): Settings {
  const value = <Name extends SettingName>(name: Name): Settings[Name] => {
    const { key, fallback, schema } = settingDefinitions[name];
    return schema.parse(stored.get(key) ?? fallback) as Settings[Name];
  };
  return { dailyCap: value("dailyCap"), gradeOverride: value("gradeOverride") };
}

export function settingNamed(key: string): SettingName | undefined {
  return (Object.keys(settingDefinitions) as SettingName[]).find((name) => settingDefinitions[name].key === key);
}

export function formatSetting(value: Settings[SettingName]): string {
  if (typeof value === "boolean") return value ? "on" : "off";
  return String(value);
}
