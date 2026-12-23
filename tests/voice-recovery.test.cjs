// SPDX-License-Identifier: GPL-3.0-or-later
// Exercise the real plugin in a fake renderer. No client connection or Discord credentials.
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");

const nested = path.resolve(__dirname, "../../../..");
const vencord = process.env.VENCORD_DIR
  ? path.resolve(process.env.VENCORD_DIR)
  : fs.existsSync(path.join(nested, "src/plugins/disableCallIdle/index.ts"))
    ? nested
    : path.resolve(__dirname, "../../Vencord");
const compiler = path.join(vencord, "node_modules", "typescript");
if (!fs.existsSync(compiler)) {
  throw new Error(
    "Install Vencord dependencies and run from the installed plugin, or set VENCORD_DIR to the Vencord source root.",
  );
}
const ts = require(compiler);
const filename = path.resolve(__dirname, "../index.ts");
const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

// Each run starts an isolated renderer with only the supplied persistent record.
const saved = { account: "local", server: "home", channel: "a", seen: 10000 };
async function run(previous, overrides = {}) {
  let now = overrides.now ?? 10000,
    tick,
    plugin;
  const s = {
    active: null,
    selected: null,
    state: "DISCONNECTED",
    last: null,
    account: "local",
    session: "here",
    other: null,
    remote: null,
    gateway: true,
    web: true,
    can: true,
    history: [],
    attemptTimes: [],
    logs: [],
    saved: previous,
    alerts: [],
    ...overrides,
  };
  const rooms = {
    a: { id: "a", guild_id: "home", type: 2 },
    b: { id: "b", guild_id: "home", type: 2 },
    stage: { id: "stage", guild_id: "home", type: 13 },
    dm: { id: "dm", type: 1 },
    group: { id: "group", type: 3 },
    away: { id: "away", guild_id: "other", type: 2 },
  };
  const modules = {
    "@api/DataStore": {
      get: async () => s.saved,
      set: async (_, record) => {
        s.saved = record;
      },
    },
    "@api/Settings": { definePluginSettings: () => ({ store: { serverId: "home" } }) },
    "@utils/Logger": {
      Logger: class {
        info(...msg) {
          s.logs.push(msg.join(" "));
        }
        warn(msg) {
          s.logs.push("warn " + msg);
        }
      },
    },
    "@utils/types": { __esModule: true, default: (x) => x, OptionType: { STRING: 1 } },
    "@webpack": {
      findStoreLazy: () => ({ isConnected: () => s.gateway }),
      findByPropsLazy: () => ({
        selectVoiceChannel(...args) {
          assert.equal(args.length, 1);
          const [id] = args;
          s.history.push(id);
          s.attemptTimes.push(now);
          s.select(id);
        },
      }),
    },
    "@webpack/common": {
      UserStore: { getCurrentUser: () => ({ id: s.account }) },
      AuthenticationStore: { getSessionId: () => s.session },
      SessionsStore: {
        getSessionById: (id) =>
          id === "phone" || id === "desktop" ? { clientInfo: { client: id } } : undefined,
      },
      ChannelStore: { getChannel: (id) => rooms[id] },
      RTCConnectionStore: {
        getChannelId: () => s.active,
        isConnected: () => s.state === "RTC_CONNECTED",
        getState: () => s.state,
        getLastSessionVoiceChannelId: () => s.last,
        getRemoteDisconnectVoiceChannelId: () => s.remote,
      },
      SelectedChannelStore: { getVoiceChannelId: () => s.selected },
      PermissionStore: { can: () => s.can },
      PermissionsBits: { VIEW_CHANNEL: 1, CONNECT: 2 },
      VoiceStateStore: { getVoiceStateForUser: () => s.other },
      showToast: (msg) => s.alerts.push(msg.text),
    },
  };
  const env = {
    exports: {},
    require: (k) => {
      assert.ok(k in modules, k);
      return modules[k];
    },
    setInterval: (fn, ms) => {
      assert.equal(ms, 2000, "The simulated clock expects two-second polls");
      tick = fn;
      return 1;
    },
    clearInterval: () => {
      tick = null;
    },
    queueMicrotask: (fn) => fn(),
    Date: { now: () => now },
    navigator: {
      get onLine() {
        return s.web;
      },
    },
  };
  vm.runInNewContext(code, env, { filename });
  plugin = env.exports.default;
  s.event = (name, event = {}) => plugin.flux[name](event);
  s.select = (id) => {
    const old = s.selected;
    s.selected = id;
    s.event("VOICE_CHANNEL_SELECT", { channelId: id, currentVoiceChannelId: old });
  };
  s.up = (id) => {
    s.active = s.selected = id;
    s.last = null;
    s.state = "RTC_CONNECTED";
    s.event("RTC_CONNECTION_STATE", { state: s.state, context: "default" });
  };
  s.lost = () => {
    s.active = s.selected = null;
    s.state = "DISCONNECTED";
  };
  s.advance = (seconds) => {
    for (let i = 0; i < seconds; i += 2) {
      now += 2000;
      tick?.();
    }
  };
  s.stop = () => plugin.stop();
  plugin.start();
  if (s.earlyHangup) s.select(null);
  await new Promise((resolve) => setImmediate(resolve));
  return s;
}

test("first restart adopts Discord's native recovery prompt and confirms reconnection", async () => {
  const s = await run(undefined, { selected: "a" });
  s.last = "a";
  s.select(null);
  s.advance(4);
  assert.deepEqual(s.history, []);
  s.advance(2);
  assert.deepEqual(s.history, ["a"]);
  s.up("a");
  s.advance(150);
  assert.equal(s.saved.channel, "a");
  assert.deepEqual(s.history, ["a"]);
  assert.ok(s.logs.some((x) => x.includes("confirmed")));
});

test("fresh renderer resumes the last confirmed server room without a prompt", async () => {
  const s = await run(null);
  s.select("b");
  s.up("b");
  s.advance(300);
  const next = await run(s.saved, { now: 320000 });
  next.advance(8);
  assert.deepEqual(next.history, ["b"]);
});

test("stale desktop voice entries do not block the matching reconnect banner", async () => {
  for (const sessionId of ["orphan", "desktop", null]) {
    const s = await run(saved, { last: "a", other: { channelId: "a", sessionId } });
    s.advance(8);
    assert.deepEqual(s.history, ["a"]);
  }
  for (const other of [
    { channelId: "b", sessionId: "orphan" },
    { channelId: "a", sessionId: "phone" },
  ]) {
    const s = await run(saved, { last: "a", other });
    s.advance(120);
    assert.deepEqual(s.history, []);
  }
});

test("gateway session replacement recovers when the old session has expired", async () => {
  const s = await run(saved, { other: { channelId: "a", sessionId: "orphan" } });
  s.advance(8);
  assert.deepEqual(s.history, ["a"]);
});

test("the restart dispatch may already have cleared the current selection", async () => {
  for (const prior of [saved, undefined]) {
    const s = await run(prior, { last: "a", other: { channelId: "a", sessionId: "orphan" } });
    s.event("VOICE_CHANNEL_SELECT", { channelId: null, currentVoiceChannelId: null });
    s.advance(8);
    assert.deepEqual(s.history, ["a"]);
    s.up("a");
    s.select(null);
    s.lost();
    s.advance(70);
    assert.equal(s.saved, null);
    assert.deepEqual(s.history, ["a"]);
  }
});

test("manual hangup during the launch prompt cannot be confused with automatic clearing", async () => {
  const s = await run(saved, { last: "a", selected: "a" });
  s.select(null);
  s.select("a");
  s.select(null);
  s.advance(60);
  assert.deepEqual(s.history, []);
  assert.equal(s.saved, null);
});

test("manual leave wins immediately, during loading and across restarts", async () => {
  const s = await run(saved);
  s.up("a");
  s.select(null);
  s.lost();
  s.advance(900);
  assert.deepEqual(s.history, []);
  assert.equal(s.saved, null);
  const restart = await run(s.saved, { last: "a" });
  restart.advance(70);
  const early = await run(saved, { earlyHangup: true });
  early.advance(90);
  assert.deepEqual(restart.history, []);
  assert.deepEqual(early.history, []);
});

test("manual disconnect cancels queued attempts early and after many retries", async () => {
  for (const elapsed of [8, 1800]) {
    const s = await run(saved);
    s.advance(elapsed);
    const count = s.history.length;
    if (elapsed === 8) assert.equal(count, 1);
    else assert.ok(count > 10);
    s.select(null);
    s.advance(600);
    assert.deepEqual(s.history, Array(count).fill("a"));
    assert.equal(s.saved, null);
  }
});

test("wait through outage, allow native resume, reconnect when needed", async () => {
  const s = await run(saved);
  s.up("a");
  s.event("CONNECTION_INTERRUPTED");
  s.lost();
  s.advance(600);
  assert.deepEqual(s.history, []);
  s.event("CONNECTION_RESUMED");
  s.advance(4);
  s.up("a");
  s.advance(500);
  assert.deepEqual(s.history, []);
  s.event("CONNECTION_CLOSED");
  s.lost();
  s.web = false;
  s.advance(600);
  s.event("CONNECTION_OPEN");
  s.gateway = false;
  s.web = true;
  s.advance(120);
  assert.deepEqual(s.history, []);
  s.gateway = true;
  s.advance(18);
  assert.deepEqual(s.history, ["a"]);
});

test("a two-day outage preserves the active call without spending any retries", async () => {
  const s = await run(saved);
  s.up("a");
  s.event("CONNECTION_INTERRUPTED");
  s.lost();
  s.web = false;
  s.advance(48 * 3600);
  assert.deepEqual(s.history, []);
  assert.equal(s.saved.channel, "a");
  s.web = true;
  s.event("CONNECTION_RESUMED");
  s.advance(18);
  assert.deepEqual(s.history, ["a"]);
  s.advance(16);
  assert.deepEqual(s.history, ["a", "a"]);
  s.up("a");
  s.advance(600);
  assert.deepEqual(s.history, ["a", "a"]);
});

test("a crash after two days offline preserves recovery through a restart while still offline", async () => {
  const s = await run(null);
  s.select("b");
  s.up("b");
  s.event("CONNECTION_CLOSED");
  s.lost();
  s.web = s.gateway = false;
  s.advance(48 * 3600);
  assert.deepEqual(s.history, []);
  // A crash skips plugin.stop(). Only the persisted record survives.
  const next = await run(s.saved, { now: 10000 + 48 * 3600 * 1000, web: false, gateway: false });
  next.advance(600);
  assert.deepEqual(next.history, []);
  next.web = next.gateway = true;
  next.event("CONNECTION_OPEN");
  next.advance(18);
  assert.deepEqual(next.history, ["b"]);
  next.up("b");
  next.advance(600);
  assert.deepEqual(next.history, ["b"]);
});

test("nonlocal loss retries beyond a day with backoff capped at two minutes until connected", async () => {
  const s = await run(saved);
  s.up("a");
  s.lost();
  s.advance(10);
  assert.deepEqual(s.history, []);
  s.advance(25 * 3600);
  const count = s.history.length;
  assert.ok(s.attemptTimes.at(-1) - s.attemptTimes[0] > 24 * 3600 * 1000);
  // The two-second poll rounds the initial 15-second delay up to 16 seconds.
  const gaps = s.attemptTimes.slice(1).map((time, i) => time - s.attemptTimes[i]);
  assert.deepEqual(gaps.slice(0, 3), [16000, 30000, 60000]);
  assert.ok(gaps.slice(3).every((gap) => gap === 120000));
  assert.equal(s.saved.channel, "a");
  assert.equal(s.alerts.length, 0);
  s.up("a");
  s.advance(600);
  assert.deepEqual(s.history, Array(count).fill("a"));
  assert.ok(s.logs.some((x) => x.includes("confirmed")));
});

test("does not interrupt a call, another device, or a join in progress", async () => {
  for (const v of [
    { remote: "a" },
    { selected: "b" },
    { active: "b", state: "RTC_CONNECTED" },
    { other: { channelId: "a", sessionId: "phone" } },
    { active: "a", state: "RTC_CONNECTING" },
  ]) {
    const s = await run(saved, v);
    s.advance(180);
    assert.deepEqual(s.history, []);
  }
});

test("server move follows the new channel, never moves the user back", async () => {
  const s = await run(saved);
  s.up("a");
  s.up("b");
  s.advance(40);
  assert.deepEqual(s.history, []);
  s.lost();
  s.advance(18);
  assert.deepEqual(s.history, ["b"]);
});

test("never dials DMs, stage, other server, unpermitted, stale or different account", async () => {
  for (const channel of ["stage", "dm", "group", "away", "missing"]) {
    const s = await run({ ...saved, channel });
    s.advance(180);
    assert.deepEqual(s.history, []);
  }
  for (const config of [
    { can: false },
    { account: "other" },
    { account: null },
    { session: null },
  ]) {
    const s = await run(saved, config);
    s.advance(180);
    assert.deepEqual(s.history, []);
  }
  const s = await run({ ...saved, seen: -90000000 });
  s.advance(90);
  assert.deepEqual(s.history, []);
});

test("logout, prompt dismiss, channel or server deletion and plugin stop clear intent", async () => {
  for (const [event, params] of [
    ["LOGOUT"],
    ["CLEAR_LAST_SESSION_VOICE_CHANNEL_ID"],
    ["CHANNEL_DELETE", { channel: { id: "a" } }],
    ["GUILD_DELETE", { guild: { id: "home" } }],
    ["stop"],
  ]) {
    const s = await run(saved);
    if (event === "stop") s.stop();
    else s.event(event, params);
    s.advance(120);
    assert.deepEqual(s.history, []);
    assert.equal(s.saved, null);
  }
});
