// deploy-on-ec2.sh（backend）が container を止める前に、古い ghost image を消し、ディスクの空きを見ること（2026-12-23）。
// 関数だけを取り出し、docker・aws・df を偽物にして動かす。 node --test scripts/test/deploy-on-ec2-guard.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const deploy = fs.readFileSync(path.resolve(here, "../../deploy-on-ec2.sh"), "utf8");
const backend = fs.readFileSync(path.resolve(here, "../deploy-backend.mjs"), "utf8");

function runGuard({images = [], inUse = [], gzBytes = 0, freeMb = 100000, call}) {
  const start = deploy.indexOf("KEEP_PREVIOUS_IMAGES=");
  const end = deploy.indexOf('prune_old_images "$IMAGE_NAME"\ncheck_disk_space');
  assert.ok(start > 0 && end > start, "guard block not found");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ghost-deploy-guard-"));
  try {
    const bin = path.join(dir, "bin");
    fs.mkdirSync(bin);
    const log = path.join(dir, "log");
    fs.writeFileSync(path.join(dir, "images.txt"), images.map(([tag, created]) => `${created}\t${tag}`).join("\n") + "\n");
    fs.writeFileSync(path.join(dir, "inuse.txt"), inUse.join("\n") + (inUse.length ? "\n" : ""));
    const sh = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/bin/bash\n${body}\n`, {mode: 0o755});
    sh("docker", [
      `echo "docker $*" >> ${log}`,
      'case "$1 $2" in',
      `  "ps -a") cat ${dir}/inuse.txt ;;`,
      `  "images "*) cat ${dir}/images.txt ;;`,
      '  "info "*) echo /var/lib/docker ;;',
      '  "image inspect") exit 1 ;;',
      "esac",
      "exit 0",
    ].join("\n"));
    sh("aws", `echo ${gzBytes}`);
    sh("df", `echo "Filesystem 1M-blocks Used Available Capacity Mounted"; echo "/dev/root 19000 1000 ${freeMb} 50% /"`);
    const script = [
      "set -o pipefail",
      "VERSION=r3; S3_BUCKET=b; S3_FOLDER=f; AWS_REGION=r; IMAGE_NAME=ghost; ARTIFACT_NAME=ghost",
      deploy.slice(start, end),
      call,
      'echo "[TEST] reached the end"',
    ].join("\n");
    const r = spawnSync("bash", ["-c", script], {encoding: "utf8", cwd: dir, env: {...process.env, PATH: `${bin}:${process.env.PATH}`}});
    const calls = fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "";
    return {...r, out: `${r.stdout}${r.stderr}`, removed: [...calls.matchAll(/^docker rmi (\S+)$/gm)].map((m) => m[1])};
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
}

const IMAGES = [
  ["r3", "2026-12-23 10:00:00 +0000 UTC"],
  ["r2", "2026-12-09 10:00:00 +0000 UTC"],
  ["r1", "2026-11-26 10:00:00 +0000 UTC"],
  ["r0", "2026-11-05 10:00:00 +0000 UTC"],
];

test("prune: 今の版と、動いている版を残し、ほかの古い ghost image を消す", () => {
  const r = runGuard({images: IMAGES, inUse: ["ghost:r2", "mysql:8"], call: "prune_old_images ghost"});
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(r.removed, ["ghost:r1", "ghost:r0"]);
});

test("prune: 動いている版が無ければ、前の版を 1 つ残す", () => {
  const r = runGuard({images: IMAGES, call: "prune_old_images ghost"});
  assert.deepEqual(r.removed, ["ghost:r1", "ghost:r0"]);
  assert.match(r.out, /keep previous image for rollback: ghost:r2/);
});

test("disk: 空きが足りなければ、何も止めずに中止する", () => {
  const r = runGuard({gzBytes: 500 * 1048576, freeMb: 2000, call: "check_disk_space"});
  assert.equal(r.status, 1);
  assert.match(r.out, /free 2000 MB < need 3024 MB\. Nothing was stopped/);
  assert.doesNotMatch(r.out, /reached the end/);
});

test("disk: 足りれば進む", () => {
  const r = runGuard({gzBytes: 500 * 1048576, freeMb: 5000, call: "check_disk_space"});
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /reached the end/);
});

test("順番: 古い image の掃除と空きの確認は、落とす前・container を止める前", () => {
  const guard = deploy.indexOf('prune_old_images "$IMAGE_NAME"\ncheck_disk_space');
  const download = deploy.indexOf("# --- download the image");
  const stop = deploy.indexOf('"${COMPOSE[@]}" stop "$SERVICE_NAME"');
  assert.ok(guard > 0 && download > guard && stop > download);
});

test("deploy-backend: 送る前に running と SSM の Online を見る", () => {
  const assertInstance = backend.slice(backend.indexOf("function assertInstance"), backend.indexOf("function accountGuard"));
  assert.match(assertInstance, /running ではない/);
  assert.match(assertInstance, /describe-instance-information/);
  assert.match(assertInstance, /ping !== "Online"/);
});
