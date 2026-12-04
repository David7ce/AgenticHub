/**
 * `hubctl watch` — open a separate terminal window as a control room:
 * `hubctl live` on top and `hubctl tail --all` below. It launches no agent and
 * changes nothing; it only starts two read-only viewers.
 *
 *   hubctl watch            Windows Terminal window (falls back to two console windows)
 *   hubctl watch --herdr    the same layout as a Herdr workspace (tools/herdr-layout.mjs --watch)
 *   hubctl watch --dry-run  print the command instead of running it
 */
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";
import { HUB, HUBCTL_ENTRY } from "../common.mjs";

/** The wt.exe argument list: one new window, live on top, tail --all below. */
export function windowsTerminalArgs({ cwd = HUB, node = process.execPath, entry = HUBCTL_ENTRY } = {}) {
  return [
    "-w", "new",
    "new-tab", "--title", "AgentHub live", "-d", cwd, node, entry, "live",
    ";",
    "split-pane", "-H", "--size", "0.6", "--title", "AgentHub tail", "-d", cwd, node, entry, "tail", "--all",
  ];
}

function hasCommand(name) {
  const probe = spawnSync(process.platform === "win32" ? "where.exe" : "which", [name], { encoding: "utf8", windowsHide: true });
  return probe.status === 0;
}

export async function runWatch(argv) {
  const args = argv.slice(1);
  const dryRun = args.includes("--dry-run");

  if (args.includes("--herdr")) {
    const layout = join(HUB, "tools", "herdr-layout.mjs");
    const result = spawnSync(process.execPath, [layout, "--watch", ...(dryRun ? ["--dry-run"] : [])], { stdio: "inherit" });
    process.exitCode = result.status ?? 1;
    return;
  }

  if (process.platform !== "win32") {
    process.stderr.write("hubctl watch opens Windows Terminal; elsewhere run `hubctl live` and `hubctl tail --all` in two panes, or use --herdr\n");
    process.exitCode = 1;
    return;
  }

  if (hasCommand("wt.exe")) {
    const wtArgs = windowsTerminalArgs();
    if (dryRun) { process.stdout.write(`wt.exe ${wtArgs.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" ")}\n`); return; }
    spawn("wt.exe", wtArgs, { detached: true, stdio: "ignore", windowsHide: false }).unref();
    process.stdout.write("opened a Windows Terminal window: live on top, tail --all below\n");
    return;
  }

  // No Windows Terminal: two plain console windows.
  const open = (sub) => ["/c", "start", `"AgentHub ${sub[0]}"`, "/D", HUB, `"${process.execPath}"`, `"${HUBCTL_ENTRY}"`, ...sub];
  if (dryRun) { for (const sub of [["live"], ["tail", "--all"]]) process.stdout.write(`cmd.exe ${open(sub).join(" ")}\n`); return; }
  for (const sub of [["live"], ["tail", "--all"]]) {
    spawn("cmd.exe", open(sub), { detached: true, stdio: "ignore", windowsVerbatimArguments: true }).unref();
  }
  process.stdout.write("opened two console windows: live and tail --all\n");
}
