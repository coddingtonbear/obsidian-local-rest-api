// Copy the built plugin into one or more local Obsidian vaults for manual testing.
//
// Vaults come from the OBSIDIAN_VAULTS environment variable: absolute vault paths
// separated by the platform's path delimiter (":" on macOS/Linux, ";" on Windows).
// Paths given on the command line are used instead, when there are any.
//
//   OBSIDIAN_VAULTS=~/vaults/dev:~/vaults/scratch npm run deploy
//   node scripts/deploy-local.mjs /path/to/vault
//
// `npm run dev` imports deployToVaults() and calls it after every rebuild, so with
// OBSIDIAN_VAULTS set, watch mode keeps those vaults current.
//
// Files are copied rather than symlinked: the Hot Reload community plugin watches
// the vault for changes, and editing a symlink's target is not a change inside the
// vault. An empty `.hotreload` marker is written alongside them so Hot Reload
// reloads this plugin when main.js changes. Only the files the plugin ships are
// touched; the vault's data.json (settings, API key, certificate) is left alone.

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// Obsidian only loads a plugin from a folder named after its manifest id.
const pluginId = JSON.parse(readFileSync(join(repoRoot, "manifest.json"), "utf8")).id;
const shippedFiles = ["main.js", "manifest.json", "styles.css"];

function expandHome(p) {
  return p === "~" || p.startsWith("~/") ? join(homedir(), p.slice(1)) : p;
}

export function vaultsFromEnv(env = process.env) {
  return (env.OBSIDIAN_VAULTS ?? "")
    .split(delimiter)
    .map((p) => p.trim())
    .filter(Boolean);
}

// Returns the number of vaults that failed, so callers can decide how loud to be.
export function deployToVaults(vaults) {
  let failures = 0;
  for (const raw of vaults) {
    const vault = resolve(expandHome(raw));
    try {
      if (!existsSync(join(vault, ".obsidian"))) {
        throw new Error("not an Obsidian vault (no .obsidian directory); open it in Obsidian once first");
      }
      const dest = join(vault, ".obsidian", "plugins", pluginId);
      mkdirSync(dest, { recursive: true });
      // A plugin folder that is a symlink back to this checkout already serves the
      // build output; copying onto it would copy each file onto itself.
      if (realpathSync(dest) === realpathSync(repoRoot)) {
        console.log(`[deploy] ${vault}: plugin folder links to this checkout; nothing to copy`);
        continue;
      }
      for (const file of shippedFiles) {
        const src = join(repoRoot, file);
        if (!existsSync(src) || !statSync(src).isFile()) {
          throw new Error(`${file} has not been built; run npm run build first`);
        }
        copyFileSync(src, join(dest, file));
      }
      writeFileSync(join(dest, ".hotreload"), "");
      console.log(`[deploy] ${vault}: updated ${dest}`);
    } catch (err) {
      failures++;
      console.error(`[deploy] ${vault}: ${err.message}`);
    }
  }
  return failures;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const vaults = args.length ? args : vaultsFromEnv();
  if (!vaults.length) {
    console.error(
      "No vaults to deploy to. Set OBSIDIAN_VAULTS (separated by \"" + delimiter + "\") " +
        "or pass vault paths as arguments.",
    );
    process.exit(1);
  }
  process.exit(deployToVaults(vaults) ? 1 : 0);
}
