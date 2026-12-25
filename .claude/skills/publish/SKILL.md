---
name: publish
description: Use before opening any PR in this repo, to decide its version bump (patch, minor, major or none), and after the merge to confirm the release is live on JSR. Also use when Jake says "publish", "release" or "bump the version", asks whether a merged change is live, or when a publish failed.
---

# Version and publish

The version follows the work. Every PR that changes what users of the package
get carries its own bump, and merging it releases it. Don't plan version
numbers, save changes up for a release, or write a target version in a plan.

**Merging a new `version` in `deno.json` to `main` is the publish.** On every
push to `main`, CI runs, then `.github/workflows/publish.yml` runs
`npx jsr publish` with GitHub's OIDC token. A version that JSR already has is
skipped.

A release is permanent: JSR never lets a version be replaced or reused. A bad
one can only be yanked, and the fix is a new version. So approval to merge a PR
is approval to release it, and the PR description must name the new version.

## 1. Decide the bump

Look at the diff against `origin/main` and take the first row that fits. Don't
ask Jake to choose.

| The diff | Bump | From 0.23.4 |
|---|---|---|
| Breaks users: removes or renames an export, option or method, changes a type or behavior they rely on, or changes what an existing seed generates | major, but minor while below 1.0 | 0.24.0 |
| Adds something users can call or set | minor | 0.24.0 |
| Changes anything else users get: a fix, performance, looks | patch | 0.23.5 |
| Users get nothing different: tests, CI, docs, the demo app | none | 0.23.4 |

Below 1.0, a caret range treats a minor as breaking (`^0.23.0` takes 0.23.1, not
0.24.0), which is why breaking changes are a minor for now. Going to 1.0.0 is
the one version decision that is Jake's.

CI's `version` job fails a PR that changes `mod.ts`, `src/` (tests aside) or the
`exports` and `imports` in `deno.json` without a higher version. If users really
get nothing different, such as a comment edit, label the PR:

```bash
gh pr edit <n> --add-label no-release
```

The job can't tell whether the bump is the right size. That is still this table.

## 2. Bump in the same PR

Edit `version` in `deno.json`, counting from the version on `origin/main`:

```bash
git fetch -q origin
git show origin/main:deno.json | grep '"version"'
```

If another PR merges first, `deno.json` conflicts or the number is taken. Merge
`origin/main` and count again from the new version.

CI's `package` job checks that JSR would accept the package. To check before
pushing:

```bash
deno publish --dry-run --allow-dirty | tail -3   # expect "Success Dry run complete"
```

## 3. Merge once CI is green

`main` requires a PR, a green `gate` check and a branch that is up to date.
Arming auto-merge approves the release, because the merge publishes:

```bash
gh pr merge <n> --squash --auto
gh pr update-branch <n>   # if main moved; GitHub won't do this itself
```

If something merged without its bump, open a PR with only the bump. This lists
what has merged since the last one:

```bash
last=$(git log -1 --format=%h -G'"version":' origin/main -- deno.json)
git log --oneline "$last"..origin/main
```

## 4. Confirm it is live

The Publish run passes only once JSR lists the version in `deno.json`. CI and
Publish take about two minutes after the merge.

```bash
gh run list --workflow publish.yml --limit 1 --json databaseId,headSha,status,conclusion
gh run watch <id> --exit-status
```

Check that `headSha` is your merge commit, not an earlier run.

Report the version with its link, `https://jsr.io/@jakeave/star-system-seeder@<version>`.

## 5. The game

Publishing doesn't update `system-settlers`. Bumping it is separate work in that
repo, so offer it. Its `game-core-conventions` skill covers the two places to
bump and Deno's 24-hour wait on new versions.

## If it didn't publish

```bash
gh run list --workflow ci.yml --branch main --limit 3
gh run list --workflow publish.yml --limit 3
gh run view <id> --log-failed
```

- **CI failed:** Publish was skipped. Fix `main` through a PR; the version is
  still unused, so keep it.
- **Publish failed on a network or JSR error:** `gh run rerun <id> --failed`.
- **"JSR does not list" the version:** JSR may only be slow. Check the package
  page, then rerun as above.
- **Publish rejected the package:** fix it through a PR and keep the version.
- **No Publish run:** `gh workflow run publish.yml` publishes the tip of `main`
  without waiting for CI, so check that CI passed on that commit first.

Don't publish from this machine with `deno publish`. It skips CI and can ship
code that isn't on `main`.
