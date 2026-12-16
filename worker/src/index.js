// Nook 실시간 서버 (Cloudflare Workers + Durable Objects)
//
// Directory : 회원가입·로그인·프로필 (전체에 하나)
// Hub       : 사용자마다 하나. 친구 목록, 채팅 목록, 안 읽은 수를 실시간으로 앱에 보냄
// Room      : 채팅방마다 하나. 메시지 저장, 실시간 전송, 읽음 표시, 입력 중 표시
//
// 메시지는 Room의 메모리에서 바로 방에 있는 사람들에게 보내고,
// 채팅 목록 갱신(Hub 알림)은 그다음에 따로 처리해서 전송 속도를 늦추지 않아요.

import { DurableObject } from "cloudflare:workers";
import { generateVapid, importVapid, sendPush } from "./webpush.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS",
  "Access-Control-Allow-Headers": "Authorization,Content-Type",
  "Access-Control-Max-Age": "86400",
};

const ID_RE = /^[a-z0-9_]{3,20}$/;
const DM_RE = /^dm\.[a-z0-9_]{3,20}\.[a-z0-9_]{3,20}$/;
const MAX_TEXT = 4000;
const enc = new TextEncoder();

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS },
  });
const fail = (status, error) => json({ error }, status);

const b64url = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

const normId = (v) => String(v || "").trim().toLowerCase().replace(/^@/, "");

const dir = (env) => env.DIRECTORY.get(env.DIRECTORY.idFromName("main"));
const hub = (env, uid) => env.HUB.get(env.HUB.idFromName(uid));
const room = (env, rid) => env.ROOM.get(env.ROOM.idFromName(rid));

async function readBody(req) {
  try {
    return await req.json();
  } catch {
    return {};
  }
}

// ---------- 로그인 토큰 (서명된 토큰이라 매 요청마다 DB를 볼 필요가 없어요) ----------

let keyPromise = null;
function hmacKey(env) {
  if (!keyPromise) {
    keyPromise = (async () => {
      const secret = await dir(env).getSecret();
      return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    })().catch((e) => {
      keyPromise = null;
      throw e;
    });
  }
  return keyPromise;
}

async function sign(env, text) {
  const key = await hmacKey(env);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(text)));
}

async function makeToken(env, uid) {
  const exp = Date.now() + 1000 * 60 * 60 * 24 * 180; // 180일
  const body = `${uid}.${exp}`;
  return `${body}.${await sign(env, body)}`;
}

async function verifyToken(env, token) {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [uid, exp, sig] = parts;
  if (!ID_RE.test(uid) || !(Number(exp) > Date.now())) return null;
  const expect = await sign(env, `${uid}.${exp}`);
  if (expect.length !== sig.length) return null;
  let diff = 0;
  for (let i = 0; i < sig.length; i++) diff |= expect.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0 ? uid : null;
}

async function pbkdf2(password, salt) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: 100000 },
    key,
    256
  );
  return b64url(bits);
}

// ---------- 요청 처리 ----------

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    const url = new URL(req.url);
    const p = url.pathname;
    const m = req.method;

    try {
      if (p === "/") return json({ ok: true, name: "nook-api" });

      if (p === "/api/signup" && m === "POST") {
        const r = await dir(env).signup(await readBody(req));
        if (r.error) return fail(400, r.error);
        return json({ token: await makeToken(env, r.user.id), user: r.user });
      }

      if (p === "/api/login" && m === "POST") {
        const r = await dir(env).login(await readBody(req));
        if (r.error) return fail(401, r.error);
        return json({ token: await makeToken(env, r.user.id), user: r.user });
      }

      // 실시간 연결 (WebSocket)
      if (p === "/ws/hub" || p.startsWith("/ws/room/")) {
        if (req.headers.get("Upgrade") !== "websocket") return fail(426, "websocket required");
        const uid = await verifyToken(env, url.searchParams.get("token"));
        if (!uid) return new Response("unauthorized", { status: 401, headers: CORS });
        const fwd = new URL(req.url);
        fwd.searchParams.delete("token");
        fwd.searchParams.set("uid", uid);
        if (p === "/ws/hub") return hub(env, uid).fetch(new Request(fwd, req));
        const rid = decodeURIComponent(p.slice("/ws/room/".length));
        if (!DM_RE.test(rid)) return new Response("not found", { status: 404, headers: CORS });
        return room(env, rid).fetch(new Request(fwd, req));
      }

      const uid = await verifyToken(env, (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, ""));
      if (!uid) return fail(401, "다시 로그인해 주세요");

      if (p === "/api/me" && m === "GET") {
        const [user] = await dir(env).getUsers([uid]);
        return user ? json({ user }) : fail(401, "다시 로그인해 주세요");
      }

      if (p === "/api/me" && m === "PATCH") {
        const r = await dir(env).updateProfile(uid, await readBody(req));
        if (r.error) return fail(400, r.error);
        return json({ user: r.user });
      }

      if (p === "/api/friends" && m === "GET") {
        const ids = await hub(env, uid).friendIds();
        const users = await dir(env).getUsers(ids);
        const online = await Promise.all(users.map((u) => hub(env, u.id).isOnline().catch(() => false)));
        return json({ friends: users.map((u, i) => ({ ...u, online: online[i] })) });
      }

      if (p === "/api/friends" && m === "POST") {
        const fid = normId((await readBody(req)).id);
        if (!ID_RE.test(fid)) return fail(400, "아이디를 다시 확인해 주세요");
        if (fid === uid) return fail(400, "나 자신은 친구로 추가할 수 없어요");
        const [friend] = await dir(env).getUsers([fid]);
        if (!friend) return fail(404, "그 아이디를 쓰는 사람이 없어요");
        await hub(env, uid).addFriend(fid);
        const online = await hub(env, fid).isOnline().catch(() => false);
        return json({ friend: { ...friend, online } });
      }

      if (p === "/api/dm" && m === "POST") {
        const fid = normId((await readBody(req)).id);
        if (!ID_RE.test(fid) || fid === uid) return fail(400, "대화 상대를 다시 확인해 주세요");
        const users = await dir(env).getUsers([uid, fid]);
        const me = users.find((u) => u.id === uid);
        const them = users.find((u) => u.id === fid);
        if (!me || !them) return fail(404, "그 아이디를 쓰는 사람이 없어요");
        const rid = "dm." + [uid, fid].sort().join(".");
        await room(env, rid).setup({
          id: rid,
          kind: "dm",
          members: [me, them].map((u) => ({ id: u.id, name: u.name })),
        });
        await Promise.all([
          hub(env, uid).upsertChat({ roomId: rid, kind: "dm", title: them.name, peerId: them.id }),
          hub(env, fid).upsertChat({ roomId: rid, kind: "dm", title: me.name, peerId: me.id }),
        ]);
        return json({ roomId: rid, title: them.name, peerId: them.id });
      }

      // 푸시 알림
      if (p === "/api/push/key" && m === "GET") {
        const v = await dir(env).getVapid();
        return json({ publicKey: v.publicKey });
      }

      if (p === "/api/push/subscribe" && m === "POST") {
        const sub = cleanSub((await readBody(req)).subscription);
        if (!sub) return fail(400, "알림 구독 정보가 올바르지 않아요");
        await hub(env, uid).addSub(sub);
        return json({ ok: true });
      }

      if (p === "/api/push/unsubscribe" && m === "POST") {
        const endpoint = String((await readBody(req)).endpoint || "");
        if (endpoint) await hub(env, uid).removeSub(endpoint);
        return json({ ok: true });
      }

      if (p === "/api/push/test" && m === "POST") {
        const sent = await hub(env, uid).testPush();
        return json({ sent });
      }

      if (p === "/api/chats" && m === "GET") {
        return json({ chats: await hub(env, uid).listChats() });
      }

      return fail(404, "not found");
    } catch (e) {
      return fail(500, "서버 오류: " + ((e && e.message) || e));
    }
  },
};

function cleanSub(s) {
  if (!s || typeof s !== "object") return null;
  const endpoint = String(s.endpoint || "");
  const keys = s.keys || {};
  let u;
  try {
    u = new URL(endpoint);
  } catch {
    return null;
  }
  const local = u.hostname === "127.0.0.1" || u.hostname === "localhost";
  if (u.protocol !== "https:" && !(local && u.protocol === "http:")) return null;
  const p256dh = String(keys.p256dh || "");
  const auth = String(keys.auth || "");
  if (!/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,30}$/.test(auth)) return null;
  return { endpoint: endpoint.slice(0, 1000), p256dh, auth };
}

// ---------- Directory: 계정 ----------

export class Directory extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, status TEXT NOT NULL DEFAULT '',
        salt TEXT NOT NULL, hash TEXT NOT NULL, created INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
    `);
  }

  getSecret() {
    const row = this.sql.exec("SELECT v FROM kv WHERE k = 'secret'").toArray()[0];
    if (row) return row.v;
    const v = b64url(crypto.getRandomValues(new Uint8Array(32)));
    this.sql.exec("INSERT INTO kv (k, v) VALUES ('secret', ?)", v);
    return v;
  }

  async getVapid() {
    const row = this.sql.exec("SELECT v FROM kv WHERE k = 'vapid'").toArray()[0];
    if (row) return JSON.parse(row.v);
    const v = await generateVapid();
    this.sql.exec("INSERT OR IGNORE INTO kv (k, v) VALUES ('vapid', ?)", JSON.stringify(v));
    return JSON.parse(this.sql.exec("SELECT v FROM kv WHERE k = 'vapid'").one().v);
  }

  async signup(b) {
    const id = normId(b.id);
    const name = String(b.name || "").trim().slice(0, 20);
    const password = String(b.password || "");
    if (!ID_RE.test(id)) return { error: "아이디는 영문 소문자·숫자·_ 로 3~20자예요" };
    if (!name) return { error: "이름을 입력해 주세요" };
    if (password.length < 6) return { error: "비밀번호는 6자 이상이어야 해요" };
    if (this.sql.exec("SELECT 1 FROM users WHERE id = ?", id).toArray().length) {
      return { error: "이미 쓰고 있는 아이디예요" };
    }
    const salt = b64url(crypto.getRandomValues(new Uint8Array(16)));
    const hash = await pbkdf2(password, salt);
    try {
      this.sql.exec(
        "INSERT INTO users (id, name, salt, hash, created) VALUES (?, ?, ?, ?, ?)",
        id, name, salt, hash, Date.now()
      );
    } catch {
      return { error: "이미 쓰고 있는 아이디예요" };
    }
    return { user: { id, name, status: "" } };
  }

  async login(b) {
    const id = normId(b.id);
    const row = this.sql.exec("SELECT * FROM users WHERE id = ?", id).toArray()[0];
    const bad = { error: "아이디 또는 비밀번호가 맞지 않아요" };
    if (!row) return bad;
    if ((await pbkdf2(String(b.password || ""), row.salt)) !== row.hash) return bad;
    return { user: { id: row.id, name: row.name, status: row.status } };
  }

  getUsers(ids) {
    const list = [...new Set((ids || []).filter((x) => ID_RE.test(x)))];
    const out = [];
    for (let i = 0; i < list.length; i += 90) {
      const chunk = list.slice(i, i + 90);
      const rows = this.sql
        .exec(`SELECT id, name, status FROM users WHERE id IN (${chunk.map(() => "?").join(",")})`, ...chunk)
        .toArray();
      for (const r of rows) out.push({ id: r.id, name: r.name, status: r.status });
    }
    return out;
  }

  updateProfile(uid, b) {
    const row = this.sql.exec("SELECT * FROM users WHERE id = ?", uid).toArray()[0];
    if (!row) return { error: "계정을 찾을 수 없어요" };
    const name = b.name == null ? row.name : String(b.name).trim().slice(0, 20);
    const status = b.status == null ? row.status : String(b.status).trim().slice(0, 60);
    if (!name) return { error: "이름을 입력해 주세요" };
    this.sql.exec("UPDATE users SET name = ?, status = ? WHERE id = ?", name, status, uid);
    return { user: { id: uid, name, status } };
  }
}

// ---------- Hub: 사용자별 친구·채팅 목록 ----------

function rowToChat(r) {
  return {
    roomId: r.room_id,
    kind: r.kind,
    title: r.title,
    peerId: r.peer_id,
    lastText: r.last_text,
    lastSender: r.last_sender,
    lastAt: r.last_at,
    lastSeq: r.last_seq,
    unread: Math.max(0, r.last_seq - r.read_seq),
  };
}

export class Hub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS chats (
        room_id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, peer_id TEXT,
        last_text TEXT NOT NULL DEFAULT '', last_sender TEXT NOT NULL DEFAULT '',
        last_at INTEGER NOT NULL DEFAULT 0, last_seq INTEGER NOT NULL DEFAULT 0,
        read_seq INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS friends (id TEXT PRIMARY KEY, added INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS push_subs (
        endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created INTEGER NOT NULL
      );
    `);
    this.env = env;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch() {
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ visible: true, at: Date.now() });
    server.send(JSON.stringify({ t: "chats", chats: this.listChats() }));
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, raw) {
    if (typeof raw !== "string") return;
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (m.t === "vis") ws.serializeAttachment({ visible: !!m.visible, at: Date.now() });
  }

  // 앱이 지금 화면에 떠 있는지 (떠 있으면 푸시 대신 앱 안에서 보여줘요)
  isActive() {
    const now = Date.now();
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() || {};
      const pong = this.ctx.getWebSocketAutoResponseTimestamp(ws);
      const last = Math.max(a.at || 0, pong ? pong.getTime() : 0);
      if (a.visible && now - last < 45000) return true;
    }
    return false;
  }

  addSub(sub) {
    this.sql.exec(
      "INSERT OR REPLACE INTO push_subs (endpoint, p256dh, auth, created) VALUES (?, ?, ?, ?)",
      sub.endpoint, sub.p256dh, sub.auth, Date.now()
    );
    return true;
  }

  removeSub(endpoint) {
    this.sql.exec("DELETE FROM push_subs WHERE endpoint = ?", endpoint);
    return true;
  }

  totalUnread() {
    const row = this.sql.exec("SELECT SUM(MAX(0, last_seq - read_seq)) AS n FROM chats").toArray()[0];
    return (row && row.n) || 0;
  }

  vapid() {
    if (!this.vapidP) {
      this.vapidP = dir(this.env).getVapid().then(importVapid);
      this.vapidP.catch(() => (this.vapidP = null));
    }
    return this.vapidP;
  }

  async pushAll(payload) {
    const subs = this.sql.exec("SELECT * FROM push_subs").toArray();
    if (!subs.length) return 0;
    const vapid = await this.vapid();
    const subject = this.env.PUSH_SUBJECT || "https://github.com/v5apps/nook";
    let sent = 0;
    await Promise.all(subs.map(async (s) => {
      try {
        const res = await sendPush(s, payload, vapid, subject);
        if (res.status === 404 || res.status === 410) this.removeSub(s.endpoint); // 더 이상 없는 기기
        else if (res.ok) sent++;
      } catch {}
    }));
    return sent;
  }

  testPush() {
    return this.pushAll({ title: "Nook", body: "알림이 잘 와요!", roomId: null, badge: this.totalUnread() });
  }

  webSocketClose(ws, code, reason) {
    try {
      ws.close(code, reason);
    } catch {}
  }

  webSocketError(ws) {
    try {
      ws.close(1011, "error");
    } catch {}
  }

  push(obj) {
    const s = JSON.stringify(obj);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(s);
      } catch {}
    }
  }

  isOnline() {
    return this.ctx.getWebSockets().length > 0;
  }

  friendIds() {
    return this.sql.exec("SELECT id FROM friends ORDER BY added").toArray().map((r) => r.id);
  }

  addFriend(id) {
    this.sql.exec("INSERT OR IGNORE INTO friends (id, added) VALUES (?, ?)", id, Date.now());
    this.push({ t: "friends" });
    return true;
  }

  listChats() {
    return this.sql.exec("SELECT * FROM chats ORDER BY last_at DESC").toArray().map(rowToChat);
  }

  upsertChat({ roomId, kind, title, peerId }) {
    this.sql.exec(
      `INSERT INTO chats (room_id, kind, title, peer_id) VALUES (?, ?, ?, ?)
       ON CONFLICT(room_id) DO UPDATE SET title = excluded.title`,
      roomId, kind, title, peerId || null
    );
    return true;
  }

  async roomEvent(e) {
    const cur = this.sql.exec("SELECT * FROM chats WHERE room_id = ?", e.roomId).toArray()[0];
    const r = cur
      ? { ...cur }
      : { room_id: e.roomId, kind: e.kind || "dm", title: e.title || "", peer_id: e.peerId || null,
          last_text: "", last_sender: "", last_at: 0, last_seq: 0, read_seq: 0 };
    if (e.title) r.title = e.title;
    if (e.peerId) r.peer_id = e.peerId;
    if (e.lastSeq && e.lastSeq >= r.last_seq) {
      r.last_seq = e.lastSeq;
      r.last_text = e.lastText || "";
      r.last_sender = e.lastSender || "";
      r.last_at = e.lastAt || Date.now();
    }
    const isNew = !!(e.lastSeq && e.lastSeq > (cur ? cur.last_seq : 0));
    if (e.readSeq != null && e.readSeq > r.read_seq) r.read_seq = e.readSeq;
    this.sql.exec(
      `INSERT OR REPLACE INTO chats (room_id, kind, title, peer_id, last_text, last_sender, last_at, last_seq, read_seq)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      r.room_id, r.kind, r.title, r.peer_id, r.last_text, r.last_sender, r.last_at, r.last_seq, r.read_seq
    );
    this.push({ t: "chat", chat: rowToChat(r) });
    // 새 메시지인데 앱을 보고 있지 않으면 푸시 알림
    if (e.notify && isNew && r.last_seq > r.read_seq && !this.isActive()) {
      await this.pushAll({
        title: r.kind === "dm" ? (e.lastSender || r.title) : r.title,
        body: r.kind === "dm" ? r.last_text : `${e.lastSender}: ${r.last_text}`,
        roomId: r.room_id,
        badge: this.totalUnread(),
      }).catch(() => {});
    }
    return true;
  }
}

// ---------- Room: 채팅방 ----------

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS members (id TEXT PRIMARY KEY, name TEXT NOT NULL, read_seq INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS messages (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, cid TEXT, sender TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'text', text TEXT NOT NULL, at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS messages_cid ON messages (cid);
    `);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  getMeta(k) {
    const row = this.sql.exec("SELECT v FROM meta WHERE k = ?", k).toArray()[0];
    return row ? row.v : null;
  }

  setMeta(k, v) {
    this.sql.exec("INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)", k, String(v));
  }

  setup({ id, kind, members }) {
    if (!this.getMeta("id")) {
      this.setMeta("id", id);
      this.setMeta("kind", kind);
    }
    for (const m of members) {
      this.sql.exec(
        "INSERT INTO members (id, name) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name",
        m.id, m.name
      );
    }
    return true;
  }

  members() {
    return this.sql.exec("SELECT id, name, read_seq FROM members").toArray()
      .map((r) => ({ id: r.id, name: r.name, readSeq: r.read_seq }));
  }

  lastSeq() {
    const row = this.sql.exec("SELECT MAX(seq) AS s FROM messages").toArray()[0];
    return (row && row.s) || 0;
  }

  messages(limit, before) {
    const rows = before
      ? this.sql.exec("SELECT * FROM messages WHERE seq < ? ORDER BY seq DESC LIMIT ?", before, limit).toArray()
      : this.sql.exec("SELECT * FROM messages ORDER BY seq DESC LIMIT ?", limit).toArray();
    return rows.reverse().map((r) => ({ seq: r.seq, cid: r.cid, sender: r.sender, kind: r.kind, text: r.text, at: r.at }));
  }

  present(except) {
    const ids = new Set();
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      const a = ws.deserializeAttachment();
      if (a && a.uid) ids.add(a.uid);
    }
    return [...ids];
  }

  broadcast(obj, except) {
    const s = JSON.stringify(obj);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      try {
        ws.send(s);
      } catch {}
    }
  }

  async fetch(req) {
    const uid = new URL(req.url).searchParams.get("uid");
    if (!uid || !this.sql.exec("SELECT 1 FROM members WHERE id = ?", uid).toArray().length) {
      return new Response("forbidden", { status: 403 });
    }
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [uid]);
    server.serializeAttachment({ uid });
    const members = this.members();
    server.send(JSON.stringify({
      t: "init",
      room: { id: this.getMeta("id"), kind: this.getMeta("kind") },
      members,
      messages: this.messages(60),
      present: this.present(),
    }));
    this.broadcast({ t: "presence", present: this.present() }, server);
    this.sendOnline(server, members).catch(() => {});
    return new Response(null, { status: 101, webSocket: client });
  }

  async sendOnline(ws, members) {
    const flags = await Promise.all(members.map((m) => hub(this.env, m.id).isOnline().catch(() => false)));
    const online = {};
    members.forEach((m, i) => (online[m.id] = flags[i]));
    ws.send(JSON.stringify({ t: "online", online }));
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== "string") return;
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    const a = ws.deserializeAttachment();
    const uid = a && a.uid;
    if (!uid) return;

    if (m.t === "send") {
      const text = String(m.text || "").slice(0, MAX_TEXT);
      if (!text.trim()) return;
      const cid = String(m.cid || "").slice(0, 64);
      if (cid) {
        // 연결이 끊겼다가 다시 보낸 메시지는 한 번만 저장
        const dup = this.sql.exec("SELECT * FROM messages WHERE cid = ? AND sender = ?", cid, uid).toArray()[0];
        if (dup) {
          ws.send(JSON.stringify({ t: "msg", m: { seq: dup.seq, cid: dup.cid, sender: dup.sender, kind: dup.kind, text: dup.text, at: dup.at } }));
          return;
        }
      }
      const at = Date.now();
      const { seq } = this.sql
        .exec("INSERT INTO messages (cid, sender, kind, text, at) VALUES (?, ?, 'text', ?, ?) RETURNING seq", cid, uid, text, at)
        .one();
      this.sql.exec("UPDATE members SET read_seq = ? WHERE id = ? AND read_seq < ?", seq, uid, seq);
      const msg = { seq, cid, sender: uid, kind: "text", text, at };
      // 1) 방에 있는 사람들에게 바로 전송
      this.broadcast({ t: "msg", m: msg });
      // 2) 채팅 목록 갱신은 그다음에
      this.notifyHubs(msg).catch(() => {});
      return;
    }

    if (m.t === "read") {
      const seq = Math.min(Math.floor(Number(m.seq) || 0), this.lastSeq());
      const row = this.sql.exec("SELECT read_seq FROM members WHERE id = ?", uid).toArray()[0];
      if (!row || seq <= row.read_seq) return;
      this.sql.exec("UPDATE members SET read_seq = ? WHERE id = ?", seq, uid);
      this.broadcast({ t: "read", uid, seq });
      hub(this.env, uid).roomEvent({ roomId: this.getMeta("id"), readSeq: seq }).catch(() => {});
      return;
    }

    if (m.t === "typing") {
      this.broadcast({ t: "typing", uid, on: !!m.on }, ws);
      return;
    }

    if (m.t === "history") {
      const before = Math.floor(Number(m.before) || 0);
      if (before > 0) ws.send(JSON.stringify({ t: "history", messages: this.messages(50, before) }));
    }
  }

  async notifyHubs(msg) {
    const members = this.members();
    const roomId = this.getMeta("id");
    const kind = this.getMeta("kind");
    const sender = members.find((x) => x.id === msg.sender);
    await Promise.all(members.map((mem) => {
      const other = members.find((x) => x.id !== mem.id);
      return hub(this.env, mem.id).roomEvent({
        roomId,
        kind,
        title: other ? other.name : "",
        peerId: other ? other.id : null,
        lastText: msg.text.slice(0, 120),
        lastSender: sender ? sender.name : "",
        lastAt: msg.at,
        lastSeq: msg.seq,
        readSeq: mem.id === msg.sender ? msg.seq : mem.readSeq,
        notify: mem.id !== msg.sender,
      }).catch(() => {});
    }));
  }

  webSocketClose(ws, code, reason) {
    const a = ws.deserializeAttachment();
    try {
      ws.close(code, reason);
    } catch {}
    if (a && a.uid) this.broadcast({ t: "typing", uid: a.uid, on: false }, ws);
    this.broadcast({ t: "presence", present: this.present(ws) }, ws);
  }

  webSocketError(ws) {
    this.webSocketClose(ws, 1011, "error");
  }
}
