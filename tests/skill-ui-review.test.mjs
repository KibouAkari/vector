import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const workspace = source("../app/skills/skills-workspace.js");
const importer = source("../components/operations/skill-import.js");

function extract(text, start, end, names, values) {
  const body = text.slice(text.indexOf(start), text.indexOf(end));
  return Function(...names, `${body}; return ${start.split(" ")[2].split("(")[0]};`)(...values);
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

test("saved editor remains open until refresh settles; save failures keep the draft", async () => {
  for (const outcome of ["success", "refresh-failure", "save-failure"]) {
    const refresh = deferred();
    const events = [];
    const update = extract(workspace, "async function update(body)", "  const families",
      ["busy", "epoch", "endpoint", "setBusy", "setError", "setEditing", "fetch", "load"],
      [false, { current: 1 }, "/api/skills", x => events.push(["busy", x]),
        x => events.push(["error", x]), x => events.push(["editing", x]),
        async () => ({ ok: outcome !== "save-failure", json: async () => ({ error: "Save failed" }) }),
        () => refresh.promise]);
    const pending = update({});
    await new Promise(resolve => setImmediate(resolve));
    if (outcome !== "save-failure") {
      assert.equal(events.some(([name]) => name === "editing"), false);
      if (outcome === "refresh-failure") refresh.reject(Error("Refresh failed"));
      else refresh.resolve();
    }
    await pending;
    assert.equal(events.some(([name]) => name === "editing"), outcome !== "save-failure");
    if (outcome !== "save-failure") {
      assert.ok(events.findIndex(([name, value]) => name === "busy" && !value) <
        events.findIndex(([name]) => name === "editing"));
    }
    if (outcome !== "success") assert.ok(events.some(([name, value]) => name === "error" && value));
  }
  assert.match(workspace, /origin\?\.isConnected && !origin\.disabled \? origin : searchRef\.current/);
});

test("successful import reports refresh failure without allowing a duplicate import", async () => {
  for (const fail of [false, true]) {
    const refresh = deferred();
    const events = [];
    const run = extract(importer, "async function run(action)", "  return (",
      ["busy", "setBusy", "setError", "fetch", "url", "projectId", "preview", "accepted",
        "setPreview", "setUrl", "setAccepted", "setOpen", "onImported"],
      [false, x => events.push(["busy", x]), x => events.push(["error", x]),
        async () => ({ ok: true, json: async () => ({}) }), "https://example.test/skill", null,
        { source: { commit: "abc", sha256: "123" } }, true,
        x => events.push(["preview", x]), x => events.push(["url", x]),
        x => events.push(["accepted", x]), x => events.push(["open", x]), () => refresh.promise]);
    const pending = run("import");
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(events.find(([name]) => name === "preview"), ["preview", null]);
    assert.equal(events.some(([name]) => name === "open"), false);
    if (fail) refresh.reject(Error("offline")); else refresh.resolve();
    await pending;
    assert.equal(events.some(([name]) => name === "open"), !fail);
    assert.equal(events.some(([name, value]) => name === "error" && /imported.*refresh/i.test(value)), fail);
  }
});

test("unavailable selections stay explicitly removable without replacing versions", () => {
  const picker = source("../components/ui/chat-skills.js");
  assert.match(picker, /\(loaded \|\| error\)/);
  assert.match(picker, /selected\.filter\(\(id\) => !skills\.some\(\(skill\) => skill\.id === id\)\)/);
  assert.match(picker, /onSelection\(selected\.filter\(\(item\) => item !== id\)\)/);
  assert.match(picker, /Unavailable skill.*uncheck to remove/);
  assert.match(picker, /disabled=\{disabled\}/);
});
