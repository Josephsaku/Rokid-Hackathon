import { execFileSync } from "node:child_process";
import {
  access,
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const project = fileURLToPath(
  new URL("../examples/cube-planner/", import.meta.url),
);
const sdk = fileURLToPath(new URL("../src/", import.meta.url));
const output = path.resolve(process.argv[2] || "cube-planner.aix");
const stage = await mkdtemp(path.join(tmpdir(), "cube-planner-aix-"));
try {
  for (const entry of [
    "AGENTS.md",
    "app.js",
    "app.json",
    "lib",
    "pages",
    "package.json",
  ]) {
    await cp(path.join(project, entry), path.join(stage, entry), {
      recursive: true,
    });
  }
  await cp(sdk, path.join(stage, "lib/agora-aiui"), { recursive: true });
  await copyFile(
    new URL("../LICENSE", import.meta.url),
    path.join(stage, "lib/agora-aiui/LICENSE"),
  );
  const source = path.join(project, "configuration.js");
  const local = path.join(project, "configuration.local.js");
  const useLocal = await access(local).then(
    () => true,
    () => false,
  );
  const config = useLocal ? local : source;
  await copyFile(config, path.join(stage, "configuration.js"));
  if (!useLocal) {
    const manifest = path.join(stage, "app.json");
    const app = JSON.parse(await readFile(manifest, "utf8"));
    app.permissions = ["CAMERA"];
    await writeFile(manifest, JSON.stringify(app));
  }
  const identity = path.join(project, ".aix");
  await mkdir(identity, { recursive: true });
  await symlink(identity, path.join(stage, ".aix"), "junction");
  const cli = fileURLToPath(import.meta.resolve("@yodaos-pkg/aix-cli"));
  execFileSync(process.execPath, [cli, "pack", stage, "-o", output, "-O"], {
    stdio: "inherit",
  });
} finally {
  await rm(stage, { recursive: true, force: true });
}
