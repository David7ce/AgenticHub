#!/usr/bin/env node
// hubctl.mjs — session helpers around the current harness: where things stand,
// what was done, how to pass the tree on, and Android installs.
import "../quiet-sqlite.mjs";
import { pathToFileURL } from "node:url";
import { runBrief } from "./commands/brief.mjs";
import { runWrap } from "./commands/wrap.mjs";
import { runHandoff } from "./commands/handoff.mjs";
import { runSearch } from "./commands/search.mjs";
import { runDevice } from "./commands/device.mjs";

const HELP = `usage: hubctl <command>

  brief [--project NAME] [--json]        uncommitted work and open projects
  wrap [--write --yes] [--mark] [--json] draft the JOURNAL entry of this session
  handoff [--cwd DIR] [--to NAME] [--from NAME] [--note TEXT]
                                         print a prompt for whoever takes over this tree
  search "text" [--since DATE] [--source runs|notes|git] [--limit N] [--json] [--rebuild]
  device <doctor|install|shot|logs>      put a build on a phone and check it came up
`;

export async function main(argv) {
  const [command, ...rest] = argv;
  if (command === "brief") return runBrief(rest);
  if (command === "wrap") return runWrap(rest);
  if (command === "handoff") return runHandoff(rest);
  if (command === "search") return runSearch(rest);
  if (command === "device") return runDevice(rest);
  process.stdout.write(HELP);
  if (command && !["help", "-h", "--help"].includes(command)) process.exitCode = 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`hubctl: ${error.message}\n`);
    process.exitCode = 1;
  });
}
