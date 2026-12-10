// Two workspaces on one site: B must not see or change anything of A's, through the dashboard, the clip routes or
// its own worker token. Runs against a local dev server with mock sign-in, like tests/api.test.mjs:
//   npm run dev -- --port 5199      (in another terminal)
//   node --test tests/isolation.test.mjs   (BASE_URL defaults to http://127.0.0.1:5199)
// A is the usual local user; B signs in with /signin-with-chatgpt?as=2 (build/sites-vite-plugin.ts).
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { defaultEdit, defaultStyle } from "../worker/edit.mjs";

const base = process.env.BASE_URL ?? "http://127.0.0.1:5199";
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

async function signIn(as) {
  const response = await fetch(base + "/signin-with-chatgpt?return_to=/" + (as ? "&as=" + as : ""), { redirect: "manual" });
  const cookie = response.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
  assert.ok(cookie, "mock sign-in should set a cookie");
  return cookie;
}
function workspace() {
  const w = {
    cookie: "", token: "",
    async dash(body) {
      const response = await fetch(base + "/api/dashboard", body ? { method: "POST", headers: { cookie: w.cookie, "content-type": "application/json" }, body: JSON.stringify(body) } : { headers: { cookie: w.cookie } });
      return { status: response.status, body: await response.json() };
    },
    get: (path, init = {}) => fetch(base + path, { ...init, headers: { cookie: w.cookie, ...init.headers } }),
    post: (path, body) => fetch(base + path, { method: "POST", headers: { cookie: w.cookie, "content-type": "application/json" }, body: JSON.stringify(body) }),
    worker: (path, init = {}) => fetch(base + path, { ...init, headers: { authorization: "Bearer " + w.token, "content-type": "application/json", ...init.headers } }),
  };
  return w;
}
// Refused: never a success, and never the other workspace's bytes.
async function refused(response, label) {
  const body = await response.text();
  assert.ok(response.status >= 400, label + ": expected a refusal, got " + response.status + " " + body.slice(0, 200));
  return body;
}

const A = workspace(), B = workspace();
const fileBytes = Buffer.alloc(4096, 9), source = Buffer.alloc(9000, 5);
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 2)]);
const words = [[6.2, 6.6, "Hello"], [6.7, 7.1, "chat!"]];
let streamerA, streamerB, clipA;

before(async () => {
  try { await fetch(base + "/api/dashboard"); } catch { throw new Error("No dev server at " + base + ". Start it with: npm run dev -- --port 5199"); }
  A.cookie = await signIn();
  B.cookie = await signIn(2);
  assert.notEqual(A.cookie, B.cookie);
  for (const [w, prefix] of [[A, "isoa"], [B, "isob"]]) {
    const name = prefix + Date.now().toString(36);
    const added = await w.dash({ action: "add", url: "https://twitch.tv/" + name });
    assert.equal(added.status, 200);
    w.streamerId = added.body.streamerId;
    const issued = await w.dash({ action: "token", confirm: true });
    assert.equal(issued.status, 200);
    w.token = issued.body.token;
    await w.dash({ action: "control", control: "paused" });
  }
  streamerA = A.streamerId; streamerB = B.streamerId;
  // A's clip: reported with an edit, transcript and source, its file uploaded and a thumbnail saved.
  clipA = { id: randomUUID(), streamerId: streamerA, createdAt: new Date().toISOString(), duration: 30, captions: true, sha: sha256(fileBytes), size: fileBytes.length,
    edit: defaultEdit(defaultStyle(), { trimStart: 6, trimEnd: 36 }), transcript: words,
    source: { width: 1920, height: 1080, duration: 42, sha: sha256(source), size: source.length } };
  assert.equal((await A.worker("/api/worker/clips", { method: "POST", body: JSON.stringify(clipA) })).status, 200);
  assert.equal((await A.worker("/api/worker/clips/" + clipA.id + "/file", { method: "PUT", headers: { "content-type": "video/mp4" }, body: fileBytes })).status, 200);
  assert.equal((await A.get("/api/clips/" + clipA.id + "/thumb?rev=0", { method: "POST", headers: { "content-type": "image/jpeg" }, body: jpeg })).status, 200);
});

after(async () => {
  if (A.cookie && clipA) await A.dash({ action: "deleteClip", id: clipA.id });
  if (A.cookie && streamerA) await A.dash({ action: "remove", id: streamerA });
  if (B.cookie && streamerB) await B.dash({ action: "remove", id: streamerB });
});

describe("two workspaces", () => {
  test("the two sign-ins are different workspaces", async () => {
    const a = (await A.dash()).body, b = (await B.dash()).body;
    assert.ok(a.streamers.some(s => s.id === streamerA));
    assert.ok(!b.streamers.some(s => s.id === streamerA), "B doesn't list A's channel");
    assert.ok(!a.streamers.some(s => s.id === streamerB), "A doesn't list B's channel");
    assert.ok(a.clips.some(c => c.id === clipA.id));
    assert.ok(!b.clips.some(c => c.id === clipA.id), "B doesn't list A's clip");
    assert.notEqual(A.token, B.token);
  });

  test("A can open its own clip (so the refusals below mean something)", async () => {
    assert.equal((await A.get("/api/clips/" + clipA.id + "/file")).status, 200);
    assert.equal((await A.get("/api/clips/" + clipA.id + "/edit")).status, 200);
    assert.equal((await A.get("/api/clips/" + clipA.id + "/thumb?v=0")).status, 200);
    // Saving an edit keeps the earlier one as a version, so A has one for B to look for.
    const opened = await (await A.get("/api/clips/" + clipA.id + "/edit")).json();
    assert.equal((await A.post("/api/clips/" + clipA.id + "/edit", { edit: { ...opened.edit, trim: { ...opened.edit.trim, end: opened.edit.trim.end - 1 } }, rev: opened.rev })).status, 200);
    const kept = (await (await A.get("/api/clips/" + clipA.id + "/versions")).json()).versions;
    assert.ok(kept.length > 0, "A has a saved version");
    A.versionRev = kept[0].rev;
  });

  test("B can't read A's clip through any clip route", async () => {
    for (const path of ["file", "file?download=1", "source", "thumb", "thumb?v=0", "edit", "subtitles", "versions?rev=" + A.versionRev]) {
      const body = await refused(await B.get("/api/clips/" + clipA.id + "/" + path), "GET " + path);
      assert.ok(!body.includes("Hello"), path + " leaked the transcript");
    }
    // The list answers with the signed-in workspace's versions of that id: none, for B.
    assert.deepEqual(await (await B.get("/api/clips/" + clipA.id + "/versions")).json(), { versions: [] });
  });

  test("B can't change A's clip", async () => {
    const before = await (await A.get("/api/clips/" + clipA.id + "/edit")).json();
    await refused(await B.post("/api/clips/" + clipA.id + "/edit", { edit: { ...before.edit, trim: { start: 1, end: 2 } }, rev: before.rev }), "POST edit");
    await refused(await B.post("/api/clips/" + clipA.id + "/caption", { action: "save", text: "from B" }), "POST caption");
    await refused(await B.post("/api/clips/" + clipA.id + "/transcribe", {}), "POST transcribe");
    await refused(await B.get("/api/clips/" + clipA.id + "/thumb?rev=0", { method: "POST", headers: { "content-type": "image/jpeg" }, body: jpeg }), "POST thumb");
    for (const body of [
      { action: "reviewClip", id: clipA.id, review: "rejected" },
      { action: "deleteClip", id: clipA.id },
      { action: "remove", id: streamerA },
      { action: "assign", streamerId: streamerA, accounts: [] },
      { action: "style", streamerId: streamerA, style: defaultStyle() },
    ]) assert.ok((await B.dash(body)).status >= 400, "dashboard " + body.action + " on A's data");
    const afterEdit = await (await A.get("/api/clips/" + clipA.id + "/edit")).json();
    assert.equal(afterEdit.rev, before.rev, "A's edit is unchanged");
    const row = (await A.dash()).body.clips.find(c => c.id === clipA.id);
    assert.ok(row, "A's clip is still there");
    assert.notEqual(row.review, "rejected");
    assert.notEqual(row.post_caption, "from B");
    assert.ok((await A.dash()).body.streamers.some(s => s.id === streamerA), "A's channel is still there");
  });

  test("B's worker token can't reach A's clip or channel", async () => {
    const config = await (await B.worker("/api/worker/config")).json();
    assert.ok(!JSON.stringify(config).includes(streamerA), "B's worker config doesn't carry A's channel");
    const report = { ...clipA, id: randomUUID() };
    await refused(await B.worker("/api/worker/clips", { method: "POST", body: JSON.stringify(report) }), "report a clip on A's channel");
    await refused(await B.worker("/api/worker/clips/" + clipA.id + "/file", { method: "PUT", headers: { "content-type": "video/mp4" }, body: fileBytes }), "upload A's clip");
    await refused(await B.worker("/api/worker/clips/" + clipA.id + "/source", { method: "PUT", headers: { "content-type": "video/mp4" }, body: source }), "upload A's source");
    await refused(await B.worker("/api/worker/clips/" + clipA.id + "/source"), "download A's source");
    await refused(await B.worker("/api/worker/clips/" + clipA.id + "/transcript", { method: "POST", body: JSON.stringify({ words }) }), "A's transcript");
    await refused(await B.worker("/api/worker/clips/" + clipA.id + "/render", { method: "PUT", headers: { "content-type": "video/mp4", "x-edit-rev": "0", "x-clip-sha256": sha256(fileBytes) }, body: fileBytes }), "render A's clip");
    assert.equal((await A.get("/api/clips/" + clipA.id + "/file")).status, 200, "A's file is still served");
  });
});
