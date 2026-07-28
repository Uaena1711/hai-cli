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
    const asked = rl.question(`${question}\n  [${labels}] (default ${defaultKey}): `);
    // On stdin that ends without an answer (CI, `< /dev/null`) readline closes and
    // question() never settles — the process would hang. Race the close so a
    // non-interactive run falls through to the (safe) default instead.
    const closed = new Promise<null>((resolve) => rl.once("close", () => resolve(null)));
    const ans = await Promise.race([asked, closed]);
    if (ans === null) {
      stdout.write(`${defaultKey}  (no input — using default)\n`);
      return defaultKey;
    }
    const norm = ans.trim().toLowerCase();
    if (!norm) return defaultKey;
    const match = choices.find((c) => c.key === norm[0]);
    return match ? match.key : defaultKey;
  } finally {
    rl.close();
  }
}

/** Read a line without echoing it — for pasting secrets like tokens. */
export async function promptHidden(question: string): Promise<string> {
  const rl = createInterface({ input: stdin, output: stdout, terminal: true });
  const muted = rl as unknown as {
    _writeToOutput: (s: string) => void;
    output: NodeJS.WriteStream;
  };
  // _writeToOutput fires for the prompt AND every typed keystroke. Echo the prompt
  // once; swallow the rest so the token never reaches the screen.
  muted._writeToOutput = (s: string) => {
    if (s.includes(question)) muted.output.write(question);
  };
  try {
    const ans = await rl.question(question);
    stdout.write("\n");
    return ans;
  } finally {
    rl.close();
  }
}
