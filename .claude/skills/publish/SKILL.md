---
name: publish
description: Use when Jake wants to publish or release this package (@jakeave/star-system-seeder) to JSR, says "publish", "release", "bump the version" or "cut 0.x.0", asks whether a merged change is live on JSR, or when a publish failed. Also read it before changing the version in deno.json.
---

# Publish to JSR

**Merging a new `version` in `deno.json` to `main` is the publish.** There is no
separate publish command. On every push to `main`, CI runs, then
`.github/workflows/publish.yml` runs `npx jsr publish` with GitHub's OIDC token.
A version that JSR already has is skipped.

- **A release needs Jake's go-ahead**, naming the version. Approval to merge a
  feature is not approval to release it. Never bump the version inside a feature
  PR unless he asked for that.
- **A release is permanent.** JSR never lets a version be replaced or reused. A
  bad one can only be yanked, and the fix is a new version.

## 1. What would ship

```bash
git fetch -q origin
curl -s https://jsr.io/@jakeave/star-system-seeder/meta.json | grep -o '"latest":"[^"]*"'
git show origin/main:deno.json | grep '"version"'
last=$(git log -1 --format=%h -G'"version":' origin/main -- deno.json)
git log --oneline "$last"..origin/main
```

- The two versions match: the log lists what is unreleased. Nothing listed means
  there is nothing to publish; say so and stop.
- `deno.json` is ahead of JSR: an earlier publish failed or is still running. Go
  to **If it didn't publish**; don't bump again.

## 2. Pick the version

`~/Code/system-settlers` depends on this package with a caret range, and below
1.0 a caret only accepts patches (`^0.23.0` takes 0.23.1, not 0.24.0).

| Change | Bump |
|---|---|
| Bug fix or internal change; API and generated systems are the same | patch |
| New API, breaking API, or any change to what a seed generates | minor |

Show Jake the unreleased commits and the version you suggest, and wait for his
yes. Skip this if he already named the version.

## 3. Release PR

Work in a new worktree off `origin/main`, with the branch named
`chore/release-<version>`. Change only `version` in `deno.json`, then:

```bash
deno task check
deno task test
deno publish --dry-run --allow-dirty | tail -3   # expect "Success Dry run complete"
```

The dry run catches what the checks don't, such as exported functions without
explicit types. Commit as `chore: bump to <version> (<what is in it>)`, open a PR
that lists the changes, and merge once CI is green. `main` has no required checks
and auto-merge is off, so GitHub will not stop you merging a red PR:

```bash
gh pr checks <n> --watch --fail-fast && gh pr merge <n> --squash
```

## 4. Confirm it is live

A green Publish run is not proof: it is also green when it skips. Ask JSR. CI
and Publish take about two minutes after the merge.

```bash
v=<version>
for i in $(seq 30); do
  curl -s https://jsr.io/@jakeave/star-system-seeder/meta.json | grep -q "\"$v\"" && echo "live: $v" && break
  sleep 10
done
```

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
- **Publish rejected the package:** fix it through a PR and keep the version.
- **No Publish run:** `gh workflow run publish.yml` publishes the tip of `main`
  without waiting for CI, so check that CI passed on that commit first.

Don't publish from this machine with `deno publish`. It skips CI and can ship
code that isn't on `main`.
