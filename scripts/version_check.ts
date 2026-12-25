// Fails when a change to the package would merge without a new version.
// Usage: deno run --allow-run=git scripts/version_check.ts <base ref>

interface Config {
  version: string;
  exports?: unknown;
  imports?: unknown;
}

const parse = (v: string): number[] => {
  if (!/^\d+\.\d+\.\d+$/.test(v)) throw new Error(`Not x.y.z: "${v}"`);
  return v.split(".").map(Number);
};

function isHigher(head: string, base: string): boolean {
  const h = parse(head);
  const b = parse(base);
  const i = h.findIndex((n, i) => n !== b[i]);
  return i >= 0 && h[i] > b[i];
}

const isPackageCode = (path: string): boolean =>
  (path === "mod.ts" || path.startsWith("src/")) &&
  !path.endsWith("_test.ts") && !path.includes("/testing/");

/** Returns what is wrong with the version, or null if it is fine. */
export function versionProblem(
  base: Config,
  head: Config,
  changed: string[],
): string | null {
  if (head.version !== base.version) {
    return isHigher(head.version, base.version)
      ? null
      : `version went from ${base.version} down to ${head.version}`;
  }
  const code = changed.filter(isPackageCode);
  for (const key of ["exports", "imports"] as const) {
    if (JSON.stringify(base[key]) !== JSON.stringify(head[key])) {
      code.push(`deno.json (${key})`);
    }
  }
  return code.length
    ? `version is still ${base.version}, but the package changed:\n  ${
      code.join("\n  ")
    }`
    : null;
}

async function git(...args: string[]): Promise<string> {
  const { success, stdout, stderr } = await new Deno.Command("git", { args })
    .output();
  if (!success) throw new Error(new TextDecoder().decode(stderr));
  return new TextDecoder().decode(stdout);
}

if (import.meta.main) {
  const base = Deno.args[0];
  if (!base) throw new Error("Pass the base ref, such as origin/main");
  // --no-renames lists a moved file at its old path too.
  const [before, after, files] = await Promise.all([
    git("show", `${base}:deno.json`),
    git("show", "HEAD:deno.json"),
    git("diff", "--name-only", "--no-renames", "-z", base, "HEAD"),
  ]);
  const problem = versionProblem(
    JSON.parse(before),
    JSON.parse(after),
    files.split("\0").filter(Boolean),
  );
  if (problem) {
    console.error(
      `${problem}\n\nBump "version" in deno.json (see .claude/skills/publish/SKILL.md),\n` +
        `or label the PR "no-release" if users get nothing different.`,
    );
    Deno.exit(1);
  }
  console.log("Version is fine.");
}
