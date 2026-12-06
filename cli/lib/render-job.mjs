// The background render job of one video: is it running, and stop it.
// make writes outputs/<slug>/worker.pid when it starts the job.
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
};

/** { running, pid, progress } for outputs/<slug>/ */
export function renderJob(outDir) {
  const progFile = path.join(outDir, "progress.json");
  let progress = null;
  try {
    progress = JSON.parse(readFileSync(progFile, "utf8"));
  } catch {
    /* never started */
  }
  let pid = 0;
  try {
    pid = Number(readFileSync(path.join(outDir, "worker.pid"), "utf8")) || 0;
  } catch {
    /* older run without a pid file */
  }
  const fresh = progress?.status === "running" && Date.now() - Date.parse(progress.updatedAt) < 120000;
  const running = pid ? progress?.status === "running" && alive(pid) : fresh;
  return { running, pid, progress };
}

/** Stops the job and everything it started (browser, ffmpeg). Returns what it did, in one line. */
export function stopRender(outDir) {
  const { running, pid, progress } = renderJob(outDir);
  if (!running) return { stopped: false, line: "no render is running for this video" };
  if (!pid) return { stopped: false, line: "this render was started by an older version and can't be stopped from here - the user can close its window or wait for it" };
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
  else {
    try {
      process.kill(-pid, "SIGTERM"); // the job runs in its own process group
    } catch {
      try {
        process.kill(pid, "SIGTERM");
      } catch {
        /* already gone */
      }
    }
  }
  rmSync(path.join(outDir, "worker.pid"), { force: true });
  const now = new Date().toISOString();
  writeFileSync(path.join(outDir, "progress.json"), JSON.stringify({ ...progress, status: "cancelled", detail: "stopped before it finished", updatedAt: now }, null, 2));
  return { stopped: true, line: `stopped the render at ${progress?.percent ?? 0}%` };
}

