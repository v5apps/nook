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
const ROOM_RE = /^(dm\.[a-z0-9_]{3,20}\.[a-z0-9_]{3,20}|[go]\.[A-Za-z0-9_-]{16})$/;
const OPEN_RE = /^o\.[A-Za-z0-9_-]{16}$/;
const FILE_RE = /^[A-Za-z0-9_-]{22}$/;
const FILE_URL_RE = /^https?:\/\/[^\s/]+\/f\/[A-Za-z0-9_-]{22}\/\S{0,300}$/;
const MAX_TEXT = 4000;
const MAX_FILE = 25 * 1024 * 1024; // 파일 하나 최대 25MB
const MAX_AVATAR = 2 * 1024 * 1024;
const MAX_COVER = 5 * 1024 * 1024;
const CHUNK = 1024 * 1024; // 1MB씩 나눠 저장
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
const files = (env, fid) => env.FILES.get(env.FILES.idFromName(fid));
const randomId = (bytes) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));

function cleanName(v) {
  let n = "";
  try { n = decodeURIComponent(String(v || "")); } catch { n = String(v || ""); }
  n = n.replace(/[\u0000-\u001f\u007f\/\\]/g, "").trim().slice(0, 120);
  return n || "file";
}

// 파일을 Durable Object에 그대로 흘려 넣기 (워커는 내용을 만지지 않아요)
async function storeUpload(env, req, { uid, rid, max, onlyImage }) {
  const len = Number(req.headers.get("content-length") || 0);
  if (len > max) return { error: `${Math.round(max / 1024 / 1024)}MB까지 보낼 수 있어요`, status: 413 };
  const mime = (req.headers.get("content-type") || "application/octet-stream").split(";")[0].trim().toLowerCase().slice(0, 100);
  if (onlyImage && !/^image\/(jpeg|png|webp|gif)$/.test(mime)) return { error: "사진 파일만 올릴 수 있어요", status: 400 };
  const name = cleanName(req.headers.get("x-file-name"));
  const fid = randomId(16);
  const res = await files(env, fid).fetch("https://files/put", {
    method: "POST",
    body: req.body,
    headers: { "x-name": encodeURIComponent(name), "x-mime": mime, "x-owner": uid, "x-room": rid || "", "x-max": String(max) },
  });
  const meta = await res.json().catch(() => ({}));
  if (!res.ok) return { error: meta.error || "올리지 못했어요", status: res.status };
  const origin = new URL(req.url).origin;
  return { file: { url: `${origin}/f/${fid}/${encodeURIComponent(name)}`, name, size: meta.size, mime } };
}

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

      // 파일 내려받기 (주소를 아는 사람만 볼 수 있는 긴 무작위 주소)
      if (p.startsWith("/f/") && (m === "GET" || m === "HEAD")) {
        const fid = p.split("/")[2] || "";
        if (!FILE_RE.test(fid)) return new Response("not found", { status: 404, headers: CORS });
        return files(env, fid).fetch(new Request("https://files/get", { method: m, headers: req.headers }));
      }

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
        if (!ROOM_RE.test(rid)) return new Response("not found", { status: 404, headers: CORS });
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

      if (p === "/api/me/avatar" && m === "POST") {
        const r = await storeUpload(env, req, { uid, rid: "", max: MAX_AVATAR, onlyImage: true });
        if (r.error) return fail(r.status, r.error);
        const u = await dir(env).updateProfile(uid, { avatar: r.file.url });
        if (u.error) return fail(400, u.error);
        return json({ user: u.user });
      }

      if (p === "/api/me/cover" && m === "POST") {
        const r = await storeUpload(env, req, { uid, rid: "", max: MAX_COVER, onlyImage: true });
        if (r.error) return fail(r.status, r.error);
        const u = await dir(env).updateProfile(uid, { cover: r.file.url });
        if (u.error) return fail(400, u.error);
        return json({ user: u.user });
      }

      if (p === "/api/users" && m === "GET") {
        const ids = (url.searchParams.get("ids") || "").split(",").map(normId).filter((x) => ID_RE.test(x)).slice(0, 100);
        return json({ users: await dir(env).getUsers(ids) });
      }

      if (p === "/api/files" && m === "POST") {
        const rid = url.searchParams.get("room") || "";
        if (!ROOM_RE.test(rid) || !(await room(env, rid).isMember(uid))) return fail(403, "이 대화방에 보낼 수 없어요");
        const r = await storeUpload(env, req, { uid, rid, max: MAX_FILE });
        if (r.error) return fail(r.status, r.error);
        return json(r.file);
      }

      // 그룹 채팅
      if (p === "/api/groups" && m === "POST") {
        const b = await readBody(req);
        const ids = [...new Set((b.ids || []).map(normId))].filter((x) => ID_RE.test(x) && x !== uid).slice(0, 49);
        if (!ids.length) return fail(400, "함께할 친구를 골라 주세요");
        const users = await dir(env).getUsers([uid, ...ids]);
        const me = users.find((u) => u.id === uid);
        const others = users.filter((u) => u.id !== uid);
        if (!me || !others.length) return fail(404, "친구를 찾을 수 없어요");
        const title = String(b.name || "").trim().slice(0, 30) || [me, ...others].slice(0, 4).map((u) => u.name).join(", ");
        const rid = "g." + randomId(12);
        await room(env, rid).setup({
          id: rid, kind: "group", title, by: { id: me.id, name: me.name },
          members: [me, ...others].map((u) => ({ id: u.id, name: u.name })),
        });
        return json({ roomId: rid, title });
      }

      if (p === "/api/groups/invite" && m === "POST") {
        const b = await readBody(req);
        const rid = String(b.roomId || "");
        if (!/^g\./.test(rid) || !ROOM_RE.test(rid) || !(await room(env, rid).isMember(uid))) return fail(403, "초대할 수 없는 대화방이에요");
        const ids = [...new Set((b.ids || []).map(normId))].filter((x) => ID_RE.test(x)).slice(0, 49);
        const users = await dir(env).getUsers([uid, ...ids]);
        const me = users.find((u) => u.id === uid);
        const add = users.filter((u) => u.id !== uid);
        if (!add.length) return fail(400, "초대할 친구를 골라 주세요");
        const added = await room(env, rid).addMembers({ id: me.id, name: me.name }, add.map((u) => ({ id: u.id, name: u.name })));
        return json({ added });
      }

      if (p === "/api/groups/leave" && m === "POST") {
        const rid = String((await readBody(req)).roomId || "");
        if (!/^g\./.test(rid) || !ROOM_RE.test(rid)) return fail(400, "나갈 수 없는 대화방이에요");
        const [me] = await dir(env).getUsers([uid]);
        await room(env, rid).removeMember({ id: uid, name: me ? me.name : uid });
        await hub(env, uid).removeChat(rid);
        return json({ ok: true });
      }

      // 오픈채팅
      if (p === "/api/open" && m === "GET") {
        return json({ rooms: await dir(env).openSearch(url.searchParams.get("q") || "") });
      }

      if (p === "/api/open" && m === "POST") {
        const b = await readBody(req);
        const title = String(b.name || "").trim().slice(0, 30);
        if (!title) return fail(400, "방 이름을 입력해 주세요");
        const [me] = await dir(env).getUsers([uid]);
        if (!me) return fail(401, "다시 로그인해 주세요");
        const rid = "o." + randomId(12);
        const r = room(env, rid);
        await r.setup({ id: rid, kind: "open", title, desc: String(b.desc || "").trim().slice(0, 120), by: { id: me.id, name: me.name }, members: [{ id: me.id, name: me.name }] });
        await dir(env).openSave(await r.openState());
        return json({ roomId: rid, title });
      }

      if (p.startsWith("/api/open/") && m === "POST") {
        const action = p.slice("/api/open/".length);
        const rid = url.searchParams.get("room") || "";
        const b = action === "cover" ? {} : await readBody(req);
        const roomId = rid || String(b.roomId || "");
        if (!OPEN_RE.test(roomId)) return fail(400, "오픈채팅방을 찾을 수 없어요");
        const r = room(env, roomId);
        const [me] = await dir(env).getUsers([uid]);
        if (!me) return fail(401, "다시 로그인해 주세요");
        let out;
        if (action === "join") out = await r.join({ id: me.id, name: me.name });
        else if (action === "leave") {
          out = await r.leaveOpen({ id: me.id, name: me.name });
          if (!out.error) await hub(env, uid).removeChat(roomId);
        } else if (action === "kick") {
          const target = normId(b.id);
          out = await r.kick(uid, target);
          if (!out.error) await hub(env, target).removeChat(roomId).catch(() => {});
        } else if (action === "update") out = await r.updateOpen(uid, { title: b.name, desc: b.desc, cover: b.cover });
        else if (action === "cover") {
          if (!(await r.isOwner(uid))) return fail(403, "방장만 바꿀 수 있어요");
          const up = await storeUpload(env, req, { uid, rid: roomId, max: MAX_COVER, onlyImage: true });
          if (up.error) return fail(up.status, up.error);
          out = await r.updateOpen(uid, { cover: up.file.url });
        } else return fail(404, "not found");
        if (out.error) return fail(403, out.error);
        await dir(env).openSave(out);
        return json({ roomId, room: out });
      }

      if (p === "/api/friends" && m === "GET") {
        const myHub = hub(env, uid);
        const [ids, reqs] = await Promise.all([myHub.friendIds(), myHub.requests()]);
        const users = await dir(env).getUsers([...ids, ...reqs.incoming, ...reqs.outgoing]);
        const pick = (list) => list.map((id) => users.find((u) => u.id === id)).filter(Boolean);
        const friends = pick(ids);
        const pres = await Promise.all(friends.map((u) => hub(env, u.id).presence().catch(() => ({ online: false, lastSeen: 0 }))));
        return json({
          friends: friends.map((u, i) => ({ ...u, online: pres[i].online, lastSeen: pres[i].lastSeen })),
          incoming: pick(reqs.incoming),
          outgoing: pick(reqs.outgoing),
        });
      }

      // 친구 요청 보내기 (서로 요청했으면 바로 친구)
      if (p === "/api/friends" && m === "POST") {
        const fid = normId((await readBody(req)).id);
        if (!ID_RE.test(fid)) return fail(400, "아이디를 다시 확인해 주세요");
        if (fid === uid) return fail(400, "나 자신은 친구로 추가할 수 없어요");
        const users = await dir(env).getUsers([uid, fid]);
        const me = users.find((u) => u.id === uid);
        const them = users.find((u) => u.id === fid);
        if (!them) return fail(404, "그 아이디를 쓰는 사람이 없어요");
        const myHub = hub(env, uid);
        if ((await myHub.friendIds()).includes(fid)) return json({ status: "friends", user: them });
        if (await myHub.hasRequestIn(fid)) {
          await makeFriends(env, me, them);
          return json({ status: "friends", user: them });
        }
        await myHub.addRequestOut(fid);
        await hub(env, fid).addRequestIn(me);
        return json({ status: "requested", user: them });
      }

      if (p === "/api/friends/accept" && m === "POST") {
        const fid = normId((await readBody(req)).id);
        if (!(await hub(env, uid).hasRequestIn(fid))) return fail(404, "받은 친구 요청이 없어요");
        const users = await dir(env).getUsers([uid, fid]);
        const me = users.find((u) => u.id === uid);
        const them = users.find((u) => u.id === fid);
        if (!me || !them) return fail(404, "그 아이디를 쓰는 사람이 없어요");
        await makeFriends(env, me, them);
        return json({ status: "friends", user: them });
      }

      if ((p === "/api/friends/decline" || p === "/api/friends/cancel") && m === "POST") {
        const fid = normId((await readBody(req)).id);
        if (!ID_RE.test(fid)) return fail(400, "아이디를 다시 확인해 주세요");
        if (p.endsWith("decline")) {
          await hub(env, uid).removeRequest("in", fid);
          await hub(env, fid).removeRequest("out", uid);
        } else {
          await hub(env, uid).removeRequest("out", fid);
          await hub(env, fid).removeRequest("in", uid);
        }
        return json({ ok: true });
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

async function makeFriends(env, me, them) {
  const a = hub(env, me.id), b = hub(env, them.id);
  await Promise.all([a.removeRequest("in", them.id), a.removeRequest("out", them.id), b.removeRequest("in", me.id), b.removeRequest("out", me.id)]);
  await Promise.all([a.addFriend(them.id), b.addFriend(me.id)]);
  await b.notifyAccepted(me);
}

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
    const cols = this.sql.exec("PRAGMA table_info(users)").toArray().map((c) => c.name);
    if (!cols.includes("avatar")) this.sql.exec("ALTER TABLE users ADD COLUMN avatar TEXT NOT NULL DEFAULT ''");
    if (!cols.includes("cover")) this.sql.exec("ALTER TABLE users ADD COLUMN cover TEXT NOT NULL DEFAULT ''");
    this.sql.exec(`CREATE TABLE IF NOT EXISTS open_rooms (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, desc TEXT NOT NULL DEFAULT '', owner TEXT NOT NULL,
      cover TEXT NOT NULL DEFAULT '', members INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL
    )`);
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
    return { user: { id, name, status: "", avatar: "", cover: "" } };
  }

  async login(b) {
    const id = normId(b.id);
    const row = this.sql.exec("SELECT * FROM users WHERE id = ?", id).toArray()[0];
    const bad = { error: "아이디 또는 비밀번호가 맞지 않아요" };
    if (!row) return bad;
    if ((await pbkdf2(String(b.password || ""), row.salt)) !== row.hash) return bad;
    return { user: { id: row.id, name: row.name, status: row.status, avatar: row.avatar || "", cover: row.cover || "" } };
  }

  openSave(r) {
    if (!r || !r.id) return true;
    if (!r.members) { this.sql.exec("DELETE FROM open_rooms WHERE id = ?", r.id); return true; }
    this.sql.exec(
      `INSERT INTO open_rooms (id, name, desc, owner, cover, members, created) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, desc = excluded.desc, owner = excluded.owner, cover = excluded.cover, members = excluded.members`,
      r.id, r.title || "", r.desc || "", r.owner || "", r.cover || "", r.members, Date.now()
    );
    return true;
  }

  openSearch(q) {
    q = String(q || "").trim().slice(0, 40);
    const rows = q
      ? this.sql.exec("SELECT * FROM open_rooms WHERE name LIKE ? ESCAPE '\\' OR desc LIKE ? ESCAPE '\\' ORDER BY members DESC, created DESC LIMIT 50",
          "%" + q.replace(/[\\%_]/g, (c) => "\\" + c) + "%", "%" + q.replace(/[\\%_]/g, (c) => "\\" + c) + "%").toArray()
      : this.sql.exec("SELECT * FROM open_rooms ORDER BY members DESC, created DESC LIMIT 30").toArray();
    return rows.map((r) => ({ id: r.id, title: r.name, desc: r.desc, owner: r.owner, cover: r.cover, members: r.members }));
  }

  getUsers(ids) {
    const list = [...new Set((ids || []).filter((x) => ID_RE.test(x)))];
    const out = [];
    for (let i = 0; i < list.length; i += 90) {
      const chunk = list.slice(i, i + 90);
      const rows = this.sql
        .exec(`SELECT id, name, status, avatar, cover, created FROM users WHERE id IN (${chunk.map(() => "?").join(",")})`, ...chunk)
        .toArray();
      for (const r of rows) out.push({ id: r.id, name: r.name, status: r.status, avatar: r.avatar || "", cover: r.cover || "", created: r.created || 0 });
    }
    return out;
  }

  updateProfile(uid, b) {
    const row = this.sql.exec("SELECT * FROM users WHERE id = ?", uid).toArray()[0];
    if (!row) return { error: "계정을 찾을 수 없어요" };
    const name = b.name == null ? row.name : String(b.name).trim().slice(0, 20);
    const status = b.status == null ? row.status : String(b.status).trim().slice(0, 60);
    let avatar = row.avatar || "";
    if (b.avatar != null) {
      const a = String(b.avatar);
      if (a && !FILE_URL_RE.test(a)) return { error: "프로필 사진 주소가 올바르지 않아요" };
      avatar = a;
    }
    let cover = row.cover || "";
    if (b.cover != null) {
      const c = String(b.cover);
      if (c && !FILE_URL_RE.test(c)) return { error: "배경 사진 주소가 올바르지 않아요" };
      cover = c;
    }
    if (!name) return { error: "이름을 입력해 주세요" };
    this.sql.exec("UPDATE users SET name = ?, status = ?, avatar = ?, cover = ? WHERE id = ?", name, status, avatar, cover, uid);
    return { user: { id: uid, name, status, avatar, cover } };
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
      CREATE TABLE IF NOT EXISTS requests (dir TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (dir, id));
      CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS push_subs (
        endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created INTEGER NOT NULL
      );
    `);
    this.env = env;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(req) {
    const uid = new URL(req.url).searchParams.get("uid");
    if (uid) this.sql.exec("INSERT OR REPLACE INTO kv (k, v) VALUES ('uid', ?)", uid);
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    // 화면에 띄워져 있다고 앱이 알려 줄 때까지는 미접속으로 봐요
    server.serializeAttachment({ visible: false, at: Date.now() });
    server.send(JSON.stringify({ t: "chats", chats: this.listChats() }));
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== "string") return;
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (m.t === "vis") {
      ws.serializeAttachment({ visible: !!m.visible, at: Date.now() });
      await this.updatePresence();
    }
  }

  // ----- 접속 상태: 앱을 화면에 띄워 보고 있을 때만 '접속 중' -----
  kv(k) {
    const row = this.sql.exec("SELECT v FROM kv WHERE k = ?", k).toArray()[0];
    return row ? row.v : null;
  }

  setKv(k, v) {
    this.sql.exec("INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)", k, String(v));
  }

  presence() {
    return { online: this.isActive(), lastSeen: Number(this.kv("last_seen") || 0) };
  }

  async updatePresence(except) {
    const now = this.isActive(except);
    const was = this.kv("online") === "1";
    if (now) {
      // 앱이 얼어붙어도 1분 안에 미접속으로 바뀌도록 다시 확인 예약
      await this.ctx.storage.setAlarm(Date.now() + 50000);
    }
    if (now === was) return;
    this.setKv("online", now ? "1" : "0");
    if (!now) this.setKv("last_seen", Date.now());
    await this.fanoutPresence(now);
  }

  async alarm() {
    await this.updatePresence();
  }

  async fanoutPresence(online) {
    const me = this.kv("uid");
    if (!me) return;
    const lastSeen = Number(this.kv("last_seen") || 0);
    const targets = new Set(this.friendIds());
    for (const r of this.sql.exec("SELECT peer_id FROM chats WHERE kind = 'dm' AND peer_id IS NOT NULL").toArray()) targets.add(r.peer_id);
    targets.delete(me);
    this.push({ t: "presence", id: me, online, lastSeen });
    await Promise.all([...targets].map((t) => hub(this.env, t).presenceEvent({ id: me, online, lastSeen }).catch(() => {})));
  }

  presenceEvent(e) {
    if (this.ctx.getWebSockets().length) this.push({ t: "presence", ...e });
    return true;
  }

  // 앱이 지금 화면에 떠 있는지 (떠 있으면 푸시 대신 앱 안에서 보여줘요)
  isActive(except) {
    const now = Date.now();
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except || ws.readyState > 1) continue; // 닫히는 중인 연결은 빼고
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

  async webSocketClose(ws, code, reason) {
    try {
      ws.close(code, reason);
    } catch {}
    await this.updatePresence(ws);
  }

  async webSocketError(ws) {
    try {
      ws.close(1011, "error");
    } catch {}
    await this.updatePresence(ws);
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
    return this.isActive();
  }

  friendIds() {
    return this.sql.exec("SELECT id FROM friends ORDER BY added").toArray().map((r) => r.id);
  }

  addFriend(id) {
    this.sql.exec("INSERT OR IGNORE INTO friends (id, added) VALUES (?, ?)", id, Date.now());
    this.push({ t: "friends" });
    return true;
  }

  // ----- 친구 요청 -----
  requests() {
    const rows = this.sql.exec("SELECT dir, id FROM requests ORDER BY at DESC").toArray();
    return { incoming: rows.filter((r) => r.dir === "in").map((r) => r.id), outgoing: rows.filter((r) => r.dir === "out").map((r) => r.id) };
  }

  hasRequestIn(id) {
    return this.sql.exec("SELECT 1 FROM requests WHERE dir = 'in' AND id = ?", id).toArray().length > 0;
  }

  addRequestOut(id) {
    this.sql.exec("INSERT OR REPLACE INTO requests (dir, id, at) VALUES ('out', ?, ?)", id, Date.now());
    this.push({ t: "friends" });
    return true;
  }

  async addRequestIn(from) {
    const had = this.hasRequestIn(from.id);
    this.sql.exec("INSERT OR REPLACE INTO requests (dir, id, at) VALUES ('in', ?, ?)", from.id, Date.now());
    this.push({ t: "friendRequest", from });
    if (!had && !this.isActive()) {
      await this.pushAll({ title: "친구 요청", body: `${from.name}님이 친구 요청을 보냈어요`, roomId: null, hash: "#/friends", tag: "req-" + from.id, badge: this.totalUnread() }).catch(() => {});
    }
    return true;
  }

  removeRequest(dir, id) {
    this.sql.exec("DELETE FROM requests WHERE dir = ? AND id = ?", dir, id);
    this.push({ t: "friends" });
    return true;
  }

  async notifyAccepted(by) {
    this.push({ t: "friendAccepted", user: by });
    if (!this.isActive()) {
      await this.pushAll({ title: "친구 수락", body: `${by.name}님과 친구가 됐어요`, roomId: null, hash: "#/friends", tag: "acc-" + by.id, badge: this.totalUnread() }).catch(() => {});
    }
    return true;
  }

  removeChat(roomId) {
    this.sql.exec("DELETE FROM chats WHERE room_id = ?", roomId);
    this.push({ t: "chatRemoved", roomId });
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

// ---------- Room: 채팅방 (1:1, 그룹) ----------

const MEDIA_KINDS = new Set(["image", "video", "file"]);

function cleanMedia(kind, m) {
  if (!m || typeof m !== "object") return null;
  const url = String(m.url || "");
  if (!FILE_URL_RE.test(url)) return null;
  const out = {
    url,
    name: cleanName(m.name),
    size: Math.max(0, Math.floor(Number(m.size) || 0)),
    mime: String(m.mime || "").slice(0, 100),
  };
  if (kind !== "file") {
    out.w = Math.max(0, Math.min(10000, Math.floor(Number(m.w) || 0)));
    out.h = Math.max(0, Math.min(10000, Math.floor(Number(m.h) || 0)));
  }
  return out;
}

function previewOf(msg) {
  if (msg.kind === "image") return "사진";
  if (msg.kind === "video") return "동영상";
  if (msg.kind === "file") {
    try { return "파일: " + JSON.parse(msg.text).name; } catch { return "파일"; }
  }
  return msg.text.slice(0, 120);
}

const rowToMsg = (r) => ({ seq: r.seq, cid: r.cid, sender: r.sender, kind: r.kind, text: r.text, at: r.at });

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
      CREATE TABLE IF NOT EXISTS reactions (seq INTEGER NOT NULL, uid TEXT NOT NULL, emoji TEXT NOT NULL, PRIMARY KEY (seq, uid));
      CREATE TABLE IF NOT EXISTS bans (id TEXT PRIMARY KEY);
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

  info() {
    const kind = this.getMeta("kind");
    const out = { id: this.getMeta("id"), kind, title: this.getMeta("title") || "" };
    if (kind === "open") {
      out.owner = this.getMeta("owner") || "";
      out.desc = this.getMeta("desc") || "";
      out.cover = this.getMeta("cover") || "";
    }
    return out;
  }

  async setup({ id, kind, title, members, by, desc }) {
    const fresh = !this.getMeta("id");
    if (fresh) {
      this.setMeta("id", id);
      this.setMeta("kind", kind);
      if (title) this.setMeta("title", title);
    }
    for (const m of members) {
      this.sql.exec(
        "INSERT INTO members (id, name) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name",
        m.id, m.name
      );
    }
    if (fresh && kind === "open" && by) {
      this.setMeta("owner", by.id);
      if (desc) this.setMeta("desc", desc);
    }
    if (fresh && kind === "group" && by) await this.system(`${by.name}님이 그룹을 만들었어요`, by.id);
    if (fresh && kind === "open" && by) await this.system(`${by.name}님이 오픈채팅방을 만들었어요`, by.id);
    return true;
  }

  // ---------- 오픈채팅 ----------
  openState() {
    return { ...this.info(), members: this.members().length };
  }

  async join(user) {
    if (this.getMeta("kind") !== "open") return { error: "들어갈 수 없는 대화방이에요" };
    if (this.sql.exec("SELECT 1 FROM bans WHERE id = ?", user.id).toArray().length) return { error: "방장이 내보낸 방이라 다시 들어갈 수 없어요" };
    if (this.isMember(user.id)) return { ok: true, ...this.openState() };
    if (this.members().length >= 300) return { error: "방이 꽉 찼어요 (최대 300명)" };
    this.sql.exec("INSERT INTO members (id, name, read_seq) VALUES (?, ?, ?)", user.id, user.name, this.lastSeq());
    this.broadcast({ t: "members", members: this.members() });
    await this.system(`${user.name}님이 들어왔어요`, user.id);
    return { ok: true, ...this.openState() };
  }

  async leaveOpen(user) {
    if (this.getMeta("kind") !== "open") return { error: "나갈 수 없는 대화방이에요" };
    await this.removeMember(user);
    const rest = this.sql.exec("SELECT id, name FROM members ORDER BY rowid").toArray();
    if (this.getMeta("owner") === user.id && rest.length) {
      this.setMeta("owner", rest[0].id);
      this.broadcast({ t: "meta", room: this.info() });
      await this.system(`${rest[0].name}님이 새 방장이 됐어요`, null);
    }
    return { ok: true, ...this.openState() };
  }

  async kick(byId, targetId) {
    if (this.getMeta("kind") !== "open" || this.getMeta("owner") !== byId) return { error: "방장만 내보낼 수 있어요" };
    if (targetId === byId) return { error: "나 자신은 내보낼 수 없어요" };
    const t = this.sql.exec("SELECT id, name FROM members WHERE id = ?", targetId).toArray()[0];
    if (!t) return { error: "이 방에 없는 사람이에요" };
    this.sql.exec("INSERT OR IGNORE INTO bans (id) VALUES (?)", targetId);
    this.sql.exec("DELETE FROM members WHERE id = ?", targetId);
    for (const ws of this.ctx.getWebSockets(targetId)) {
      try { ws.send(JSON.stringify({ t: "kicked" })); ws.close(4003, "kicked"); } catch {}
    }
    this.broadcast({ t: "members", members: this.members() });
    await this.system(`방장이 ${t.name}님을 내보냈어요`, byId);
    return { ok: true, ...this.openState() };
  }

  isOwner(uid) {
    return this.getMeta("kind") === "open" && this.getMeta("owner") === uid;
  }

  async updateOpen(byId, b) {
    if (!this.isOwner(byId)) return { error: "방장만 바꿀 수 있어요" };
    const before = this.info();
    if (b.title != null) {
      const t = String(b.title).trim().slice(0, 30);
      if (!t) return { error: "방 이름을 입력해 주세요" };
      this.setMeta("title", t);
    }
    if (b.desc != null) this.setMeta("desc", String(b.desc).trim().slice(0, 120));
    if (b.cover != null) {
      const c = String(b.cover);
      if (c && !FILE_URL_RE.test(c)) return { error: "배경 사진 주소가 올바르지 않아요" };
      this.setMeta("cover", c);
    }
    const now = this.info();
    this.broadcast({ t: "meta", room: now });
    if (now.title !== before.title) await this.system(`방 이름이 '${now.title}'(으)로 바뀌었어요`, byId);
    else if (now.cover !== before.cover) await this.system(now.cover ? "방장이 방 배경을 바꿨어요" : "방장이 방 배경을 지웠어요", byId);
    return { ok: true, ...this.openState() };
  }

  isMember(uid) {
    return this.sql.exec("SELECT 1 FROM members WHERE id = ?", uid).toArray().length > 0;
  }

  async addMembers(by, users) {
    const last = this.lastSeq();
    const added = [];
    for (const u of users) {
      if (this.isMember(u.id)) continue;
      this.sql.exec("INSERT INTO members (id, name, read_seq) VALUES (?, ?, ?)", u.id, u.name, last);
      added.push(u);
    }
    if (added.length) {
      this.broadcast({ t: "members", members: this.members() });
      await this.system(`${by.name}님이 ${added.map((u) => u.name).join(", ")}님을 초대했어요`, by.id);
    }
    return added.map((u) => u.id);
  }

  async removeMember(user) {
    if (!this.isMember(user.id)) return true;
    this.sql.exec("DELETE FROM members WHERE id = ?", user.id);
    for (const ws of this.ctx.getWebSockets(user.id)) {
      try { ws.close(4003, "left"); } catch {}
    }
    this.broadcast({ t: "members", members: this.members() });
    if (this.members().length) await this.system(`${user.name}님이 나갔어요`, null);
    return true;
  }

  // 알림 문구 ("○○님이 초대했어요" 같은 것)
  async system(text, actorId) {
    const at = Date.now();
    const { seq } = this.sql
      .exec("INSERT INTO messages (cid, sender, kind, text, at) VALUES ('', '', 'system', ?, ?) RETURNING seq", text, at)
      .one();
    if (actorId) this.sql.exec("UPDATE members SET read_seq = ? WHERE id = ? AND read_seq < ?", seq, actorId, seq);
    const msg = { seq, cid: "", sender: "", kind: "system", text, at };
    this.broadcast({ t: "msg", m: msg });
    await this.notifyHubs(msg, actorId).catch(() => {});
    return seq;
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
    const list = rows.reverse().map(rowToMsg);
    if (list.length) {
      // 반응(이모지)도 같이
      const rs = this.sql.exec("SELECT seq, uid, emoji FROM reactions WHERE seq BETWEEN ? AND ?", list[0].seq, list[list.length - 1].seq).toArray();
      const by = new Map(list.map((m) => [m.seq, m]));
      for (const r of rs) {
        const m = by.get(r.seq);
        if (m) (m.reactions || (m.reactions = {}))[r.uid] = r.emoji;
      }
    }
    return list;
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
    if (!uid || !this.isMember(uid)) return new Response("forbidden", { status: 403 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [uid]);
    server.serializeAttachment({ uid });
    const members = this.members();
    server.send(JSON.stringify({
      t: "init",
      room: this.info(),
      members,
      messages: this.messages(60),
      present: this.present(),
    }));
    this.broadcast({ t: "presence", present: this.present() }, server);
    this.sendOnline(server, members).catch(() => {});
    return new Response(null, { status: 101, webSocket: client });
  }

  async sendOnline(ws, members) {
    const pres = await Promise.all(members.map((m) => hub(this.env, m.id).presence().catch(() => ({ online: false, lastSeen: 0 }))));
    const online = {}, lastSeen = {};
    members.forEach((m, i) => { online[m.id] = pres[i].online; lastSeen[m.id] = pres[i].lastSeen; });
    ws.send(JSON.stringify({ t: "online", online, lastSeen }));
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
    if (!uid || !this.isMember(uid)) return;

    if (m.t === "send") {
      const kind = MEDIA_KINDS.has(m.kind) ? m.kind : "text";
      let text;
      if (kind === "text") {
        text = String(m.text || "").slice(0, MAX_TEXT);
        if (!text.trim()) return;
      } else {
        const media = cleanMedia(kind, m.meta);
        if (!media) return;
        text = JSON.stringify(media);
      }
      const cid = String(m.cid || "").slice(0, 64);
      if (cid) {
        // 연결이 끊겼다가 다시 보낸 메시지는 한 번만 저장
        const dup = this.sql.exec("SELECT * FROM messages WHERE cid = ? AND sender = ?", cid, uid).toArray()[0];
        if (dup) {
          ws.send(JSON.stringify({ t: "msg", m: rowToMsg(dup) }));
          return;
        }
      }
      const at = Date.now();
      const { seq } = this.sql
        .exec("INSERT INTO messages (cid, sender, kind, text, at) VALUES (?, ?, ?, ?, ?) RETURNING seq", cid, uid, kind, text, at)
        .one();
      this.sql.exec("UPDATE members SET read_seq = ? WHERE id = ? AND read_seq < ?", seq, uid, seq);
      const msg = { seq, cid, sender: uid, kind, text, at };
      // 1) 방에 있는 사람들에게 바로 전송
      this.broadcast({ t: "msg", m: msg });
      // 2) 채팅 목록 갱신·푸시는 그다음에
      this.notifyHubs(msg, uid).catch(() => {});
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
      return;
    }

    // 반응 남기기 (한 사람당 메시지 하나에 하나, 같은 걸 다시 누르면 지워져요)
    if (m.t === "react") {
      const seq = Math.floor(Number(m.seq) || 0);
      const row = this.sql.exec("SELECT kind FROM messages WHERE seq = ?", seq).toArray()[0];
      if (!row || row.kind === "system" || row.kind === "unsent") return;
      const emoji = m.emoji == null ? "" : String(m.emoji).slice(0, 16);
      if (emoji) this.sql.exec("INSERT OR REPLACE INTO reactions (seq, uid, emoji) VALUES (?, ?, ?)", seq, uid, emoji);
      else this.sql.exec("DELETE FROM reactions WHERE seq = ? AND uid = ?", seq, uid);
      this.broadcast({ t: "react", seq, uid, emoji: emoji || null });
      return;
    }

    // 보내기 취소 (내가 보낸 메시지만)
    if (m.t === "unsend") {
      const seq = Math.floor(Number(m.seq) || 0);
      const row = this.sql.exec("SELECT * FROM messages WHERE seq = ?", seq).toArray()[0];
      if (!row || row.sender !== uid || row.kind === "unsent") return;
      this.sql.exec("UPDATE messages SET kind = 'unsent', text = '' WHERE seq = ?", seq);
      this.sql.exec("DELETE FROM reactions WHERE seq = ?", seq);
      this.broadcast({ t: "unsent", seq });
      if (seq === this.lastSeq()) {
        const members = this.members();
        const { id: roomId, kind, title } = this.info();
        const sender = members.find((x) => x.id === uid);
        await Promise.all(members.map((mem) => {
          const other = kind === "dm" ? members.find((x) => x.id !== mem.id) : null;
          return hub(this.env, mem.id).roomEvent({
            roomId, kind, title: kind !== "dm" ? title : other ? other.name : "", peerId: other ? other.id : null,
            lastText: "메시지를 보내지 않았어요", lastSender: sender ? sender.name : "", lastAt: row.at, lastSeq: seq, notify: false,
          }).catch(() => {});
        }));
      }
    }
  }

  async notifyHubs(msg, actorId) {
    const members = this.members();
    const { id: roomId, kind, title } = this.info();
    const sender = members.find((x) => x.id === msg.sender);
    const text = previewOf(msg);
    await Promise.all(members.map((mem) => {
      const other = kind === "dm" ? members.find((x) => x.id !== mem.id) : null;
      return hub(this.env, mem.id).roomEvent({
        roomId,
        kind,
        title: kind !== "dm" ? title : other ? other.name : "",
        peerId: other ? other.id : null,
        lastText: text,
        lastSender: sender ? sender.name : "",
        lastAt: msg.at,
        lastSeq: msg.seq,
        readSeq: mem.id === actorId ? msg.seq : mem.readSeq,
        notify: msg.kind !== "system" && mem.id !== msg.sender,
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

// ---------- FileStore: 사진·파일 보관 (1MB씩 나눠서 저장) ----------

const INLINE_TYPES = /^(image\/(jpeg|png|gif|webp|avif)|video\/(mp4|webm|quicktime)|audio\/(mpeg|mp4|aac|ogg|webm))$/;

export class FileStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS chunks (i INTEGER PRIMARY KEY, data BLOB NOT NULL);
    `);
  }

  meta() {
    const row = this.sql.exec("SELECT v FROM meta WHERE k = 'file'").toArray()[0];
    return row ? JSON.parse(row.v) : null;
  }

  async fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === "/put" && req.method === "POST") return this.put(req);
    if (path === "/get") return this.get(req);
    return new Response("not found", { status: 404 });
  }

  async put(req) {
    if (this.meta()) return Response.json({ error: "이미 있는 파일이에요" }, { status: 409 });
    const max = Number(req.headers.get("x-max")) || MAX_FILE;
    if (!req.body) return Response.json({ error: "빈 파일이에요" }, { status: 400 });
    const reader = req.body.getReader();
    const buf = new Uint8Array(CHUNK);
    let fill = 0, index = 0, size = 0;
    const flush = () => {
      if (!fill) return;
      this.sql.exec("INSERT INTO chunks (i, data) VALUES (?, ?)", index++, buf.slice(0, fill).buffer);
      fill = 0;
    };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) {
        this.sql.exec("DELETE FROM chunks");
        try { await reader.cancel(); } catch {}
        return Response.json({ error: `${Math.round(max / 1024 / 1024)}MB까지 보낼 수 있어요` }, { status: 413 });
      }
      let off = 0;
      while (off < value.length) {
        const n = Math.min(CHUNK - fill, value.length - off);
        buf.set(value.subarray(off, off + n), fill);
        fill += n;
        off += n;
        if (fill === CHUNK) flush();
      }
    }
    flush();
    if (!size) return Response.json({ error: "빈 파일이에요" }, { status: 400 });
    const meta = {
      name: decodeURIComponent(req.headers.get("x-name") || "file"),
      mime: req.headers.get("x-mime") || "application/octet-stream",
      size,
      chunks: index,
      owner: req.headers.get("x-owner") || "",
      room: req.headers.get("x-room") || "",
      created: Date.now(),
    };
    this.sql.exec("INSERT INTO meta (k, v) VALUES ('file', ?)", JSON.stringify(meta));
    return Response.json(meta);
  }

  get(req) {
    const meta = this.meta();
    if (!meta) return new Response("not found", { status: 404, headers: CORS });
    const inline = INLINE_TYPES.test(meta.mime);
    const headers = {
      ...CORS,
      "Content-Type": inline ? meta.mime : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(meta.name)}`,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
      "Accept-Ranges": "bytes",
      "Access-Control-Expose-Headers": "Content-Length, Content-Range, Content-Disposition",
    };
    // 동영상은 부분 요청(Range)이 있어야 아이폰에서 재생돼요
    let start = 0, end = meta.size - 1, status = 200;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") || "");
    if (range && (range[1] || range[2])) {
      if (range[1]) {
        start = Number(range[1]);
        end = range[2] ? Math.min(Number(range[2]), meta.size - 1) : meta.size - 1;
      } else {
        start = Math.max(0, meta.size - Number(range[2]));
      }
      if (start > end || start >= meta.size) {
        return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${meta.size}` } });
      }
      status = 206;
      headers["Content-Range"] = `bytes ${start}-${end}/${meta.size}`;
    }
    headers["Content-Length"] = String(end - start + 1);
    if (req.method === "HEAD") return new Response(null, { status, headers });
    const sql = this.sql;
    let pos = start;
    const stream = new ReadableStream({
      pull(ctrl) {
        if (pos > end) return ctrl.close();
        const i = Math.floor(pos / CHUNK);
        const row = sql.exec("SELECT data FROM chunks WHERE i = ?", i).toArray()[0];
        if (!row) return ctrl.close();
        const chunk = new Uint8Array(row.data);
        const from = pos - i * CHUNK;
        const to = Math.min(chunk.length, end - i * CHUNK + 1);
        ctrl.enqueue(chunk.subarray(from, to));
        pos = i * CHUNK + to;
      },
    });
    return new Response(stream, { status, headers });
  }
}
