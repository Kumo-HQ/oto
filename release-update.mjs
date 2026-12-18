// Run from the checkout after the two platform builds have been collected.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const version = process.env.VERSION;
if (
  !/^\d+\.\d+\.\d+$/.test(version ?? "") ||
  !process.env.TAURI_SIGNING_PRIVATE_KEY
)
  throw new Error("A release version and signing key are required");

function sign(file) {
  const path = resolve("installers", file);
  execFileSync(
    process.execPath,
    [
      resolve("node_modules/@tauri-apps/cli/tauri.js"),
      "signer",
      "sign",
      "--app-version",
      version,
      path,
    ],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  const signature = readFileSync(path + ".sig", "utf8").trim();
  return {
    signature,
    url: `https://github.com/Kumo-HQ/oto/releases/download/v${version}/${file}`,
  };
}

const mac = sign("Oto-macOS-universal.app.tar.gz");
const platforms = {
  "windows-x86_64": sign("Oto-Windows-x64.exe"),
  "darwin-aarch64": mac,
  "darwin-x86_64": mac,
};
writeFileSync(
  "installers/latest.json",
  JSON.stringify(
    {
      version,
      platforms,
      pub_date: new Date().toISOString(),
    },
    null,
    2,
  ) + "\n",
);
