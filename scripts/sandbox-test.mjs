// Tests the worker download on a clean Windows PC, in Windows Sandbox (Windows 10/11 Pro, turned on under "Turn Windows
// features on or off"; a restart after turning it on). Needs a dev server running this commit, signed in with the mock
// sign-in (as tests/api.test.mjs does); the sandbox pairs with that, never with a real site, since a pairing code
// replaces the workspace's worker token.
//   node scripts/sandbox-test.mjs --base http://127.0.0.1:5199 [--no-ai] [--port 8799] [--minutes 120] [--no-launch]
// It packs the worker (scripts/pack-worker.mjs, with site.txt http://localhost:<port>), serves the dev site to the
// sandbox on port <port>, starts the sandbox, which runs scripts/sandbox-test.ps1, hands it a pairing code when it
// asks, and at the end checks the dashboard sees the PC as connected. Results: %LOCALAPPDATA%\clipflow-sandbox-test
// (progress.txt, result.json, a log per setup run, worker.log). Exit 0 when every step passed.
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ZIP_PATH, packWorker } from "./pack-worker.mjs";

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf("--" + name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
const base = new URL(option("base", "http://127.0.0.1:5199"));
const port = Number(option("port", "8799"));
const noAI = args.includes("--no-ai");
const deadline = Date.now() + Number(option("minutes", "120")) * 60_000;
const dir = join(process.env.LOCALAPPDATA ?? process.env.TEMP ?? ".", "clipflow-sandbox-test");
const sandboxExe = join(process.env.windir ?? "C:\\Windows", "System32", "WindowsSandbox.exe");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const say = text => console.log(new Date().toTimeString().slice(0, 8) + " [host] " + text);

// --no-launch: everything but the sandbox, which is then run (or imitated) by hand.
const launch = !args.includes("--no-launch");
if (launch && !existsSync(sandboxExe)) { console.error("Windows Sandbox isn't on: turn it on in 'Turn Windows features on or off', then restart."); process.exit(1); }

// Signed in to the dev server with the mock sign-in.
const signin = await fetch(new URL("/signin-with-chatgpt?return_to=/", base), { redirect: "manual" }).catch(() => null);
if (!signin) { console.error("No dev server at " + base.origin + ". Start one (npm run dev) and pass --base."); process.exit(1); }
const cookie = signin.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
if (!cookie) { console.error("The dev server's mock sign-in set no cookie."); process.exit(1); }
const dashboard = async body => {
  const response = await fetch(new URL("/api/dashboard", base), body ? { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) } : { headers: { cookie } });
  return { status: response.status, body: await response.json().catch(() => null) };
};

// A clean folder for this run, shared with the sandbox as C:\clipflow-test.
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const packed = packWorker("http://localhost:" + port);
copyFileSync(ZIP_PATH, join(dir, "clipflow-worker.zip"));
copyFileSync(fileURLToPath(new URL("./sandbox-test.ps1", import.meta.url)), join(dir, "sandbox-test.ps1"));
// This PC's addresses, for the sandbox to try after its default gateway.
const hosts = Object.values(networkInterfaces()).flat().filter(a => a && a.family === "IPv4" && !a.internal).map(a => a.address);
writeFileSync(join(dir, "config.json"), JSON.stringify({ port, noAI, hosts }, null, 2));
say("packed the worker at " + packed.commit + " (" + packed.files + " files) into " + dir);

// The dev site, for the sandbox: every address on <port> forwarded to the dev server.
const proxy = createServer(socket => {
  const upstream = connect(Number(base.port || 80), base.hostname);
  socket.pipe(upstream).pipe(socket);
  const close = () => { socket.destroy(); upstream.destroy(); };
  socket.on("error", close); upstream.on("error", close);
});
await new Promise((resolve, reject) => proxy.once("error", reject).listen(port, "0.0.0.0", resolve));
say("serving " + base.origin + " to the sandbox on port " + port + " (" + hosts.join(", ") + ")");

const wsb = join(dir, "clipflow-test.wsb");
writeFileSync(wsb, `<Configuration>
  <MemoryInMB>8192</MemoryInMB>
  <Networking>Enable</Networking>
  <MappedFolders>
    <MappedFolder><HostFolder>${dir}</HostFolder><SandboxFolder>C:\\clipflow-test</SandboxFolder><ReadOnly>false</ReadOnly></MappedFolder>
  </MappedFolders>
  <LogonCommand>
    <Command>powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell -ArgumentList '-NoExit','-NoProfile','-ExecutionPolicy','Bypass','-File','C:\\clipflow-test\\sandbox-test.ps1'"</Command>
  </LogonCommand>
</Configuration>
`);
if (launch) {
  spawn(sandboxExe, [wsb], { detached: true, stdio: "ignore" }).unref();
  say("started Windows Sandbox; it runs the test by itself (the window shows its progress)");
} else say("not starting the sandbox (--no-launch): open " + wsb + " to run it");

// Follow the sandbox's progress, hand out pairing codes when asked, until it writes result.json.
let shown = 0, result = null;
const codesMade = new Set();
while (!result && Date.now() < deadline) {
  await sleep(2000);
  const progress = existsSync(join(dir, "progress.txt")) ? readFileSync(join(dir, "progress.txt"), "utf8").split(/\r?\n/).filter(Boolean) : [];
  for (const line of progress.slice(shown)) console.log(line.replace(/^(\S+) /, "$1 [sandbox] "));
  shown = progress.length;
  for (const n of [1, 2]) {
    if (codesMade.has(n) || !existsSync(join(dir, "want-code-" + n + ".txt"))) continue;
    codesMade.add(n);
    const made = await dashboard({ action: "pairCode", confirm: true });
    if (made.body?.pairCode) { writeFileSync(join(dir, "code-" + n + ".txt"), made.body.pairCode); say("made pairing code " + n); }
    else say("couldn't make a pairing code: HTTP " + made.status + " " + JSON.stringify(made.body));
  }
  if (existsSync(join(dir, "result.json"))) { await sleep(500); try { result = JSON.parse(readFileSync(join(dir, "result.json"), "utf8").replace(/^\uFEFF/, "")); } catch { /* still being written */ } }
}

// The site's side: the dashboard sees the sandbox's worker as connected.
let connected = false;
for (let i = 0; i < 30 && result && !connected; i++) { connected = !!(await dashboard()).body?.engine?.connected; if (!connected) await sleep(4000); }
proxy.close();
if (!result) { say("no result before the time limit; see " + dir); process.exit(1); }
const steps = [...[result.steps].flat(), { name: "Dashboard shows the PC connected", ok: connected, seconds: 0, detail: "" }];
console.log("\nResult");
for (const s of steps) console.log("  " + (s.ok ? "[ok]    " : "[FAILED]") + " " + s.name + (s.seconds ? " (" + Math.round(s.seconds / 6) / 10 + " min)" : "") + (s.detail ? ": " + s.detail : ""));
writeFileSync(join(dir, "host-result.json"), JSON.stringify({ commit: packed.commit, connected, steps }, null, 2));
say("logs in " + dir + ". Close the sandbox window when done (everything in it is discarded).");
process.exit(steps.every(s => s.ok) ? 0 : 1);
