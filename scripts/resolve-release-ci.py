#!/usr/bin/env python3
"""Admit a complete CI run for the exact merged tree and verified runtime."""
import json
import os
import re
import subprocess
import sys


def api(repo, path):
    return json.loads(subprocess.check_output(["gh", "api", f"repos/{repo}/{path}"]))


def git(*args):
    return subprocess.check_output(["git", *args], text=True).strip()


def resolve(repo, commit, tree, parent):
    pulls = api(repo, f"commits/{commit}/pulls?per_page=100")
    merged = {pr["head"]["sha"]: pr["number"] for pr in pulls
              if pr.get("merged_at") and pr.get("merge_commit_sha") == commit
              and pr["base"]["ref"] == "main" and pr["base"]["repo"]["full_name"] == repo
              and (pr["head"].get("repo") or {}).get("full_name") == repo}
    for head in sorted(set(merged) | {commit}):
        response = api(repo, f"actions/workflows/ci.yml/runs?head_sha={head}&status=success&per_page=100")
        if response["total_count"] > len(response["workflow_runs"]):
            raise ValueError("CI run history is incomplete")
        for run in response["workflow_runs"]:
            if (run.get("path"), run.get("status"), run.get("conclusion"), run.get("head_sha"),
                    (run.get("head_repository") or {}).get("full_name")) != (".github/workflows/ci.yml", "completed", "success", head, repo):
                continue
            manual = run["event"] == "workflow_dispatch" and head == commit and run["head_branch"] == "main"
            pull = run["event"] == "pull_request" and head in merged
            if not (manual or pull):
                continue
            run_id, attempt = int(run["id"]), int(run["run_attempt"])
            jobs = api(repo, f"actions/runs/{run_id}/attempts/{attempt}/jobs?per_page=100")
            if jobs["total_count"] > len(jobs["jobs"]) or any(
                    [job["conclusion"] for job in jobs["jobs"] if job["name"] == name] != ["success"]
                    for name in ("agent_docs", "verify")):
                continue
            response = api(repo, f"actions/runs/{run_id}/artifacts?per_page=100")
            if response["total_count"] > len(response["artifacts"]):
                continue
            candidates = [artifact for artifact in response["artifacts"] if not artifact["expired"]
                          and re.fullmatch(r"ci-image-[0-9a-f]{40}-" + str(attempt), artifact["name"])]
            if len(candidates) != 1:
                continue
            tested = candidates[0]["name"].split("-")[2]
            if manual and tested != commit:
                continue
            if pull:
                snapshot = api(repo, f"git/commits/{tested}")
                if snapshot["tree"]["sha"] != tree or [p["sha"] for p in snapshot["parents"]] != [parent, head]:
                    continue
            return {"run_id": run_id, "run_attempt": attempt, "tested_commit": tested,
                    "tested_ref": f"refs/pull/{int(merged[head])}/merge" if pull else "refs/heads/main",
                    "image_artifact_id": int(candidates[0]["id"])}
    raise ValueError("No complete CI image matches the merged tree. Run full CI on main for this exact commit before releasing.")


def main():
    repo, commit = os.environ["GITHUB_REPOSITORY"], os.environ["GITHUB_SHA"]
    if os.environ["GITHUB_REF"] != "refs/heads/main" or git("rev-parse", "HEAD") != commit:
        raise ValueError("Release must use the checked-out main commit")
    candidate = resolve(repo, commit, git("rev-parse", "HEAD^{tree}"), git("rev-parse", "HEAD^"))
    with open(os.environ["GITHUB_OUTPUT"], "a") as output:
        for key, value in candidate.items():
            print(f"{key}={value}", file=output)
    print(f"CI run {candidate['run_id']} attempt {candidate['run_attempt']} verified merged commit {commit} via {candidate['tested_commit']}")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, TypeError, subprocess.SubprocessError) as error:
        sys.exit(f"Release admission failed: {error}")
