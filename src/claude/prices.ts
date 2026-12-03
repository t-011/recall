export interface TokenCounts {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

type Rates = Record<keyof TokenCounts, number>;

const dollarsPerMillionTokens: Readonly<Record<string, Rates>> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
};

const priciest = (rate: keyof Rates) => Math.max(...Object.values(dollarsPerMillionTokens).map((rates) => rates[rate]));
const priciestRates: Rates = { input: priciest("input"), output: priciest("output"), cacheRead: priciest("cacheRead"), cacheWrite: priciest("cacheWrite") };

export function costMicrousd(model: string, tokens: TokenCounts): number {
  const rates = dollarsPerMillionTokens[model] ?? priciestRates;
  return Math.round(
    tokens.input * rates.input + tokens.output * rates.output + tokens.cacheRead * rates.cacheRead + tokens.cacheWrite * rates.cacheWrite,
  );
}
