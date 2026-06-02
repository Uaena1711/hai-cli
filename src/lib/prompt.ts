import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

export type Choice = { key: string; label: string };

export async function confirmChoice(
  question: string,
  choices: Choice[],
  defaultKey: string,
): Promise<string> {
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    const labels = choices.map((c) => `${c.key}=${c.label}`).join(" / ");
    const ans = await rl.question(`${question}\n  [${labels}] (default ${defaultKey}): `);
    const norm = ans.trim().toLowerCase();
    if (!norm) return defaultKey;
    const match = choices.find((c) => c.key === norm[0]);
    return match ? match.key : defaultKey;
  } finally {
    rl.close();
  }
}
