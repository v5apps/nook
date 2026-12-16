/* Nook — 실시간 메신저 앱 (의존성 없는 순수 자바스크립트) */
(() => {
  "use strict";

  // ---------- 기본 도구 ----------
  const $app = document.getElementById("app");
  const $toast = document.getElementById("toast");

  // 화면 확대·축소 막기 (핀치, 사파리 제스처, Ctrl+휠, Ctrl+/-)
  for (const t of ["gesturestart", "gesturechange", "gestureend"]) {
    document.addEventListener(t, (e) => e.preventDefault(), { passive: false });
  }
  document.addEventListener("touchmove", (e) => { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });
  window.addEventListener("wheel", (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
  window.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && ["+", "-", "=", "_", "0"].includes(e.key)) e.preventDefault();
  });
  const wideMQ = window.matchMedia("(min-width: 768px)");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  // 기기 화면 모서리 둥글기에 맞추기 (CSS가 이 값에서 바깥·안쪽 둥글기를 계산해요)
  function deviceRadius() {
    const ua = navigator.userAgent;
    const ios = /iP(hone|ad|od)/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const android = /Android/i.test(ua);
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    const short = Math.min(screen.width, screen.height);
    const long = Math.max(screen.width, screen.height);
    if (ios) {
      if (short >= 744) return 18;              // 아이패드
      if (long / short < 2) return 12;          // 홈 버튼 있는 아이폰 (SE)
      return short >= 428 ? 55 : 47;            // 페이스 ID 아이폰 (Plus·Pro Max는 더 둥글어요)
    }
    if (android || coarse) return short >= 600 ? 20 : 32; // 안드로이드 태블릿 / 폰
    return 14;                                  // PC 창 모서리
  }
  document.documentElement.style.setProperty("--r-device", deviceRadius() + "px");
  const LS = {
    get(k, d = null) { try { const v = localStorage.getItem("nook." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem("nook." + k, JSON.stringify(v)); } catch {} },
    del(k) { try { localStorage.removeItem("nook." + k); } catch {} },
  };

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v == null || v === false) continue;
        if (k === "class") el.className = v;
        else if (k === "style") el.style.cssText = v;
        else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === "svg") el.innerHTML = v; // 앱 안에 들어 있는 아이콘만
        else if (k in el && k !== "list" && typeof v !== "string") el[k] = v;
        else el.setAttribute(k, v === true ? "" : v);
      }
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }

  const ICONS = {
    compose: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    back: '<path d="M15 18l-6-6 6-6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    send: '<path d="M12 19V5M5 12l7-7 7 7"/>',
    addFriend: '<circle cx="10" cy="8" r="4"/><path d="M2.5 20c0-3.8 3.4-6 7.5-6 1.6 0 3 .3 4.2.9"/><path d="M19 14v6M16 17h6"/>',
    friends: '<circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-6 8-6s8 2 8 6"/>',
    friendsOn: '<circle cx="12" cy="8" r="4.5" fill="currentColor" stroke="none"/><path d="M3.5 21c0-4.6 3.8-7 8.5-7s8.5 2.4 8.5 7z" fill="currentColor" stroke="none"/>',
    chats: '<path d="M21 11.5a8.5 8.5 0 0 1-12.3 7.6L3.5 20.5l1.4-4.8A8.5 8.5 0 1 1 21 11.5z"/>',
    chatsOn: '<path d="M21 11.5a8.5 8.5 0 0 1-12.3 7.6L3.5 20.5l1.4-4.8A8.5 8.5 0 1 1 21 11.5z" fill="currentColor" stroke="none"/>',
    home: '<path d="M3.5 10.5L12 3.5l8.5 7V20a1 1 0 0 1-1 1h-5v-6h-5v6h-5a1 1 0 0 1-1-1z"/>',
    homeOn: '<path d="M3.5 10.5L12 3.5l8.5 7V20a1 1 0 0 1-1 1h-5v-6h-5v6h-5a1 1 0 0 1-1-1z" fill="currentColor"/>',
    open: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.5 3.9 5.5 3.9 9s-1.3 6.5-3.9 9c-2.6-2.5-3.9-5.5-3.9-9S9.4 5.5 12 3z"/>',
    openOn: '<circle cx="12" cy="12" r="9.5" fill="currentColor" stroke="none"/><path d="M3 12h18M12 3c2.6 2.5 3.9 5.5 3.9 9s-1.3 6.5-3.9 9c-2.6-2.5-3.9-5.5-3.9-9S9.4 5.5 12 3z" stroke="var(--glass-ink, #fff)"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    crown: '<path d="M4 18h16l1-10-5 4-4-6-4 6-5-4z"/>',
    text: '<path d="M5 6V5h14v1M12 5v14M9 19h6"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
    settings: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    group: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 19c0-3.3 2.9-5.5 6.5-5.5s6.5 2.2 6.5 5.5"/><circle cx="17" cy="9" r="2.8"/><path d="M16.5 13.6c2.8.2 5 2 5 4.9"/>',
    photo: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
    file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>',
    leave: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 16l-4-4 4-4M6 12h10"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    swipe: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/>',
    chev: '<path d="M9 6l6 6-6 6"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    select: '<circle cx="12" cy="12" r="9"/><path d="M8 12.2l2.8 2.8L16.5 9"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
    share: '<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    more: '<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
    sparkle: '<path d="M12 3l1.9 5.6L19.5 10.5l-5.6 1.9L12 18l-1.9-5.6L4.5 10.5l5.6-1.9z"/>',
    smile: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0"/><path d="M9 9.5h.01M15 9.5h.01"/>',
    retry: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>',
  };
  function icon(name, size = 22, stroke = 2) {
    return h("span", {
      class: "icon",
      "aria-hidden": "true",
      svg: `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`,
    });
  }

  const PALETTE = [
    ["#F5E3D8", "#8A3A17"], ["#DCEDE8", "#0F5E57"], ["#E3E6F6", "#2E3A8C"], ["#F2E5F3", "#7A2E7E"],
    ["#F4EDD3", "#6B5410"], ["#E2ECF5", "#274A6B"], ["#E9EFE0", "#3E5A1E"], ["#F6E1E1", "#8C2B2B"],
  ];
  function hashStr(s) { let x = 0; for (const c of String(s)) x = (x * 31 + c.codePointAt(0)) >>> 0; return x; }
  function avatar(user, size = 52, opts = {}) {
    const name = (user && user.name) || "?";
    const [bg, fg] = PALETTE[hashStr(user && user.id) % PALETTE.length];
    const src = user && user.avatar;
    const plain = () => (opts.me ? "" : `background:${bg};color:${fg};`);
    const el = h("span", {
      class: "avatar" + (opts.me ? " mine" : "") + (opts.me && !src ? " me" : "") + (src ? " photo" : ""),
      "aria-hidden": "true",
      style: `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.38)}px;` + (src ? "" : plain()),
    });
    const letter = () => el.prepend(document.createTextNode([...name][0]));
    if (src) {
      const img = h("img", { src, alt: "", loading: "lazy", decoding: "async", draggable: "false" });
      img.addEventListener("error", () => {
        img.remove();
        el.classList.remove("photo");
        if (opts.me) el.classList.add("me"); else el.style.cssText += plain();
        letter();
      }, { once: true });
      el.append(img);
    } else letter();
    if (opts.online) el.append(h("span", { class: "dot" }));
    return el;
  }

  function groupAvatar(size = 52) {
    return h("span", { class: "avatar group", "aria-hidden": "true", style: `width:${size}px;height:${size}px` }, icon("group", Math.round(size * 0.5), 1.8));
  }

  // 오픈채팅방 그림: 배경 사진이 있으면 그 사진, 없으면 지구본
  function openAvatar(cover, size = 52) {
    const el = h("span", { class: "avatar group open" + (cover ? " photo" : ""), "aria-hidden": "true", style: `width:${size}px;height:${size}px` });
    if (cover) {
      const img = h("img", { src: cover, alt: "", loading: "lazy", decoding: "async", draggable: "false" });
      img.addEventListener("error", () => { img.remove(); el.classList.remove("photo"); el.append(icon("open", Math.round(size * 0.5), 1.8)); }, { once: true });
      el.append(img);
    } else el.append(icon("open", Math.round(size * 0.5), 1.8));
    return el;
  }

  const isMulti = (kind) => kind === "group" || kind === "open";
  function roomCover(id) {
    const c = S.openInfo && S.openInfo[id];
    return c ? c.cover || "" : "";
  }

  let toastTimer;
  function toast(msg) {
    $toast.textContent = msg;
    $toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $toast.classList.remove("show"), 2400);
  }

  const pad = (n) => String(n).padStart(2, "0");
  function clock(ts) {
    const d = new Date(ts);
    const hr = d.getHours();
    return (hr < 12 ? "오전 " : "오후 ") + (hr % 12 || 12) + ":" + pad(d.getMinutes());
  }
  const DAYS = ["일", "월", "화", "수", "목", "금", "토"];
  function dayLabel(ts) {
    const d = new Date(ts);
    const now = new Date();
    const y = d.getFullYear() !== now.getFullYear() ? d.getFullYear() + "년 " : "";
    return `${y}${d.getMonth() + 1}월 ${d.getDate()}일 ${DAYS[d.getDay()]}요일`;
  }
  const dayKey = (ts) => { const d = new Date(ts); return d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate(); };
  function listTime(ts) {
    if (!ts) return "";
    const d = new Date(ts);
    const now = new Date();
    if (dayKey(ts) === dayKey(now)) return clock(ts);
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (dayKey(ts) === dayKey(y)) return "어제";
    if (now - d < 6 * 86400000) return DAYS[d.getDay()] + "요일";
    if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}월 ${d.getDate()}일`;
    return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`;
  }

  // 링크는 눌러서 열 수 있게
  const URL_RE = /(https?:\/\/[^\s<]+)/g;
  function richText(text) {
    const out = [];
    let last = 0;
    for (const m of text.matchAll(URL_RE)) {
      if (m.index > last) out.push(text.slice(last, m.index));
      out.push(h("a", { href: m[0], target: "_blank", rel: "noopener noreferrer" }, m[0]));
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  }

  // ---------- 상태 ----------
  const S = {
    openInfo: LS.get("openInfo", {}) || {},
    openCache: new Map(),
    api: ((window.NOOK_CONFIG && window.NOOK_CONFIG.apiBase) || LS.get("api", "") || "").replace(/\/+$/, ""),
    token: LS.get("token"),
    me: LS.get("me"),
    friends: LS.get("friends", []),
    chats: new Map((LS.get("chats", []) || []).map((c) => [c.roomId, c])),
    chatsLoaded: LS.get("chats", null) !== null,
    friendsLoaded: LS.get("friends", null) !== null,
    prevUnread: new Map(),
    users: new Map(Object.entries(LS.get("users", {}) || {})),
    requestsIn: LS.get("reqIn", []) || [],
    requestsOut: LS.get("reqOut", []) || [],
    shell: null,
    sideView: "chats",
    uiNav: 0,
    canGoBack: false,
    hub: null,
    room: null,
    view: null,
  };
  const fixedApi = !!(window.NOOK_CONFIG && window.NOOK_CONFIG.apiBase);

  async function api(path, opts = {}) {
    if (!S.api) throw new Error("서버 주소가 설정되지 않았어요");
    let res;
    try {
      res = await fetch(S.api + path, {
        method: opts.method || "GET",
        headers: { "Content-Type": "application/json", ...(S.token ? { Authorization: "Bearer " + S.token } : {}) },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
      });
    } catch {
      throw new Error("서버에 연결할 수 없어요. 인터넷이나 서버 주소를 확인해 주세요");
    }
    let data = {};
    try { data = await res.json(); } catch {}
    if (res.status === 401 && S.token && !path.startsWith("/api/login")) {
      logout();
      throw new Error(data.error || "다시 로그인해 주세요");
    }
    if (!res.ok) throw new Error(data.error || "오류가 났어요 (" + res.status + ")");
    return data;
  }

  const wsBase = () => S.api.replace(/^http/, "ws");

  // 끊기면 알아서 다시 붙는 실시간 연결
  class Live {
    constructor(url, onMessage, onState) {
      this.url = url;
      this.onMessage = onMessage;
      this.onState = onState || (() => {});
      this.tries = 0;
      this.closed = false;
      this.connect();
    }
    connect() {
      if (this.closed) return;
      let ws;
      try { ws = new WebSocket(this.url); } catch { return this.retry(); }
      this.ws = ws;
      ws.onopen = () => {
        this.tries = 0;
        this.onState(true);
        clearInterval(this.ping);
        this.ping = setInterval(() => { try { ws.send("ping"); } catch {} }, 20000);
      };
      ws.onmessage = (e) => {
        if (e.data === "pong") return;
        let d;
        try { d = JSON.parse(e.data); } catch { return; }
        this.onMessage(d);
      };
      ws.onclose = () => {
        clearInterval(this.ping);
        if (this.ws === ws) { this.onState(false); this.retry(); }
      };
      ws.onerror = () => { try { ws.close(); } catch {} };
    }
    retry() {
      if (this.closed) return;
      clearTimeout(this.timer);
      const wait = Math.min(8000, 400 * 2 ** this.tries++) + Math.random() * 300;
      this.timer = setTimeout(() => this.connect(), wait);
    }
    get open() { return this.ws && this.ws.readyState === 1; }
    send(obj) {
      if (!this.open) return false;
      try { this.ws.send(JSON.stringify(obj)); return true; } catch { return false; }
    }
    nudge() { if (!this.open && !this.closed) { this.tries = 0; clearTimeout(this.timer); this.connect(); } }
    close() {
      this.closed = true;
      clearTimeout(this.timer);
      clearInterval(this.ping);
      const ws = this.ws;
      this.ws = null;
      if (ws) try { ws.close(); } catch {}
    }
  }

  // ---------- 로그인 상태 ----------
  function saveSession(token, me) {
    S.token = token;
    S.me = me;
    LS.set("token", token);
    LS.set("me", me);
  }

  function logout() {
    pushLogout(S.token, S.api);
    if (S.hub) S.hub.close();
    if (S.room && S.room.live) S.room.live.close();
    S.hub = null;
    S.room = null;
    S.token = null;
    S.me = null;
    S.friends = [];
    S.chats = new Map();
    S.chatsLoaded = false;
    S.friendsLoaded = false;
    S.shell = null;
    S.users = new Map();
    S.requestsIn = [];
    S.requestsOut = [];
    for (const k of ["token", "me", "friends", "chats", "pushOn", "users", "reqIn", "reqOut", "seenReq"]) LS.del(k);
    location.hash = "";
    render();
  }

  // '접속 중'은 앱을 화면에 띄워 보고 있을 때만. 폰에서는 홈 화면·앱 전환 화면으로 가면(포커스를 잃으면) 바로 미접속.
  const touchDevice = window.matchMedia("(pointer: coarse)").matches;
  function currentVisible() {
    if (document.visibilityState !== "visible") return false;
    return touchDevice ? document.hasFocus() : true;
  }
  function sendVis() {
    if (S.hub) S.hub.send({ t: "vis", visible: currentVisible() });
  }

  function lastSeenText(ts) {
    if (!ts) return "";
    const sec = Math.max(0, (Date.now() - ts) / 1000);
    if (sec < 60) return "마지막 접속 방금 전";
    if (sec < 3600) return `마지막 접속 ${Math.floor(sec / 60)}분 전`;
    if (sec < 86400) return `마지막 접속 ${Math.floor(sec / 3600)}시간 전`;
    return `마지막 접속 ${Math.floor(sec / 86400)}일 전`;
  }

  function applyPresence(id, online, lastSeen) {
    const f = friendById(id);
    if (f) { f.online = online; if (lastSeen) f.lastSeen = lastSeen; LS.set("friends", S.friends); }
    const u = S.users.get(id);
    if (u) { u.online = online; if (lastSeen) u.lastSeen = lastSeen; }
    if (S.room) {
      S.room.online[id] = online;
      if (lastSeen) S.room.lastSeen[id] = lastSeen;
      updateHeader();
    }
    if (pfPage && pfPage.key === id && pfPage.refresh) pfPage.refresh();
    refreshLists();
  }

  function startHub() {
    if (S.hub || !S.token) return;
    S.hub = new Live(`${wsBase()}/ws/hub?token=${encodeURIComponent(S.token)}`, (d) => {
      if (d.t === "chats") {
        S.chatsLoaded = true;
        S.chats = new Map(d.chats.map((c) => [c.roomId, c]));
        ensureUsers(d.chats.map((c) => c.peerId));
        saveChats();
        refreshLists();
      } else if (d.t === "chat") {
        const prev = S.chats.get(d.chat.roomId);
        const fresh = d.chat.lastSeq > ((prev && prev.lastSeq) || 0) && d.chat.unread > ((prev && prev.unread) || 0);
        if (fresh && !(S.room && S.room.id === d.chat.roomId) && document.visibilityState === "visible") {
          toast(`${d.chat.title}: ${d.chat.lastText}`);
        }
        S.chats.set(d.chat.roomId, d.chat);
        saveChats();
        refreshLists();
      } else if (d.t === "chatRemoved") {
        S.chats.delete(d.roomId);
        saveChats();
        if (S.room && S.room.id === d.roomId) go("#/chats");
        refreshLists();
      } else if (d.t === "friends") {
        loadFriends();
      } else if (d.t === "presence") {
        if (S.me && d.id !== S.me.id) applyPresence(d.id, d.online, d.lastSeen);
      } else if (d.t === "friendRequest") {
        loadFriends();
      } else if (d.t === "friendAccepted") {
        toast(`${d.user.name}님과 친구가 됐어요`);
        loadFriends();
      }
    }, (open) => { if (open) sendVis(); });
  }

  // ---------- 푸시 알림 ----------
  const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

  function pushStatus() {
    if (isIOS && !standalone()) return "needs-install";
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
    if (Notification.permission === "denied") return "denied";
    if (Notification.permission === "granted" && LS.get("pushOn")) return "on";
    return "off";
  }

  function b64ToBytes(str) {
    let s = str.replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  }

  async function subscribePush() {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const { publicKey } = await api("/api/push/key");
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
    }
    await api("/api/push/subscribe", { method: "POST", body: { subscription: sub.toJSON() } });
  }

  async function enablePush() {
    const st = pushStatus();
    if (st === "needs-install") { installHelpSheet(); return false; }
    if (st === "unsupported") { toast("이 브라우저는 알림을 지원하지 않아요"); return false; }
    const perm = await Notification.requestPermission();
    if (perm !== "granted") {
      toast(perm === "denied" ? "알림이 막혀 있어요. 기기 설정에서 Nook 알림을 허용해 주세요" : "알림을 켜지 않았어요");
      return false;
    }
    try {
      await subscribePush();
      LS.set("pushOn", true);
      toast("알림을 켰어요");
      return true;
    } catch (e) {
      toast("알림을 켜지 못했어요: " + e.message);
      return false;
    }
  }

  function syncPush() {
    if (pushStatus() === "on") subscribePush().catch(() => {});
  }

  function pushLogout(token, base) {
    if (!token || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.getRegistration()
      .then((reg) => reg && reg.pushManager && reg.pushManager.getSubscription())
      .then((sub) => {
        if (!sub) return;
        fetch(base + "/api/push/unsubscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        }).catch(() => {});
        return sub.unsubscribe();
      })
      .catch(() => {});
  }

  function installHelpSheet() {
    openSheet(
      h("h2", null, "아이폰에서 알림 받기"),
      h("ol", { class: "steps" },
        h("li", null, "사파리로 Nook을 열어요"),
        h("li", null, "아래쪽 ", h("b", null, "공유 버튼"), "을 누르고 ", h("b", null, "홈 화면에 추가"), "를 골라요"),
        h("li", null, "홈 화면에 생긴 ", h("b", null, "Nook 아이콘"), "으로 앱을 열어요"),
        h("li", null, h("b", null, "설정 › 알림 켜기"), "를 누르고 허용해요")),
      h("p", { class: "hint" }, "아이폰은 홈 화면에 추가한 앱에서만 알림을 받을 수 있어요 (iOS 16.4 이상)."));
  }

  function pushBanner() {
    const st = pushStatus();
    if ((st !== "off" && st !== "needs-install") || LS.get("pushBannerHidden")) return null;
    const card = h("div", { class: "notice" },
      h("div", { class: "notice-text" },
        h("strong", null, "메시지 알림 받기"),
        st === "needs-install" ? "홈 화면에 추가하면 앱을 닫아도 알림이 와요" : "앱을 닫아도 새 메시지를 알려 줘요"),
      h("button", { class: "btn primary small", type: "button", onclick: async () => {
        if (st === "needs-install") return installHelpSheet();
        if (await enablePush()) card.remove();
      } }, st === "needs-install" ? "방법 보기" : "켜기"),
      h("button", { class: "icon-btn plain", type: "button", "aria-label": "알림 안내 닫기", onclick: () => { LS.set("pushBannerHidden", true); card.remove(); } }, icon("close", 18)));
    return card;
  }

  function pushCard(onChange) {
    const redraw = () => (onChange || render)();
    const st = pushStatus();
    const card = h("div", { class: "card" }, h("h2", null, "알림"));
    const line = (text) => h("p", { class: "hint", style: "margin:0" }, text);
    if (st === "on") {
      const test = h("button", { class: "btn secondary", type: "button", onclick: async () => {
        test.disabled = true;
        try {
          const { sent } = await api("/api/push/test", { method: "POST" });
          toast(sent ? "테스트 알림을 보냈어요" : "보낼 기기가 없어요. 알림을 다시 켜 주세요");
          if (!sent) { LS.del("pushOn"); redraw(); }
        } catch (e) { toast(e.message); }
        test.disabled = false;
      } }, "테스트 알림 보내기");
      card.append(line("켜져 있어요. 앱을 보고 있지 않을 때 새 메시지가 오면 알려 줘요."), test);
    } else if (st === "off") {
      card.append(line("앱을 닫아도 새 메시지를 알려 줘요."),
        h("button", { class: "btn primary", type: "button", onclick: async () => { if (await enablePush()) redraw(); } }, "알림 켜기"));
    } else if (st === "needs-install") {
      card.append(line("아이폰은 홈 화면에 추가한 Nook에서 알림을 켤 수 있어요."),
        h("button", { class: "btn secondary", type: "button", onclick: installHelpSheet }, "홈 화면에 추가하는 방법"));
    } else if (st === "denied") {
      card.append(line("알림이 막혀 있어요. 기기 설정 › 알림에서 Nook(또는 브라우저)을 허용해 주세요."));
    } else {
      card.append(line("이 브라우저는 알림을 지원하지 않아요. 크롬이나 사파리 최신 버전을 써 주세요."));
    }
    return card;
  }

  function saveChats() { LS.set("chats", [...S.chats.values()]); }

  async function loadFriends() {
    try {
      const { friends, incoming = [], outgoing = [] } = await api("/api/friends");
      S.friends = friends;
      S.friendsLoaded = true;
      S.requestsIn = incoming;
      S.requestsOut = outgoing;
      rememberUsers([...friends, ...incoming, ...outgoing]);
      LS.set("friends", friends);
      LS.set("reqIn", incoming);
      LS.set("reqOut", outgoing);
      refreshLists();
      showNewRequests();
    } catch (e) {
      if (S.token) console.warn(e);
    }
  }

  async function refreshMe() {
    try {
      const { user } = await api("/api/me");
      S.me = user;
      LS.set("me", user);
    } catch {}
  }

  // ---------- 화면 이동 ----------
  function route() {
    const hash = location.hash.replace(/^#\/?/, "");
    const [view, ...rest] = hash.split("/");
    if (view === "room" && rest.length) return { view: "room", id: decodeURIComponent(rest.join("/")) };
    if (view === "friends" || view === "open") return { view };
    if (view === "settings") return { view: "friends" };
    if (view === "me") return { view: "me" };
    if (view === "u" && rest[0]) return { view: "u", id: decodeURIComponent(rest[0]) };
    return { view: "chats" };
  }

  // 화면 뼈대: 왼쪽(목록) + 오른쪽(채팅방). 폰에서는 둘이 옆으로 밀리며 바뀌고, 넓은 화면에서는 나란히 보여요.
  function ensureShell() {
    if (S.shell && $app.contains(S.shell.root)) return S.shell;
    const side = h("aside", { class: "side" });
    const main = h("main", { class: "main" }, placeholder());
    const root = h("div", { class: "shell" }, side, main);
    $app.replaceChildren(root);
    S.shell = { root, side, main, sideView: null };
    return S.shell;
  }

  function placeholder() {
    return h("div", { class: "pane-empty" },
      h("img", { src: "icons/icon-192.png", alt: "" }),
      h("strong", null, "대화를 골라 주세요"),
      h("span", null, "왼쪽 목록에서 채팅방을 누르면 여기에 열려요"));
  }

  function render() {
    if (S.afterBack && isRootHash(location.hash)) {
      const t = S.afterBack;
      S.afterBack = null;
      if (location.hash !== t) { S.uiNav = Date.now(); location.replace(t); return; }
    }
    if (!S.token || !S.me) {
      leaveRoom();
      S.shell = null;
      S.view = "auth";
      $app.replaceChildren(authScreen());
      return;
    }
    startHub();
    const sh = ensureShell();
    const r = route();
    const pfView = r.view === "me" || r.view === "u";
    if (r.view !== "room" && !pfView) S.sideView = r.view;
    if (pfView && !S.sideView) S.sideView = "friends";
    S.view = r.view;
    // 앱 안에서 누른 이동이면 밀리는 애니메이션, 기기 제스처(밀어서 뒤로 가기)·뒤로 버튼이면 바로 바꿔요
    const byApp = Date.now() - S.uiNav < 800;
    S.uiNav = 0; // 한 번 쓰면 끝 (그다음 기기 제스처는 애니메이션 없이)
    const animate = byApp && !wideMQ.matches && !reduceMotion.matches;
    syncProfilePage(r.view === "me" ? "me" : r.view === "u" ? r.id : null, byApp, byApp && !reduceMotion.matches);
    if (pfView) { renderSide(); updateTitle(); return; }
    const wasInRoom = sh.root.classList.contains("in-room");
    if (r.view === "room") {
      if (!S.room || S.room.id !== r.id) enterRoom(r.id);
      if (!wasInRoom) {
        S.canGoBack = byApp; // 목록에서 들어왔으면 뒤로 버튼은 history.back()
        sh.root.classList.add("in-room");
        if (animate) slide(sh, true);
      }
    } else {
      sh.root.classList.remove("in-room");
      if (S.room) {
        leaveRoom();
        const old = sh.main.firstChild;
        const swap = () => { if (!S.room && sh.main.firstChild === old) sh.main.replaceChildren(placeholder()); };
        if (animate) { slide(sh, false); setTimeout(swap, 400); } else swap();
      }
    }
    renderSide();
    updateTitle();
  }

  const SLIDE = { duration: 380, easing: "cubic-bezier(0.32, 0.72, 0, 1)" };
  function slide(sh, entering) {
    sh.root.classList.add("animating");
    if (!entering) sh.root.classList.add("leaving");
    const main = sh.main.animate(
      entering ? [{ transform: "translateX(100%)" }, { transform: "translateX(0)" }] : [{ transform: "translateX(0)" }, { transform: "translateX(100%)" }], SLIDE);
    sh.side.animate(
      // 필터·투명도는 쓰지 않아요 (유리 흐림이 늦게 붙지 않게)
      entering ? [{ transform: "translateX(0)" }, { transform: "translateX(-26%)" }]
               : [{ transform: "translateX(-26%)" }, { transform: "translateX(0)" }], SLIDE);
    main.finished.catch(() => {}).then(() => sh.root.classList.remove("animating", "leaving"));
  }

  // 앱 안에서 하는 화면 이동 (애니메이션 표시용)
  // 목록 탭(홈·채팅·오픈채팅)은 언제나 방문 기록의 맨 아래 한 칸만 써요.
  // 채팅방·프로필에서 목록으로 갈 때는 뒤로 간 다음 그 자리를 바꿔서, 홈에서 밀어도 이전 화면이 없게 해요.
  const TAB_ROOT = /^#\/(friends|chats|open)?$/;
  const isRootHash = (x) => TAB_ROOT.test(x || "#/");
  function go(hash) {
    S.uiNav = Date.now();
    if (!isRootHash(hash)) { location.hash = hash; return; }
    if (S.afterBack) { S.afterBack = hash; return; } // 이미 뒤로 가는 중이면 목적지만 바꿔요
    const cur = location.hash;
    if (isRootHash(cur)) { if (cur !== hash) location.replace(hash); return; }
    const pushedFromList = (S.view === "room" && S.canGoBack) || (pfPage && pfPage.canGoBack);
    if (pushedFromList) { S.afterBack = hash; history.back(); }
    else location.replace(hash);
  }

  function renderSide() {
    const sh = S.shell;
    if (!sh) return;
    const view = S.sideView || "chats";
    const same = sh.sideView === view;
    const oldList = sh.side.querySelector(".list");
    const top = same && oldList ? oldList.scrollTop : 0;
    const search = sh.side.querySelector(".search input");
    const q = same && search ? search.value : "";
    const focused = same && search && document.activeElement === search;
    const content = view === "friends" ? friendsScreen() : view === "open" ? openScreen() : chatsScreen();
    const list = h("div", { class: "list" }, content);
    list.addEventListener("scroll", () => list.classList.toggle("scrolled", list.scrollTop > 4), { passive: true });
    const screen = h("div", { class: "screen" + (!same && sh.sideView ? " enter" : "") }, list, tabbar(view));
    sh.side.replaceChildren(screen);
    sh.sideView = view;
    list.scrollTop = top;
    list.classList.toggle("scrolled", top > 4);
    const s2 = sh.side.querySelector(".search input");
    if (s2 && q) { s2.value = q; s2.dispatchEvent(new Event("input")); }
    if (s2 && focused) s2.focus();
  }

  // 목록만 다시 그리기 (설정 화면은 입력 중일 수 있어서 탭 배지만 바꿔요)
  let refreshQueued = false;
  function refreshLists() {
    updateTitle();
    if (refreshQueued) return;
    refreshQueued = true;
    requestAnimationFrame(() => {
      refreshQueued = false;
      if (!S.shell) return;
      const view = S.shell.sideView;
      if (view === "chats" || view === "friends" || view === "open") renderSide();
      else {
        const tb = S.shell.side.querySelector(".tabbar");
        if (tb) tb.replaceWith(tabbar(view));
      }
    });
  }

  function totalUnread() {
    let n = 0;
    for (const c of S.chats.values()) if (!(S.room && S.room.id === c.roomId)) n += c.unread || 0;
    return n;
  }

  function updateTitle() {
    const n = totalUnread();
    document.title = n ? `(${n > 99 ? "99+" : n}) Nook` : "Nook";
    if (navigator.setAppBadge) { try { n ? navigator.setAppBadge(n) : navigator.clearAppBadge(); } catch {} }
  }

  // 하단 탭: 떠 있는 알약 모양. 누른 채로 좌우로 끌면 선택 표시가 따라오고, 떼면 그 탭으로 이동해요.
  const TABS = [["friends", "홈", "home"], ["chats", "채팅", "chats"], ["open", "오픈채팅", "open"]];
  let tabIndexShown = -1;

  function tabbar(active) {
    const unread = totalUnread();
    const idx = Math.max(0, TABS.findIndex((t) => t[0] === active));
    const body = h("span", { class: "lens-body" });
    const lens = h("span", { class: "tab-lens", "aria-hidden": "true" }, body);
    const links = TABS.map(([id, label, ic], i) => h("a", {
      class: "tab" + (i === idx ? " active" : ""),
      href: "#/" + id,
      draggable: "false",
      "aria-current": i === idx ? "page" : null,
    }, icon(i === idx && ICONS[ic + "On"] ? ic + "On" : ic, 24, 1.8), h("span", { class: "tab-label" }, label),
      id === "chats" && unread ? h("span", { class: "badge", "aria-label": `안 읽은 메시지 ${unread}개` }, unread > 99 ? "99+" : unread) : null,
      id === "friends" && S.requestsIn.length ? h("span", { class: "badge", "aria-label": `친구 요청 ${S.requestsIn.length}개` }, S.requestsIn.length) : null));
    const nav = h("nav", { class: "tabbar glass", "aria-label": "탭" }, lens, ...links);

    // 탭이 바뀐 경우에만 선택 표시가 미끄러지듯 이동
    const from = tabIndexShown;
    tabIndexShown = idx;
    if (from >= 0 && from !== idx && !reduceMotion.matches) {
      lens.style.setProperty("--i", from);
      requestAnimationFrame(() => requestAnimationFrame(() => { lens.classList.add("slide"); lens.style.setProperty("--i", idx); }));
    } else lens.style.setProperty("--i", idx);

    let drag = null;
    let suppressClick = false;
    // 누르면 커지는 유리 렌즈 + 움직이는 쪽으로 아주 살짝 고무처럼 늘어나기
    const rub = { cur: 0, target: 0, dir: 1, raf: 0, lastX: 0, lastT: 0 };
    const applyRubber = () => {
      const s = rub.cur;
      body.style.setProperty("--sx", (1.16 * (1 + s)).toFixed(3));
      body.style.setProperty("--sy", (1.3 * (1 - s * 0.45)).toFixed(3));
      body.style.transformOrigin = rub.dir > 0 ? "28% 50%" : "72% 50%";
    };
    const tick = () => {
      rub.target *= 0.88;
      rub.cur += (rub.target - rub.cur) * 0.45;
      applyRubber();
      rub.raf = drag || Math.abs(rub.cur) > 0.002 ? requestAnimationFrame(tick) : 0;
    };
    const hot = (i) => links.forEach((a, j) => a.classList.toggle("hot", j === i));
    const moveTo = (x) => {
      const { left, width, pad, w } = drag;
      const pos = Math.max(0, Math.min(width - pad * 2 - w, x - left - pad - w / 2));
      lens.style.transform = `translateX(${pos}px)`;
      const i = Math.max(0, Math.min(TABS.length - 1, Math.round(pos / w)));
      if (i !== drag.i) {
        drag.i = i;
        hot(i);
        if (navigator.vibrate) try { navigator.vibrate(6); } catch {}
      }
    };
    const end = (go) => {
      if (!drag) return;
      const i = drag.i;
      drag = null;
      nav.classList.remove("pressing");
      rub.target = 0;
      body.style.transition = "";
      body.style.removeProperty("--sx");
      body.style.removeProperty("--sy");
      lens.style.transition = "";
      lens.classList.add("slide");
      lens.style.transform = "";
      lens.style.setProperty("--i", go ? i : idx);
      hot(-1);
      if (go && i !== idx) { tabIndexShown = i; S.uiNav = Date.now(); location.replace("#/" + TABS[i][0]); }
    };
    nav.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const r = nav.getBoundingClientRect();
      const pad = parseFloat(getComputedStyle(nav).paddingLeft) || 6;
      drag = { left: r.left, width: r.width, pad, w: (r.width - pad * 2) / TABS.length, i: idx };
      try { nav.setPointerCapture(e.pointerId); } catch {}
      rub.cur = rub.target = 0;
      rub.lastX = e.clientX;
      rub.lastT = performance.now();
      applyRubber();
      if (!rub.raf) rub.raf = requestAnimationFrame(tick);
      nav.classList.add("pressing");
      lens.classList.remove("slide");
      lens.style.transition = "transform 0.12s cubic-bezier(0.2, 0.8, 0.2, 1)"; // 누른 곳으로 빠르게 한 번
      hot(idx);
      moveTo(e.clientX);
    });
    nav.addEventListener("pointermove", (e) => {
      if (!drag) return;
      lens.style.transition = "none"; // 끄는 동안은 손가락에 바로 붙어서
      const now = performance.now();
      const v = (e.clientX - rub.lastX) / Math.max(8, now - rub.lastT); // px/ms
      rub.lastX = e.clientX;
      rub.lastT = now;
      if (Math.abs(v) > 0.02) rub.dir = Math.sign(v);
      rub.target = Math.min(0.09, Math.abs(v) * 0.09); // 아주 미세하게만 (최대 9%)
      body.style.transition = "transform 0.05s linear";
      moveTo(e.clientX);
    });
    nav.addEventListener("pointerup", () => { suppressClick = true; setTimeout(() => (suppressClick = false), 350); end(true); });
    nav.addEventListener("pointercancel", () => end(false));
    nav.addEventListener("lostpointercapture", () => end(true));
    // 손가락으로 이동한 건 위에서 처리했으니, 클릭은 키보드로 누를 때만 쓰여요
    nav.addEventListener("click", (e) => {
      // 탭끼리는 방문 기록을 쌓지 않아요 (홈에서 밀어서 이전 화면으로 넘어가지 않게)
      const a = e.target.closest && e.target.closest("a.tab");
      e.preventDefault();
      if (suppressClick || !a) return;
      const href = a.getAttribute("href");
      if (location.hash !== href) { S.uiNav = Date.now(); location.replace(href); }
    });
    return nav;
  }

  // ---------- 로그인 / 회원가입 ----------
  function authScreen() {
    let mode = "login";
    const err = h("p", { class: "err", role: "alert" });
    const idIn = h("input", { name: "id", autocomplete: "username", autocapitalize: "off", spellcheck: "false", required: true, placeholder: "영문 소문자·숫자·_ 3~20자" });
    const nameIn = h("input", { name: "name", autocomplete: "nickname", maxlength: "20", placeholder: "친구들에게 보일 이름" });
    const pwIn = h("input", { name: "password", type: "password", autocomplete: "current-password", required: true, minlength: "6", placeholder: "6자 이상" });
    const apiIn = h("input", { name: "api", type: "url", inputmode: "url", autocapitalize: "off", spellcheck: "false", placeholder: "https://nook-api.○○○.workers.dev", value: S.api });
    const nameField = h("label", { class: "field" }, h("span", null, "이름"), nameIn);
    const submit = h("button", { class: "btn primary", type: "submit" }, "로그인");
    const segLogin = h("button", { type: "button", class: "on", onclick: () => setMode("login") }, "로그인");
    const segSignup = h("button", { type: "button", onclick: () => setMode("signup") }, "회원가입");

    function setMode(m) {
      mode = m;
      segWrap.dataset.mode = m;
      segLogin.className = m === "login" ? "on" : "";
      segSignup.className = m === "signup" ? "on" : "";
      segLogin.setAttribute("aria-pressed", m === "login");
      segSignup.setAttribute("aria-pressed", m === "signup");
      nameField.style.display = m === "signup" ? "" : "none";
      nameIn.required = m === "signup";
      pwIn.autocomplete = m === "signup" ? "new-password" : "current-password";
      submit.textContent = m === "signup" ? "가입하고 시작하기" : "로그인";
      err.textContent = "";
    }

    async function onSubmit(e) {
      e.preventDefault();
      err.textContent = "";
      if (!fixedApi) {
        const v = apiIn.value.trim().replace(/\/+$/, "");
        if (!/^https?:\/\//.test(v)) { err.textContent = "서버 주소를 https:// 로 시작하게 적어 주세요"; return; }
        S.api = v;
        LS.set("api", v);
      }
      submit.disabled = true;
      submit.textContent = mode === "signup" ? "가입하는 중…" : "로그인하는 중…";
      try {
        const body = { id: idIn.value, password: pwIn.value };
        if (mode === "signup") body.name = nameIn.value;
        const r = await api(mode === "signup" ? "/api/signup" : "/api/login", { method: "POST", body });
        saveSession(r.token, r.user);
        location.replace(mode === "signup" ? "#/friends" : "#/chats");
        render();
        loadFriends();
        syncPush();
        if (mode === "signup") toast(`환영해요, ${r.user.name}님!`);
      } catch (ex) {
        err.textContent = ex.message;
        submit.disabled = false;
        setMode(mode);
      }
    }

    const segWrap = h("div", { class: "seg", role: "group", "aria-label": "로그인 또는 회원가입" }, segLogin, segSignup);
    setMode("login");
    return h("div", { class: "auth" }, h("div", { class: "auth-card glass" },
      h("div", { class: "brand" },
        h("img", { src: "icons/icon-192.png", alt: "" }),
        h("h1", null, "Nook"),
        h("p", null, "우리끼리의 아늑한 메신저")),
      segWrap,
      h("form", { class: "stack", onsubmit: onSubmit },
        h("label", { class: "field" }, h("span", null, "아이디"), idIn),
        nameField,
        h("label", { class: "field" }, h("span", null, "비밀번호"), pwIn),
        fixedApi ? null : h("label", { class: "field" }, h("span", null, "서버 주소"), apiIn, h("small", null, "Cloudflare에 올린 Nook 서버 주소예요. 한 번만 입력하면 돼요.")),
        err,
        submit)));
  }

  // ---------- 채팅 목록 ----------
  function chatsScreen() {
    const listEl = h("div", { class: "rows" });
    const search = h("input", { type: "search", "aria-label": "채팅 검색", placeholder: "검색", oninput: () => fill(search.value) });
    function fill(q) {
      q = (q || "").trim().toLowerCase();
      const items = [...S.chats.values()]
        .filter((c) => c.lastSeq > 0)
        .filter((c) => !q || (c.title || "").toLowerCase().includes(q) || (c.lastText || "").toLowerCase().includes(q))
        .sort((a, b) => b.lastAt - a.lastAt);
      if (!items.length && !S.chatsLoaded && !q) {
        listEl.replaceChildren(...skeletonRows(6, 52));
        return;
      }
      if (!items.length) {
        listEl.replaceChildren(q
          ? h("div", { class: "empty" }, "검색 결과가 없어요")
          : h("div", { class: "empty" }, h("strong", null, "아직 대화가 없어요"), "친구를 추가하고 첫 메시지를 보내 보세요.",
              h("div", null, h("a", { class: "btn primary", href: "#/friends" }, "친구 보러 가기"))));
        return;
      }
      listEl.replaceChildren(...items.map(chatRow));
      for (const c of items) S.prevUnread.set(c.roomId, c.unread || 0);
    }
    fill("");
    return [
      h("header", { class: "top glass" },
        h("h1", null, "채팅"),
        h("div", { class: "top-actions" }, h("button", { class: "icon-btn", type: "button", "aria-label": "새 채팅", onclick: newChatSheet }, icon("plus", 22, 2.2)))),
      pushBanner(),
      searchField(search),
      listEl,
    ];
  }

  // null 같은 빈 값은 빼고 넣어요 (DOM에 "null" 글자가 찍히지 않게)
  function fillList(el, ...kids) {
    el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));
  }

  // 검색창: 글자가 있으면 오른쪽에 전체 지우기 버튼
  function searchField(input) {
    const clear = h("button", { class: "search-clear", type: "button", "aria-label": "검색어 전체 지우기", tabindex: "-1",
      onclick: (e) => {
        e.preventDefault();
        input.value = "";
        input.dispatchEvent(new Event("input"));
        sync();
        input.focus();
      } }, icon("close", 13, 3));
    const wrap = h("label", { class: "search" }, icon("search", 18), input, clear);
    const sync = () => wrap.classList.toggle("has-text", !!input.value);
    input.addEventListener("input", sync);
    // 다시 그릴 때 값이 채워지는 경우도 반영
    requestAnimationFrame(sync);
    setTimeout(sync, 0);
    return wrap;
  }

  function friendById(id) { return S.friends.find((f) => f.id === id); }

  // 사람 정보(이름·프로필 사진) 모아 두기
  function rememberUsers(list) {
    for (const u of list || []) if (u && u.id) S.users.set(u.id, { ...(S.users.get(u.id) || {}), ...u });
    const obj = {};
    for (const [k, v] of S.users) obj[k] = { id: v.id, name: v.name, status: v.status, avatar: v.avatar };
    LS.set("users", obj);
  }
  function userOf(id) {
    if (!id) return null;
    if (S.me && S.me.id === id) return S.me;
    return friendById(id) || S.users.get(id) || null;
  }
  const fetchingUsers = new Set();
  async function ensureUsers(ids) {
    const need = [...new Set((ids || []).filter((id) => id && !userOf(id) && !fetchingUsers.has(id)))];
    if (!need.length || !S.token) return;
    need.forEach((id) => fetchingUsers.add(id));
    try {
      const { users } = await api("/api/users?ids=" + need.map(encodeURIComponent).join(","));
      rememberUsers(users);
      refreshLists();
      if (S.room) { renderMessages(false); updateHeader(); }
    } catch {} finally { need.forEach((id) => fetchingUsers.delete(id)); }
  }

  function skeletonRows(n, size) {
    return Array.from({ length: n }, (_, i) => h("div", { class: "row skeleton-row", "aria-hidden": "true" },
      h("span", { class: "sk", style: `width:${size}px;height:${size}px;border-radius:50%;flex:none` }),
      h("div", { class: "row-main" },
        h("span", { class: "sk", style: `width:${38 + (i * 17) % 30}%;height:14px` }),
        h("span", { class: "sk", style: `width:${55 + (i * 23) % 35}%;height:12px` }))));
  }

  function chatRow(c) {
    const friend = friendById(c.peerId);
    const unread = S.room && S.room.id === c.roomId ? 0 : c.unread;
    const bump = unread > (S.prevUnread.get(c.roomId) || 0);
    const active = S.room && S.room.id === c.roomId;
    const preview = c.lastSender && c.kind !== "dm" ? `${c.lastSender}: ${c.lastText}` : c.lastText;
    return h("a", { class: "row" + (active ? " active" : ""), href: "#/room/" + encodeURIComponent(c.roomId), "aria-current": active ? "true" : null },
      c.kind === "open" ? openAvatar(roomCover(c.roomId), 52) : c.kind === "group" ? groupAvatar(52) : avatar(userOf(c.peerId) || { id: c.peerId || c.roomId, name: c.title }, 52, { online: friend && friend.online }),
      h("div", { class: "row-main" },
        h("div", { class: "row-top" },
          h("span", { class: "row-name" }, c.title || "대화"),
          h("span", { class: "row-time" }, listTime(c.lastAt))),
        h("div", { class: "row-bottom" },
          h("span", { class: "row-sub" }, preview || ""),
          unread ? h("span", { class: "badge" + (bump ? " bump" : ""), "aria-label": `안 읽은 메시지 ${unread}개` }, unread > 999 ? "999+" : unread) : null)));
  }

  // ---------- 친구 ----------
  function friendsScreen() {
    const me = S.me;
    const online = S.friends.filter((f) => f.online);
    const list = h("div", { class: "rows" },
      h("button", { class: "me-card", type: "button", onclick: () => go("#/me"), "aria-label": "내 프로필 열기" },
        avatar(me, 60, { me: true }),
        h("div", { style: "flex:1;min-width:0;display:flex;flex-direction:column;gap:3px" },
          h("span", { class: "name" }, me.name),
          h("span", { class: "status" }, me.status || "상태 메시지를 입력해 보세요")),
        h("span", { class: "id-chip" }, "@" + me.id)),
      h("div", { class: "divider" }),
      requestRows(),
      online.length ? [
        h("h2", { class: "section-title" }, `지금 접속 중 ${online.length}`),
        h("div", { class: "online-strip" }, online.map((f) =>
          h("button", { type: "button", onclick: () => openUserProfile(f.id), "aria-label": `${f.name} 프로필` },
            avatar(f, 56, { online: true }), h("span", { class: "n" }, f.name)))),
      ] : null,
      h("h2", { class: "section-title" }, `친구 ${S.friends.length}`),
      !S.friends.length && !S.friendsLoaded
        ? skeletonRows(5, 44)
        : S.friends.length
        ? [...S.friends].sort((a, b) => a.name.localeCompare(b.name, "ko")).map((f) =>
            h("button", { class: "row", type: "button", style: "min-height:60px;padding-top:8px;padding-bottom:8px", onclick: () => openUserProfile(f.id) },
              avatar(f, 44, { online: f.online }),
              h("div", { class: "row-main" },
                h("span", { class: "row-name" }, f.name),
                h("span", { class: "row-sub", style: "font-size:13px" }, f.status || "@" + f.id))))
        : h("div", { class: "empty" }, h("strong", null, "친구를 추가해 보세요"),
            "친구의 아이디를 알면 바로 추가할 수 있어요.",
            h("div", null, h("button", { class: "btn primary", type: "button", onclick: addFriendSheet }, "아이디로 친구 추가"))));
    return [
      h("header", { class: "top glass" },
        h("div", { class: "top-lead" },
          h("button", { class: "icon-btn", type: "button", "aria-label": "설정 메뉴 열기", onclick: openDrawer }, icon("menu", 22, 2)),
          h("h1", null, "홈")),
        h("div", { class: "top-actions" }, h("button", { class: "icon-btn", type: "button", "aria-label": "아이디로 친구 추가", onclick: addFriendSheet }, icon("addFriend", 21)))),
      list,
    ];
  }

  // 앱 안에서 띄우는 확인 창 (브라우저 기본 확인 창 대신)
  function askConfirm({ title, message, ok = "확인", cancel = "취소", danger = true }) {
    return new Promise((resolve) => {
      const prev = document.activeElement;
      let done = false;
      const finish = (v) => {
        if (done) return;
        done = true;
        document.removeEventListener("keydown", onKey);
        back.classList.add("closing");
        setTimeout(() => back.remove(), reduceMotion.matches ? 0 : 220);
        if (prev && prev.focus) try { prev.focus({ preventScroll: true }); } catch {}
        resolve(v);
      };
      const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); finish(false); } };
      const okBtn = h("button", { class: "btn " + (danger ? "danger-fill" : "primary"), type: "button", onclick: () => finish(true) }, ok);
      const box = h("div", { class: "alert glass", role: "alertdialog", "aria-modal": "true", "aria-labelledby": "alert-t", "aria-describedby": message ? "alert-m" : null },
        h("h2", { id: "alert-t" }, title),
        message ? h("p", { id: "alert-m" }, message) : null,
        h("div", { class: "alert-actions" },
          h("button", { class: "btn secondary", type: "button", onclick: () => finish(false) }, cancel),
          okBtn));
      const back = h("div", { class: "alert-back", onclick: (e) => { if (e.target === back) finish(false); } }, box);
      document.body.append(back);
      document.addEventListener("keydown", onKey, true);
      setTimeout(() => okBtn.focus({ preventScroll: true }), 40);
    });
  }

  function openSheet(...content) {
    const prev = document.activeElement;
    const sheet = h("div", { class: "sheet glass", role: "dialog", "aria-modal": "true" }, h("div", { class: "grab" }), ...content);
    const back = h("div", { class: "backdrop", onclick: (e) => { if (e.target === back) close(); } }, sheet);
    function onKey(e) { if (e.key === "Escape") close(); }
    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      back.classList.add("closing");
      setTimeout(() => back.remove(), reduceMotion.matches ? 0 : 200);
      document.removeEventListener("keydown", onKey);
      if (prev && prev.focus) try { prev.focus(); } catch {}
    }
    document.addEventListener("keydown", onKey);
    document.body.append(back);
    const first = sheet.querySelector("input, button, a");
    if (first) setTimeout(() => first.focus(), 50);
    return close;
  }

  function profileSheet(f, opts = {}) {
    let close;
    const chatBtn = h("button", { class: "btn primary", type: "button", onclick: async () => {
      chatBtn.disabled = true;
      try { await startDm(f.id); close(); } catch (e) { toast(e.message); chatBtn.disabled = false; }
    } }, "1:1 채팅");
    const isFriend = !!friendById(f.id) || f.id === S.me.id;
    const sent = S.requestsOut.some((u) => u.id === f.id);
    const got = S.requestsIn.find((u) => u.id === f.id);
    const addBtn = isFriend ? null : sent
      ? h("button", { class: "btn secondary", type: "button", disabled: true }, "친구 요청 보냄")
      : h("button", { class: "btn secondary", type: "button", onclick: async () => {
          addBtn.disabled = true;
          try { await (got ? answerRequest(got, true) : sendFriendRequest(f.id)); addBtn.textContent = got ? "친구가 됐어요" : "친구 요청 보냄"; }
          catch (e) { toast(e.message); addBtn.disabled = false; }
        } }, icon("addFriend", 18), got ? "요청 수락" : "친구 요청");
    const pic = avatar(f, 96, { online: f.online });
    const picEl = f.avatar ? h("button", { class: "avatar-btn", type: "button", "aria-label": "프로필 사진 크게 보기", onclick: () => openViewer(f.avatar, f.name) }, pic) : pic;
    close = openSheet(
      h("div", { class: "profile" },
        picEl,
        h("div", { class: "name" }, f.name),
        h("div", { class: "status" }, f.status || ""),
        h("span", { class: "id-chip" }, "@" + f.id + (!f.online && f.lastSeen ? " · " + lastSeenText(f.lastSeen) : ""))),
      h("div", { class: "sheet-actions" }, opts.inRoom ? null : chatBtn, addBtn));
  }

  // ---------- 친구 요청 ----------
  async function sendFriendRequest(id) {
    const r = await api("/api/friends", { method: "POST", body: { id } });
    toast(r.status === "friends" ? `${r.user.name}님과 친구가 됐어요` : `${r.user.name}님에게 친구 요청을 보냈어요`);
    await loadFriends();
    return r;
  }

  async function answerRequest(user, accept) {
    await api(accept ? "/api/friends/accept" : "/api/friends/decline", { method: "POST", body: { id: user.id } });
    S.requestsIn = S.requestsIn.filter((u) => u.id !== user.id);
    if (!requestSheetOpen) toast(accept ? `${user.name}님과 친구가 됐어요` : "요청을 거절했어요");
    await loadFriends();
  }

  async function cancelRequest(user) {
    await api("/api/friends/cancel", { method: "POST", body: { id: user.id } });
    toast("요청을 취소했어요");
    await loadFriends();
  }

  // 새로 받은 친구 요청은 창으로 바로 띄워요 (한 번에 하나씩)
  let requestSheetOpen = false;
  function showNewRequests() {
    if (requestSheetOpen || !S.token || S.view === "auth") return;
    const seen = new Set(LS.get("seenReq", []) || []);
    const next = S.requestsIn.find((u) => !seen.has(u.id));
    if (!next) return;
    seen.add(next.id);
    LS.set("seenReq", [...seen].slice(-200));
    requestSheet(next);
  }

  // 밀어서 확인하기: 오른쪽으로 밀면 수락, 왼쪽으로 밀면 거절. 끝까지 밀고 놓으면 결과 알약으로 줄어들어요.
  function swipeConfirm({ acceptText, declineText, acceptDone, declineDone, onAnswer }) {
    const knob = h("button", { class: "swipe-knob", type: "button", "aria-label": "오른쪽으로 밀면 수락, 왼쪽으로 밀면 거절 (화살표 키로도 돼요)" },
      h("span", { class: "knob-ring", "aria-hidden": "true" }), icon("swipe", 22, 2.2));
    const fillR = h("span", { class: "swipe-fill right", "aria-hidden": "true" });
    const fillL = h("span", { class: "swipe-fill left", "aria-hidden": "true" });
    const msgR = h("span", { class: "swipe-msg right", "aria-hidden": "true" }, "놓으면 " + acceptText);
    const msgL = h("span", { class: "swipe-msg left", "aria-hidden": "true" }, "놓으면 " + declineText);
    const labL = h("span", { class: "swipe-label left", "aria-hidden": "true" }, "‹ " + declineText);
    const labR = h("span", { class: "swipe-label right", "aria-hidden": "true" }, acceptText + " ›");
    const done = h("span", { class: "swipe-done", "aria-live": "polite" });
    const el = h("div", { class: "swipe glass", role: "group", "aria-label": `밀어서 ${acceptText} 또는 ${declineText}` },
      fillL, fillR,
      h("span", { class: "swipe-target left", "aria-hidden": "true" }, icon("close", 16, 2.4)),
      h("span", { class: "swipe-target right", "aria-hidden": "true" }, icon("check", 18, 2.6)),
      labL, labR, msgL, msgR, knob, done);
    let drag = null, finished = false, armed = 0;

    const geom = () => {
      const w = el.clientWidth, k = knob.offsetWidth, pad = 6;
      return { w, k, max: w / 2 - pad - k / 2 };
    };
    const paint = (dx) => {
      const { max, k } = geom();
      const p = Math.max(-1, Math.min(1, dx / max));
      knob.style.transform = `translateX(${dx}px)`;
      const reach = Math.abs(dx) + k; // 손잡이 둘레에서 알약처럼 늘어나요
      fillR.style.width = dx > 0 ? reach + "px" : "0px";
      fillL.style.width = dx < 0 ? reach + "px" : "0px";
      labR.style.opacity = String(p > 0 ? Math.max(0, 1 - p * 2.2) : 1 - Math.max(0, -p) * 0.6);
      labL.style.opacity = String(p < 0 ? Math.max(0, 1 + p * 2.2) : 1 - Math.max(0, p) * 0.6);
      const next = p >= 0.82 ? 1 : p <= -0.82 ? -1 : 0;
      if (next !== armed) {
        armed = next;
        el.classList.toggle("armed-right", armed === 1);
        el.classList.toggle("armed-left", armed === -1);
        if (armed && navigator.vibrate) try { navigator.vibrate(10); } catch {}
      }
      el.style.setProperty("--p", String(Math.abs(p)));
    };
    const reset = () => {
      el.classList.add("springing");
      paint(0);
      setTimeout(() => el.classList.remove("springing"), 450);
    };
    const finish = async (accept) => {
      if (finished) return;
      finished = true;
      const { max } = geom();
      el.classList.add("springing", accept ? "go-right" : "go-left");
      paint(accept ? max : -max);
      // 결과 알약으로 줄어들기
      setTimeout(() => {
        const w = el.offsetWidth;
        el.style.width = w + "px";
        done.replaceChildren(icon(accept ? "check" : "close", 20, 2.6), h("span", null, accept ? acceptDone : declineDone));
        el.classList.add("done", accept ? "done-accept" : "done-decline");
        void el.offsetWidth;
        el.style.width = Math.min(w, 230) + "px";
      }, 260);
      try {
        await onAnswer(accept);
      } catch (e) {
        toast(e.message);
        finished = false;
        armed = 0;
        el.className = "swipe glass";
        el.style.width = "";
        done.replaceChildren();
        reset();
      }
    };

    knob.addEventListener("pointerdown", (e) => {
      if (finished || e.button !== 0) return;
      drag = { x: e.clientX };
      try { knob.setPointerCapture(e.pointerId); } catch {}
      el.classList.remove("springing");
      el.classList.add("dragging");
    });
    knob.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const { max } = geom();
      let dx = e.clientX - drag.x;
      // 끝에서는 살짝 버티는 느낌
      if (Math.abs(dx) > max) dx = Math.sign(dx) * (max + (Math.abs(dx) - max) * 0.15);
      paint(Math.max(-max - 8, Math.min(max + 8, dx)));
    });
    const up = () => {
      if (!drag) return;
      drag = null;
      el.classList.remove("dragging");
      if (armed === 1) finish(true);
      else if (armed === -1) finish(false);
      else reset();
    };
    knob.addEventListener("pointerup", up);
    knob.addEventListener("pointercancel", () => { drag = null; el.classList.remove("dragging"); reset(); });
    knob.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight") { e.preventDefault(); finish(true); }
      if (e.key === "ArrowLeft") { e.preventDefault(); finish(false); }
    });
    return el;
  }

  function requestSheet(u) {
    requestSheetOpen = true;
    let close;
    const slider = swipeConfirm({
      acceptText: "수락", declineText: "거절",
      acceptDone: "친구가 됐어요", declineDone: "거절했어요",
      onAnswer: async (accept) => {
        await answerRequest(u, accept);
        setTimeout(() => close(), 1100);
      },
    });
    close = openSheet(
      h("div", { class: "profile" },
        h("span", { class: "req-chip" }, "친구 요청"),
        avatar(u, 88),
        h("div", { class: "name" }, u.name),
        h("div", { class: "status" }, `${u.name}님이 친구 요청을 보냈어요`),
        h("span", { class: "id-chip" }, "@" + u.id)),
      h("div", { class: "swipe-wrap" }, slider),
      h("button", { class: "later", type: "button", onclick: () => close() }, "나중에"));
    // 창이 닫히면 다음 요청을 보여줘요
    const watcher = new MutationObserver(() => {
      if (!document.body.contains(slider)) {
        watcher.disconnect();
        requestSheetOpen = false;
        setTimeout(showNewRequests, 250);
      }
    });
    watcher.observe(document.body, { childList: true });
  }

  function requestRows() {
    const out = [];
    if (S.requestsIn.length) {
      out.push(h("h2", { class: "section-title" }, `받은 친구 요청 ${S.requestsIn.length}`));
      for (const u of S.requestsIn) {
        out.push(h("div", { class: "row req-row" },
          h("button", { class: "avatar-btn", type: "button", "aria-label": `${u.name} 요청 보기`, onclick: () => requestSheet(u) }, avatar(u, 44)),
          h("div", { class: "row-main" }, h("span", { class: "row-name" }, u.name), h("span", { class: "row-sub" }, "@" + u.id)),
          h("button", { class: "btn secondary small", type: "button", onclick: (e) => { e.currentTarget.disabled = true; answerRequest(u, false).catch((x) => toast(x.message)); } }, "거절"),
          h("button", { class: "btn primary small", type: "button", onclick: (e) => { e.currentTarget.disabled = true; answerRequest(u, true).catch((x) => toast(x.message)); } }, "수락")));
      }
    }
    if (S.requestsOut.length) {
      out.push(h("h2", { class: "section-title" }, `보낸 요청 ${S.requestsOut.length}`));
      for (const u of S.requestsOut) {
        out.push(h("div", { class: "row req-row" }, avatar(u, 44),
          h("div", { class: "row-main" }, h("span", { class: "row-name" }, u.name), h("span", { class: "row-sub" }, "수락을 기다리는 중")),
          h("button", { class: "btn secondary small", type: "button", onclick: (e) => { e.currentTarget.disabled = true; cancelRequest(u).catch((x) => toast(x.message)); } }, "취소")));
      }
    }
    return out;
  }

  function addFriendSheet() {
    let close;
    const input = h("input", { autocapitalize: "off", spellcheck: "false", placeholder: "친구 아이디", required: true });
    const err = h("p", { class: "err", role: "alert" });
    const btn = h("button", { class: "btn primary", type: "submit" }, "친구 요청 보내기");
    close = openSheet(
      h("h2", null, "아이디로 친구 추가"),
      h("form", { class: "stack", onsubmit: async (e) => {
        e.preventDefault();
        err.textContent = "";
        btn.disabled = true;
        try {
          await sendFriendRequest(input.value);
          close();
        } catch (ex) {
          err.textContent = ex.message;
          btn.disabled = false;
        }
      } },
        h("label", { class: "field" }, h("span", null, "아이디"), input, h("small", null, `상대가 수락하면 친구가 돼요. 내 아이디는 @${S.me.id} 예요.`)),
        err, btn));
  }

  function newChatSheet() {
    let close;
    close = openSheet(
      h("h2", null, "새 채팅"),
      S.friends.length ? h("button", { class: "row", type: "button", onclick: () => { close(); groupSheet(); } },
        groupAvatar(44), h("div", { class: "row-main" }, h("span", { class: "row-name" }, "그룹 채팅 만들기"), h("span", { class: "row-sub" }, "여러 친구와 함께 대화해요"))) : null,
      S.friends.length ? h("h3", { class: "sheet-sub" }, "1:1 채팅") : null,
      S.friends.length
        ? S.friends.map((f) => h("button", { class: "row", type: "button", onclick: async () => {
            try { await startDm(f.id); close(); } catch (e) { toast(e.message); }
          } }, avatar(f, 44, { online: f.online }), h("div", { class: "row-main" }, h("span", { class: "row-name" }, f.name), h("span", { class: "row-sub" }, "@" + f.id))))
        : h("div", { class: "empty" }, "먼저 친구를 추가해 주세요.",
            h("div", null, h("button", { class: "btn primary", type: "button", onclick: () => { close(); addFriendSheet(); } }, "아이디로 친구 추가"))));
  }

  // 그룹 만들기 / 초대하기 (친구 여러 명 고르기)
  function groupSheet(opts = {}) {
    const invite = !!opts.roomId;
    const exclude = new Set(opts.exclude || []);
    const picked = new Set();
    const candidates = S.friends.filter((f) => !exclude.has(f.id));
    let close;
    const nameIn = h("input", { maxlength: "30", placeholder: "그룹 이름 (비워 두면 이름들로 정해져요)" });
    const goBtn = h("button", { class: "btn primary", type: "submit", disabled: true }, invite ? "초대하기" : "그룹 만들기");
    const err = h("p", { class: "err", role: "alert" });
    const sync = () => {
      goBtn.disabled = !picked.size;
      goBtn.textContent = picked.size ? (invite ? `${picked.size}명 초대하기` : `${picked.size}명과 시작하기`) : invite ? "초대하기" : "그룹 만들기";
    };
    const rows = candidates.map((f) => {
      const box = h("span", { class: "check", "aria-hidden": "true" }, icon("check", 16, 3));
      const row = h("button", { class: "row pick", type: "button", role: "checkbox", "aria-checked": "false", onclick: () => {
        if (picked.has(f.id)) picked.delete(f.id); else picked.add(f.id);
        const on = picked.has(f.id);
        row.classList.toggle("on", on);
        row.setAttribute("aria-checked", String(on));
        sync();
      } }, avatar(f, 44, { online: f.online }), h("div", { class: "row-main" }, h("span", { class: "row-name" }, f.name), h("span", { class: "row-sub" }, "@" + f.id)), box);
      return row;
    });
    close = openSheet(
      h("h2", null, invite ? "친구 초대" : "그룹 채팅 만들기"),
      h("form", { class: "stack", onsubmit: async (e) => {
        e.preventDefault();
        if (!picked.size) return;
        err.textContent = "";
        goBtn.disabled = true;
        try {
          if (invite) {
            await api("/api/groups/invite", { method: "POST", body: { roomId: opts.roomId, ids: [...picked] } });
            close();
            toast("초대했어요");
          } else {
            const r = await api("/api/groups", { method: "POST", body: { name: nameIn.value, ids: [...picked] } });
            if (!S.chats.has(r.roomId)) S.chats.set(r.roomId, { roomId: r.roomId, kind: "group", title: r.title, peerId: null, lastText: "", lastSender: "", lastAt: Date.now(), lastSeq: 0, unread: 0 });
            close();
            go("#/room/" + encodeURIComponent(r.roomId));
          }
        } catch (ex) { err.textContent = ex.message; goBtn.disabled = false; }
      } },
        invite ? null : h("label", { class: "field" }, h("span", null, "그룹 이름"), nameIn),
        candidates.length ? h("div", { class: "pick-list" }, rows) : h("p", { class: "hint" }, invite ? "초대할 수 있는 친구가 없어요. 모두 이미 들어와 있어요." : "먼저 친구를 추가해 주세요."),
        err, goBtn));
  }

  async function startDm(fid) {
    const r = await api("/api/dm", { method: "POST", body: { id: fid } });
    if (!S.chats.has(r.roomId)) {
      S.chats.set(r.roomId, { roomId: r.roomId, kind: "dm", title: r.title, peerId: r.peerId, lastText: "", lastSender: "", lastAt: 0, lastSeq: 0, unread: 0 });
    }
    go("#/room/" + encodeURIComponent(r.roomId));
  }

  // ---------- 내 프로필 화면 (친구 탭에서 내 프로필을 누르면 열려요) ----------
  let pfPage = null;
  // 목록 탭에서는 화면 가장자리 밀기(기기의 이전/다음 페이지 제스처)를 막아요
  document.addEventListener("touchstart", (e) => {
    if (!S.token || wideMQ.matches || e.touches.length !== 1) return;
    if (!(S.view === "friends" || S.view === "chats" || S.view === "open")) return;
    if (document.querySelector(".backdrop, .drawer-back, .alert-back, .crop, .viewer, .mm")) return;
    const x = e.touches[0].clientX;
    if (x < 18 || x > window.innerWidth - 18) e.preventDefault();
  }, { passive: false });

  function openUserProfile(id) {
    go(id === S.me.id ? "#/me" : "#/u/" + encodeURIComponent(id));
  }

  function syncProfilePage(key, byApp, animate) {
    const show = !!key;
    if (show && pfPage && pfPage.key !== key) {
      const old = pfPage; pfPage = null; old.dispose(); old.el.remove();
    }
    if (show && !pfPage) {
      pfPage = key === "me" ? profilePage(byApp) : userPage(key, byApp);
      pfPage.key = key;
      document.body.append(pfPage.el);
      if (animate) pfPage.el.animate([{ transform: "translateY(100%)" }, { transform: "translateY(0)" }], SLIDE);
    } else if (!show && pfPage) {
      const p = pfPage;
      pfPage = null;
      p.dispose();
      if (animate) {
        p.el.style.pointerEvents = "none";
        p.el.animate([{ transform: "translateY(0)" }, { transform: "translateY(100%)" }], { ...SLIDE, duration: 320, fill: "forwards" })
          .finished.catch(() => {}).then(() => p.el.remove());
      } else p.el.remove();
    }
  }

  // ---------- 프로필 화면 꾸미기: 스켈레톤, 배경 밝기에 맞춘 색, 흐림 시작 위치 ----------
  const toneCache = new Map();
  function measureTone(img) {
    try {
      const c = document.createElement("canvas");
      c.width = 24; c.height = 48;
      const g = c.getContext("2d", { willReadFrequently: true });
      // 화면처럼 가운데를 기준으로 꽉 채워 그려요
      const r = Math.max(24 / img.naturalWidth, 48 / img.naturalHeight);
      const w = img.naturalWidth * r, hh = img.naturalHeight * r;
      g.drawImage(img, (24 - w) / 2, (48 - hh) / 2, w, hh);
      const d = g.getImageData(0, 0, 24, 48).data;
      const lum = (y0, y1) => {
        let t = 0, n = 0;
        for (let y = y0; y < y1; y++) for (let x = 0; x < 24; x++) {
          const i = (y * 24 + x) * 4;
          t += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; n++;
        }
        return t / n;
      };
      return { top: lum(0, 10) > 0.55 ? "light" : "dark", bottom: lum(28, 48) > 0.62 ? "light" : "dark" };
    } catch { return null; }
  }
  function applyTone(el, t) {
    el.classList.toggle("top-dark", !!t && t.top === "dark");
    el.classList.toggle("bottom-light", !!t && t.bottom === "light");
  }
  function placeBlur(el) {
    const av = el.querySelector(".pf-av");
    if (!av) return;
    const y = av.getBoundingClientRect().top - el.getBoundingClientRect().top;
    if (y > 0) el.style.setProperty("--bs", Math.round(y) + "px");
  }
  window.addEventListener("resize", () => { if (pfPage) placeBlur(pfPage.el); });
  function pfDecorate(el, src, ready) {
    requestAnimationFrame(() => placeBlur(el));
    clearTimeout(el._skelT);
    if (!ready) { el.classList.add("loading"); return; }
    if (!src) { applyTone(el, null); el.classList.remove("loading"); return; }
    const img = el.querySelector(".pf-bg img");
    const known = toneCache.get(src);
    if (known) applyTone(el, known);
    if (!img || (known && img.complete && img.naturalWidth)) { el.classList.remove("loading"); return; }
    if (!known) el.classList.add("loading");
    const done = () => {
      if (!el.isConnected) return;
      let t = toneCache.get(src);
      if (!t && img.naturalWidth) { t = measureTone(img); if (t) toneCache.set(src, t); }
      applyTone(el, t);
      el.classList.remove("loading");
    };
    (img.decode ? img.decode() : Promise.resolve()).then(done, done);
    el._skelT = setTimeout(() => el.classList.remove("loading"), 8000);
  }
  function pfImg(src) {
    const img = h("img", { alt: "", draggable: "false", decoding: "async" });
    if (!/^blob:/.test(src)) img.crossOrigin = "anonymous"; // 밝기 계산용
    img.src = src;
    return img;
  }

  function profilePage(canGoBack) {
    const el = h("div", { class: "pf", role: "dialog", "aria-modal": "true", "aria-label": "내 프로필" });
    const st = { editing: false, av: null, cover: null, avOff: false, coverOff: false, urls: [] };
    const pickAv = h("input", { type: "file", accept: "image/*", class: "sr-only", tabindex: "-1", "aria-hidden": "true" });
    const pickCover = h("input", { type: "file", accept: "image/*", class: "sr-only", tabindex: "-1", "aria-hidden": "true" });
    let nameIn, statusIn;

    const close = () => {
      if (st.editing) return stopEdit();
      S.uiNav = Date.now();
      if (canGoBack) history.back(); else location.replace("#/friends");
    };
    const onKey = (e) => { if (e.key === "Escape" && !document.querySelector(".backdrop")) close(); };
    document.addEventListener("keydown", onKey);

    const preview = (blob) => { const u = URL.createObjectURL(blob); st.urls.push(u); return u; };
    const clearPending = () => {
      st.urls.forEach((u) => URL.revokeObjectURL(u));
      Object.assign(st, { av: null, cover: null, avOff: false, coverOff: false, urls: [] });
    };
    const stopEdit = () => { clearPending(); st.editing = false; draw(); };

    pickAv.addEventListener("change", async () => {
      const f = pickAv.files && pickAv.files[0]; pickAv.value = "";
      if (!f) return;
      try { const b = await cropAvatar(f); if (!b) return; st.av = { blob: b, url: preview(b) }; st.avOff = false; draw(); }
      catch (e) { toast(e.message || "사진을 열지 못했어요"); }
    });
    pickCover.addEventListener("change", async () => {
      const f = pickCover.files && pickCover.files[0]; pickCover.value = "";
      if (!f) return;
      try { const b = await cropCover(f); if (!b) return; st.cover = { blob: b, url: preview(b) }; st.coverOff = false; draw(); }
      catch (e) { toast(e.message || "사진을 열지 못했어요"); }
    });

    const choose = (title, has, onPick, onReset, resetLabel) => {
      let c;
      c = openSheet(h("h2", null, title),
        h("div", { class: "sheet-actions col" },
          h("button", { class: "btn primary", type: "button", onclick: () => { c(); onPick(); } }, icon("photo", 18), "앨범에서 고르기"),
          has ? h("button", { class: "btn secondary", type: "button", onclick: () => { c(); onReset(); } }, resetLabel) : null));
    };

    async function save(btn) {
      const name = nameIn.value.trim();
      if (!name) { toast("이름을 입력해 주세요"); nameIn.focus(); return; }
      btn.disabled = true;
      btn.textContent = "저장 중…";
      try {
        if (st.av) await uploadBlob("/api/me/avatar", st.av.blob, "avatar.jpg");
        if (st.cover) await uploadBlob("/api/me/cover", st.cover.blob, "cover.jpg");
        const body = { name, status: statusIn.value };
        if (st.avOff) body.avatar = "";
        if (st.coverOff) body.cover = "";
        const { user } = await api("/api/me", { method: "PATCH", body });
        S.me = user; LS.set("me", user); rememberUsers([user]);
        clearPending();
        st.editing = false;
        draw();
        renderSide();
        toast("프로필을 저장했어요");
      } catch (e) {
        toast(e.message || "저장하지 못했어요");
        btn.disabled = false;
        btn.textContent = "완료";
      }
    }

    function draw() {
      const me = S.me;
      const ed = st.editing;
      const coverSrc = st.cover ? st.cover.url : st.coverOff ? "" : me.cover || "";
      const avUser = { ...me, avatar: st.av ? st.av.url : st.avOff ? "" : me.avatar };
      const hasAv = !!avUser.avatar, hasCover = !!coverSrc;

      const bg = h("div", { class: "pf-bg" + (hasCover ? "" : " plain"), "aria-hidden": "true" },
        hasCover ? pfImg(coverSrc) : null,
        // 아래로 갈수록 점점 더 흐려지게 세 겹으로 겹쳐요
        h("div", { class: "pf-blur b1" }), h("div", { class: "pf-blur b2" }), h("div", { class: "pf-blur b3" }),
        h("div", { class: "pf-shade" }));

      const top = ed
        ? h("div", { class: "pf-top" },
            h("button", { class: "pf-pill glass", type: "button", onclick: stopEdit }, "취소"),
            h("button", { class: "pf-pill glass strong", type: "button", onclick: (e) => save(e.currentTarget) }, "완료"))
        : h("div", { class: "pf-top" },
            h("button", { class: "pf-circle glass", type: "button", "aria-label": "닫기", onclick: close }, icon("close", 22, 2.2)),
            h("span", { class: "pf-sp" }),
            h("button", { class: "pf-pill glass", type: "button", onclick: () => { st.editing = true; draw(); } }, "프로필 편집"),
            h("button", { class: "pf-circle glass", type: "button", "aria-label": "더 보기", onclick: moreSheet }, icon("more", 22, 2)));

      const coverBtn = ed ? h("button", { class: "pf-cover-btn glass", type: "button", onclick: () =>
        choose("배경 사진", hasCover, () => pickCover.click(), () => { if (st.cover) clearOne("cover"); st.coverOff = true; draw(); }, "기본 배경으로") },
        icon("camera", 18, 2), "배경 사진 바꾸기") : null;

      const av = avatar(avUser, 96, { me: true });
      const avEl = ed
        ? h("button", { class: "pf-av edit", type: "button", "aria-label": "프로필 사진 바꾸기", onclick: () =>
            choose("프로필 사진", hasAv, () => pickAv.click(), () => { if (st.av) clearOne("av"); st.avOff = true; draw(); }, "기본 이미지로") },
            av, h("span", { class: "pf-cam glass" }, icon("camera", 16, 2.2)))
        : h("button", { class: "pf-av", type: "button", "aria-label": hasAv ? "프로필 사진 크게 보기" : "프로필 사진", onclick: () => { if (hasAv) openViewer(avUser.avatar, me.name); } }, av);

      const prevName = nameIn ? nameIn.value : me.name, prevStatus = statusIn ? statusIn.value : me.status || "";
      nameIn = h("input", { class: "pf-name-in glass", value: ed ? prevName : me.name, maxlength: "20", "aria-label": "이름" });
      statusIn = h("input", { class: "pf-status-in glass", value: ed ? prevStatus : me.status || "", maxlength: "60", placeholder: "상태 메시지", "aria-label": "상태 메시지" });

      const info = h("div", { class: "pf-info" },
        avEl,
        ed ? nameIn : h("h1", { class: "pf-name" }, me.name),
        ed ? statusIn : me.status ? h("p", { class: "pf-status" }, me.status) : null,
        ed ? null : h("span", { class: "pf-id" }, "@" + me.id),
        ed ? null : h("div", { class: "pf-actions" },
          h("button", { type: "button", onclick: shareId }, icon("share", 20, 1.9), "아이디 공유"),
          h("span", { class: "pf-vr", "aria-hidden": "true" }),
          h("button", { type: "button", onclick: () => { close(); setTimeout(openDrawer, 360); } }, icon("settings", 20, 1.9), "설정")));

      const empty = !ed && !me.cover
        ? h("div", { class: "pf-empty" },
            h("span", { class: "pf-spark", "aria-hidden": "true" }, "✨"),
            h("p", null, "내 프로필을 꾸며보세요."),
            h("button", { class: "pf-pill glass", type: "button", onclick: () => { st.editing = true; draw(); } }, "프로필 편집"))
        : null;

      el.classList.toggle("editing", ed);
      el.replaceChildren(bg, h("div", { class: "pf-content" }, top, h("div", { class: "pf-mid" }, coverBtn), info, empty), pickAv, pickCover);
      pfDecorate(el, coverSrc, true);
      if (ed) setTimeout(() => { if (st.editing && document.activeElement === document.body) nameIn.focus({ preventScroll: true }); }, 60);
    }

    function clearOne(k) { URL.revokeObjectURL(st[k].url); st[k] = null; }

    async function shareId() {
      const text = `Nook에서 저를 친구로 추가해 주세요: @${S.me.id}`;
      try {
        if (navigator.share) await navigator.share({ text });
        else { await navigator.clipboard.writeText("@" + S.me.id); toast("아이디를 복사했어요"); }
      } catch {}
    }

    function moreSheet() {
      let c;
      c = openSheet(h("h2", null, S.me.name),
        h("div", { class: "sheet-actions col" },
          h("button", { class: "btn secondary", type: "button", onclick: async () => {
            c();
            try { await navigator.clipboard.writeText("@" + S.me.id); toast("아이디를 복사했어요"); } catch { toast("복사하지 못했어요"); }
          } }, icon("copy", 18), "아이디 복사"),
          h("button", { class: "btn secondary", type: "button", onclick: () => { c(); close(); setTimeout(openDrawer, 360); } }, icon("settings", 18), "설정 열기")));
    }

    draw();
    return {
      el,
      canGoBack,
      dispose() { document.removeEventListener("keydown", onKey); clearPending(); },
    };
  }

  // ---------- 다른 사람 프로필 화면 ----------
  function userPage(id, canGoBack) {
    const el = h("div", { class: "pf", role: "dialog", "aria-modal": "true", "aria-label": "프로필" });
    let busy = false;
    const close = () => {
      S.uiNav = Date.now();
      if (canGoBack) history.back();
      else location.replace(S.room ? "#/room/" + encodeURIComponent(S.room.id) : "#/friends");
    };
    const onKey = (e) => { if (e.key === "Escape" && !document.querySelector(".backdrop")) close(); };
    document.addEventListener("keydown", onKey);

    function info() {
      const f = friendById(id);
      const u = { ...(userOf(id) || {}), ...(f || {}) };
      if (!u.id) u.id = id;
      const R = S.room;
      const on = R && id in R.online ? !!R.online[id] : !!u.online;
      const seen = (R && R.lastSeen[id]) || u.lastSeen || 0;
      return { u, f, on, seen };
    }

    function draw() {
      const { u, f, on, seen } = info();
      const hasCover = !!u.cover;
      const bg = h("div", { class: "pf-bg" + (hasCover ? "" : " plain"), "aria-hidden": "true" },
        hasCover ? pfImg(u.cover) : null,
        h("div", { class: "pf-blur b1" }), h("div", { class: "pf-blur b2" }), h("div", { class: "pf-blur b3" }),
        h("div", { class: "pf-shade" }));
      const top = h("div", { class: "pf-top" },
        h("button", { class: "pf-circle glass", type: "button", "aria-label": "닫기", onclick: close }, icon("close", 22, 2.2)),
        h("span", { class: "pf-sp" }),
        hasCover ? h("button", { class: "pf-circle glass", type: "button", "aria-label": "배경 사진 크게 보기", onclick: () => openViewer(u.cover, u.name) }, icon("photo", 21, 2)) : null);
      const av = avatar(u, 96, { online: on });
      const avEl = h("button", { class: "pf-av", type: "button", "aria-label": u.avatar ? "프로필 사진 크게 보기" : "프로필 사진", onclick: () => { if (u.avatar) openViewer(u.avatar, u.name); } }, av);
      const presence = on
        ? h("span", { class: "pf-presence on" }, h("i", { "aria-hidden": "true" }), "접속 중")
        : seen ? h("span", { class: "pf-presence" }, lastSeenText(seen)) : null;

      const isFriend = !!f;
      const sent = S.requestsOut.some((x) => x.id === id);
      const got = S.requestsIn.find((x) => x.id === id);
      const inThisRoom = S.room && S.room.peerId === id;
      const chatBtn = h("button", { type: "button", onclick: async () => {
        if (inThisRoom) return close();
        if (busy) return; busy = true;
        try { await startDm(id); } catch (e) { toast(e.message); } busy = false;
      } }, icon("chats", 20, 1.9), inThisRoom ? "채팅으로" : "1:1 채팅");
      const second = isFriend
        ? h("button", { type: "button", onclick: async () => {
            try { await navigator.clipboard.writeText("@" + id); toast("아이디를 복사했어요"); } catch { toast("복사하지 못했어요"); }
          } }, icon("copy", 20, 1.9), "아이디 복사")
        : sent
          ? h("button", { type: "button", disabled: true }, icon("check", 20, 2), "요청 보냄")
          : h("button", { type: "button", onclick: async () => {
              if (busy) return; busy = true;
              try { await (got ? answerRequest(got, true) : sendFriendRequest(id)); } catch (e) { toast(e.message); }
              busy = false; draw();
            } }, icon("addFriend", 20, 1.9), got ? "요청 수락" : "친구 요청");

      el.replaceChildren(bg, h("div", { class: "pf-content" }, top, h("div", { class: "pf-mid" }),
        h("div", { class: "pf-info" },
          avEl,
          h("h1", { class: "pf-name" }, u.name || "@" + id),
          u.status ? h("p", { class: "pf-status" }, u.status) : null,
          h("span", { class: "pf-id" }, "@" + id),
          presence,
          h("div", { class: "pf-actions" }, chatBtn, h("span", { class: "pf-vr", "aria-hidden": "true" }), second))));
      pfDecorate(el, u.cover || "", fetched);
    }
    let fetched = false;

    draw();
    // 배경 사진·상태 메시지는 항상 새로 받아와요
    api("/api/users?ids=" + encodeURIComponent(id)).then(({ users }) => {
      fetched = true;
      if (users && users[0]) rememberUsers(users);
      if (pfPage && pfPage.el === el) draw();
    }).catch(() => { fetched = true; if (pfPage && pfPage.el === el) draw(); });
    const timer = setInterval(() => { if (pfPage && pfPage.el === el) draw(); }, 30000);
    return {
      el,
      canGoBack,
      refresh: draw,
      dispose() { document.removeEventListener("keydown", onKey); clearInterval(timer); },
    };
  }

  // ---------- 프로필 사진 자르기 (확대·축소·이동해서 원하는 부분 고르기) ----------
  // 배경 사진: 화면 비율에 맞춰 확대·이동해서 고르기
  function cropCover(file) {
    const aspect = Math.min(0.75, Math.max(0.4, window.innerWidth / window.innerHeight));
    return cropAvatar(file, { aspect, out: 1200, radius: "22px", title: "배경 위치 조절" });
  }

  async function cropAvatar(file, opt = {}) {
    const aspect = opt.aspect || 1;
    const img = await loadImage(file);
    const W = img.width, H = img.height;
    return new Promise((resolve) => {
      const canvas = h("canvas", { class: "crop-canvas" });
      const hole = h("div", { class: "crop-hole", "aria-hidden": "true" });
      const zoom = h("input", { type: "range", class: "crop-zoom", min: "0", max: "1000", value: "0", "aria-label": "확대·축소" });
      const finish = (blob) => { window.removeEventListener("resize", layout); document.removeEventListener("keydown", onKey); ov.classList.add("closing"); setTimeout(() => ov.remove(), 200); resolve(blob); };
      const onKey = (e) => { if (e.key === "Escape") finish(null); };
      const ov = h("div", { class: "crop", role: "dialog", "aria-modal": "true", "aria-label": "프로필 사진 자르기" },
        h("div", { class: "crop-stage" }, canvas, hole),
        h("div", { class: "crop-top" },
          h("button", { class: "pf-pill glass", type: "button", onclick: () => finish(null) }, "취소"),
          h("span", { class: "crop-title" }, opt.title || "이동 및 크기 조절"),
          h("button", { class: "pf-pill glass strong", type: "button", onclick: () => finish(output()) }, "선택")),
        h("div", { class: "crop-bottom" }, icon("photo", 16, 2), zoom, icon("photo", 24, 2)));
      document.body.append(ov);
      document.addEventListener("keydown", onKey);
      const stage = ov.querySelector(".crop-stage");
      const ctx = canvas.getContext("2d");
      let vw, vh, B, BH, minS, maxS, sc, ox = 0, oy = 0;
      if (opt.radius) hole.style.borderRadius = opt.radius;

      function clamp() {
        sc = Math.max(minS, Math.min(maxS, sc));
        const mx = Math.max(0, (W * sc - B) / 2), my = Math.max(0, (H * sc - BH) / 2);
        ox = Math.max(-mx, Math.min(mx, ox)); oy = Math.max(-my, Math.min(my, oy));
      }
      function paint() {
        clamp();
        const dpr = window.devicePixelRatio || 1;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, vw, vh);
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, vw / 2 + ox - (W * sc) / 2, vh / 2 + oy - (H * sc) / 2, W * sc, H * sc);
        zoom.value = String(Math.round(((sc - minS) / (maxS - minS || 1)) * 1000));
      }
      function layout() {
        const r = stage.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        const prev = minS ? sc / minS : 1;
        vw = r.width; vh = r.height;
        canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
        canvas.style.width = vw + "px"; canvas.style.height = vh + "px";
        if (aspect === 1) { B = BH = Math.min(vw - 40, vh - 240, 380); }
        else { BH = Math.min(vh - 220, (vw - 48) / aspect); B = BH * aspect; }
        hole.style.width = B + "px"; hole.style.height = BH + "px";
        minS = Math.max(B / W, BH / H);
        maxS = minS * 6;
        sc = minS * prev;
        paint();
      }
      function zoomAt(ns, px, py) {
        // px, py: 화면 가운데 기준 손가락 위치 → 그 점을 붙잡고 확대해요
        const k = Math.max(minS, Math.min(maxS, ns)) / sc;
        ox = px - (px - ox) * k; oy = py - (py - oy) * k;
        sc *= k;
        paint();
      }
      const pts = new Map();
      let last = null;
      const center = () => { const a = [...pts.values()]; const r = stage.getBoundingClientRect(); return { x: a.reduce((t, p) => t + p.x, 0) / a.length - r.left - vw / 2, y: a.reduce((t, p) => t + p.y, 0) / a.length - r.top - vh / 2, d: a.length > 1 ? Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) : 0 }; };
      stage.addEventListener("pointerdown", (e) => { stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); last = center(); });
      stage.addEventListener("pointermove", (e) => {
        if (!pts.has(e.pointerId)) return;
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const c = center();
        ox += c.x - last.x; oy += c.y - last.y;
        if (c.d && last.d) zoomAt(sc * (c.d / last.d), c.x, c.y); else paint();
        last = c;
      });
      const up = (e) => { pts.delete(e.pointerId); last = pts.size ? center() : null; };
      stage.addEventListener("pointerup", up);
      stage.addEventListener("pointercancel", up);
      stage.addEventListener("wheel", (e) => {
        e.preventDefault();
        const r = stage.getBoundingClientRect();
        zoomAt(sc * Math.exp(-e.deltaY * 0.0015), e.clientX - r.left - vw / 2, e.clientY - r.top - vh / 2);
      }, { passive: false });
      zoom.addEventListener("input", () => zoomAt(minS + ((maxS - minS) * Number(zoom.value)) / 1000, 0, 0));
      function output() {
        const cw = opt.out || 512, ch = Math.round(cw / aspect);
        const c = document.createElement("canvas");
        c.width = cw; c.height = ch;
        const sx = W / 2 - (ox + B / 2) / sc, sy = H / 2 - (oy + BH / 2) / sc;
        const g = c.getContext("2d");
        g.imageSmoothingQuality = "high";
        g.drawImage(img, sx, sy, B / sc, BH / sc, 0, 0, cw, ch);
        return canvasBlob(c, "image/jpeg", aspect === 1 ? 0.9 : 0.86);
      }
      window.addEventListener("resize", layout);
      requestAnimationFrame(() => { layout(); ov.classList.add("show"); });
    });
  }

  // ---------- 화면 설정 (채팅 글자 크기·글꼴) ----------
  const FONT_SIZES = [["작게", 14], ["보통", 16], ["크게", 18], ["아주 크게", 20]];
  const FONTS = [
    ["system", "기본", ""],
    ["gowun", "고운돋움", "Gowun Dodum"],
    ["myeongjo", "나눔명조", "Nanum Myeongjo"],
    ["jua", "주아", "Jua"],
    ["pen", "나눔펜", "Nanum Pen Script"],
  ];
  const fontsLoaded = new Set();
  function loadFont(family) {
    if (!family || fontsLoaded.has(family)) return;
    fontsLoaded.add(family);
    document.head.append(h("link", { rel: "stylesheet", href: `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, "+")}&display=swap` }));
  }
  function getPrefs() { return { fs: 16, font: "system", theme: "system", ...(LS.get("prefs", {}) || {}) }; }
  const darkMQ = window.matchMedia("(prefers-color-scheme: dark)");
  const isDark = () => { const t = getPrefs().theme; return t === "dark" || (t !== "light" && darkMQ.matches); };
  if (darkMQ.addEventListener) darkMQ.addEventListener("change", () => applyPrefs());
  function applyPrefs() {
    const pr = getPrefs();
    document.documentElement.dataset.theme = isDark() ? "dark" : "light";
    const f = FONTS.find((x) => x[0] === pr.font) || FONTS[0];
    const root = document.documentElement.style;
    root.setProperty("--chat-fs", pr.fs + "px");
    if (f[2]) { loadFont(f[2]); root.setProperty("--chat-font", `"${f[2]}", var(--font)`); }
    else root.removeProperty("--chat-font");
  }
  function setPref(k, v) { LS.set("prefs", { ...getPrefs(), [k]: v }); applyPrefs(); }
  applyPrefs();

  // ---------- 왼쪽에서 펼쳐지는 설정 메뉴 ----------
  let drawerOpen = false;
  function openDrawer() {
    if (drawerOpen) return;
    drawerOpen = true;
    const prev = document.activeElement;
    const stack = h("div", { class: "drawer-stack" });
    const drawer = h("div", { class: "drawer glass", role: "dialog", "aria-modal": "true", "aria-label": "설정" }, stack);
    const back = h("div", { class: "drawer-back", onclick: (e) => { if (e.target === back) close(); } }, drawer);
    const onKey = (e) => {
      if (e.key !== "Escape" || document.querySelector(".backdrop")) return;
      if (stack.children.length > 1) pop(); else close();
    };
    function close() {
      if (!drawerOpen) return;
      drawerOpen = false;
      document.removeEventListener("keydown", onKey);
      back.classList.add("closing");
      setTimeout(() => back.remove(), reduceMotion.matches ? 0 : 280);
      if (prev && prev.focus) try { prev.focus({ preventScroll: true }); } catch {}
    }
    function push(title, build) {
      const body = h("div", { class: "drawer-body" });
      const panel = h("section", { class: "drawer-panel sub" },
        h("div", { class: "drawer-head" },
          h("button", { class: "icon-btn plain", type: "button", "aria-label": "뒤로", onclick: pop }, icon("back", 22, 2.2)),
          h("h2", null, title)),
        body);
      const fill = () => body.replaceChildren(...[].concat(build(fill)));
      fill();
      stack.lastChild.classList.add("under");
      stack.append(panel);
      requestAnimationFrame(() => panel.classList.add("in"));
      setTimeout(() => { const b = panel.querySelector("button"); if (b) b.focus({ preventScroll: true }); }, 60);
    }
    function pop() {
      const top = stack.lastChild;
      if (stack.children.length < 2) return;
      top.classList.remove("in");
      top.previousSibling.classList.remove("under");
      setTimeout(() => top.remove(), reduceMotion.matches ? 0 : 320);
    }
    const item = (ic, label, fn) => h("button", { class: "drawer-item", type: "button", onclick: fn },
      h("span", { class: "di-ic" }, icon(ic, 20, 1.9)), h("span", { class: "di-label" }, label), icon("chev", 16, 2.4));
    stack.append(h("section", { class: "drawer-panel root" },
      h("div", { class: "drawer-title" }, h("h1", null, "Settings"),
        h("button", { class: "icon-btn plain", type: "button", "aria-label": "닫기", onclick: close }, icon("close", 22, 2))),
      h("nav", { class: "drawer-list" },
        item("text", "기본", () => push("기본", basicPanel)),
        item("user", "계정", () => push("계정", (fill) => accountPanel(fill, close))))));
    document.body.append(back);
    document.addEventListener("keydown", onKey);
    requestAnimationFrame(() => back.classList.add("show"));
  }

  // 화면 모드 스위치 (Solar ↔ Lunar): 손잡이가 늘어나며 미끄러지고, 해가 달로 바뀌어요
  let tgSeq = 0;
  function themeToggle() {
    const id = "tgm" + ++tgSeq;
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 40 40");
    svg.setAttribute("class", "tg-ic");
    svg.setAttribute("aria-hidden", "true");
    const rays = [0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<line x1="20" y1="5.5" x2="20" y2="9" transform="rotate(${a} 20 20)"/>`).join("");
    svg.innerHTML = `<defs><mask id="${id}"><rect width="40" height="40" fill="#fff"/><circle class="tg-bite" cx="26" cy="14" r="9" fill="#000"/></mask></defs>` +
      `<g class="tg-rays">${rays}</g><circle class="tg-core" cx="20" cy="20" r="8" mask="url(#${id})"/>`;
    const main = h("button", { class: "tg-main", type: "button", role: "switch", "aria-label": "다크 모드" });
    const auto = h("button", { class: "tg-auto", type: "button", "aria-label": "자동 (기기 설정 따라가기)" });
    const box = h("div", { class: "theme-tg" },
      h("span", { class: "tg-glow sun", "aria-hidden": "true" }),
      h("span", { class: "tg-glow moon", "aria-hidden": "true" }),
      h("span", { class: "tg-stars", "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("b", null, "✦")),
      h("span", { class: "tg-label l-solar", "aria-hidden": "true" }, "Solar"),
      h("span", { class: "tg-label l-lunar", "aria-hidden": "true" }, "Lunar"),
      h("span", { class: "tg-auto-label", "aria-hidden": "true" }, "Auto"),
      h("span", { class: "tg-pos", "aria-hidden": "true" }, h("span", { class: "tg-knob" }), svg),
      main, auto);
    const knob = box.querySelector(".tg-knob");

    // 화면에 맞추기: 손잡이 위치(해/달)와 Auto 표시. 손잡이가 실제로 움직일 때만 늘어나는 애니메이션
    function show(animate) {
      const dark = isDark(), isAuto = getPrefs().theme === "system";
      const moved = box.classList.contains("dark") !== dark;
      box.classList.toggle("dark", dark);
      box.classList.toggle("auto", isAuto);
      main.setAttribute("aria-checked", String(dark));
      auto.setAttribute("aria-pressed", String(isAuto));
      if (animate && moved) {
        knob.classList.remove("moving");
        void knob.offsetWidth;
        knob.classList.add("moving");
      }
    }
    function choose(theme) {
      if (getPrefs().theme === theme) return;
      const before = isDark();
      if (navigator.vibrate) try { navigator.vibrate(8); } catch {}
      LS.set("prefs", { ...getPrefs(), theme });
      const after = isDark();
      // 손잡이·글자 먼저 움직이고, 앱 색은 그다음 부드럽게
      show(true);
      if (before !== after) {
        const root = document.documentElement;
        root.classList.add("theme-fade");
        clearTimeout(themeToggle.t);
        themeToggle.t = setTimeout(() => root.classList.remove("theme-fade"), 600);
        setTimeout(applyPrefs, 120);
      } else applyPrefs();
    }
    main.addEventListener("click", () => choose(isDark() ? "light" : "dark"));
    auto.addEventListener("click", (e) => { e.stopPropagation(); choose("system"); });
    // 자동일 때 기기 설정이 바뀌면 손잡이도 따라가요
    const onSys = () => { if (!box.isConnected) { darkMQ.removeEventListener && darkMQ.removeEventListener("change", onSys); return; } show(true); };
    if (darkMQ.addEventListener) darkMQ.addEventListener("change", onSys);
    show(false);
    return box;
  }

  function basicPanel(fill) {
    const pr = getPrefs();
    const idx = Math.max(0, FONT_SIZES.findIndex((x) => x[1] === pr.fs));
    const seg = h("div", { class: "fs-seg", role: "radiogroup", "aria-label": "채팅 글자 크기", style: `--n:${FONT_SIZES.length};--i:${idx}` },
      h("span", { class: "fs-thumb", "aria-hidden": "true" }),
      FONT_SIZES.map(([label, px], i) => h("button", { type: "button", role: "radio", "aria-checked": String(i === idx), class: i === idx ? "on" : "",
        onclick: () => { setPref("fs", px); fill(); } }, label)));
    const preview = h("div", { class: "fs-preview" },
      h("div", { class: "msg theirs" }, h("div", { class: "bwrap" }, h("div", { class: "bubble" }, "주말에 뭐 해?"))),
      h("div", { class: "msg mine" }, h("div", { class: "bwrap" }, h("div", { class: "bubble" }, "카페 가서 책 읽으려고 ☕️"))));
    const fonts = h("div", { class: "font-list", role: "radiogroup", "aria-label": "글꼴" },
      FONTS.map(([id, label, family]) => {
        if (family) loadFont(family);
        const on = pr.font === id;
        return h("button", { type: "button", role: "radio", "aria-checked": String(on), class: "font-opt" + (on ? " on" : ""),
          style: family ? `font-family:"${family}", var(--font)` : "", onclick: () => { setPref("font", id); fill(); } },
          h("span", null, label), h("span", { class: "font-check" }, icon("check", 16, 2.6)));
      }));
    return [
      h("h3", { class: "drawer-sub" }, "화면 모드"), themeToggle(),
      h("h3", { class: "drawer-sub" }, "미리 보기"), preview,
      h("h3", { class: "drawer-sub" }, "채팅 글자 크기"), seg,
      h("h3", { class: "drawer-sub" }, "글꼴"), fonts,
    ];
  }

  function accountPanel(fill, closeDrawer) {
    const me = S.me;
    if (!me.created && !accountPanel.loading) {
      accountPanel.loading = true;
      api("/api/me").then(({ user }) => { S.me = { ...S.me, ...user }; LS.set("me", S.me); fill(); }).catch(() => {}).finally(() => { accountPanel.loading = false; });
    }
    const d = me.created ? new Date(me.created) : null;
    const created = d ? `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일` : "불러오는 중…";
    return [
      h("div", { class: "card" },
        h("div", { class: "kv" }, h("span", null, "아이디"), h("span", null, "@" + me.id)),
        h("div", { class: "kv" }, h("span", null, "가입한 날"), h("span", null, created))),
      pushCard(fill),
      h("button", { class: "btn danger", type: "button", onclick: async () => { if (await askConfirm({ title: "로그아웃할까요?", message: "다시 들어오려면 아이디와 비밀번호가 필요해요.", ok: "로그아웃" })) { closeDrawer(); logout(); } } }, icon("leave", 18), "로그아웃"),
    ];
  }

  // ---------- 오픈채팅 ----------
  function rememberOpen(r) {
    if (!r || !r.id) return;
    S.openInfo[r.id] = { title: r.title, desc: r.desc || "", cover: r.cover || "", owner: r.owner || "", members: r.members || 0 };
    const keys = Object.keys(S.openInfo);
    if (keys.length > 300) delete S.openInfo[keys[0]];
    LS.set("openInfo", S.openInfo);
  }

  function applyOpenMeta(R, info) {
    if (!info) return;
    const prevCover = R.cover;
    R.title = info.title || R.title;
    R.owner = info.owner || R.owner;
    R.desc = info.desc != null ? info.desc : R.desc;
    R.cover = info.cover != null ? info.cover : R.cover || "";
    if (info.id) rememberOpen({ ...info, members: Object.keys(R.names).length || info.members });
    if (R.nameEl) R.nameEl.textContent = R.title;
    if (R.avatarSlot && (prevCover !== R.cover || !R.avatarSlot.firstChild)) R.avatarSlot.replaceChildren(openAvatar(R.cover, 56));
    if (!R.el) return;
    if (!R.bgEl) { R.bgEl = h("div", { class: "room-bg", "aria-hidden": "true" }); R.el.prepend(R.bgEl); }
    R.el.classList.toggle("has-bg", !!R.cover);
    R.bgEl.style.backgroundImage = R.cover ? `url("${R.cover.replace(/"/g, "%22")}")` : "";
    const c = S.chats.get(R.id);
    if (c && c.title !== R.title) { c.title = R.title; saveChats(); refreshLists(); }
  }

  function openScreen() {
    const listEl = h("div", { class: "rows" });
    let timer = 0, seq = 0;
    const search = h("input", { type: "search", "aria-label": "오픈채팅방 검색", placeholder: "방 이름으로 찾기", oninput: () => { clearTimeout(timer); timer = setTimeout(() => fill(search.value), 220); } });
    const mine = [...S.chats.values()].filter((c) => c.kind === "open").sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0));
    const row = (r, joined) => h("button", { class: "row", type: "button", onclick: () => joined ? go("#/room/" + encodeURIComponent(r.id)) : joinOpenSheet(r) },
      openAvatar(r.cover, 52),
      h("div", { class: "row-main" },
        h("div", { class: "row-top" }, h("span", { class: "row-name" }, r.title || "오픈채팅"), joined ? h("span", { class: "chip" }, "참여 중") : null),
        h("span", { class: "row-sub" }, (r.members ? `${r.members}명` : "") + (r.desc ? (r.members ? " · " : "") + r.desc : ""))));
    async function fill(q) {
      q = (q || "").trim();
      const my = ++seq;
      const key = q.toLowerCase();
      const hit = S.openCache.get(key);
      const draw = (rooms) => {
        if (my !== seq) return;
        const joined = new Set(mine.map((c) => c.roomId));
        const others = rooms.filter((r) => !joined.has(r.id));
        const mineRows = q ? rooms.filter((r) => joined.has(r.id)) : mine.map((c) => ({ id: c.roomId, title: c.title, ...(S.openInfo[c.roomId] || {}), title2: null }));
        fillList(listEl,
          mineRows.length ? h("h2", { class: "section-title" }, `참여 중 ${mineRows.length}`) : null,
          ...mineRows.map((r) => row({ ...r, id: r.id }, true)),
          h("h2", { class: "section-title" }, q ? `검색 결과 ${others.length}` : "지금 인기 있는 방"),
          ...(others.length ? others.map((r) => row(r, false)) : [h("div", { class: "empty" },
            q ? h("strong", null, "찾는 방이 없어요") : h("strong", null, "아직 열린 방이 없어요"),
            q ? "직접 방을 만들어 보세요." : "첫 오픈채팅방을 만들어 보세요.",
            h("div", null, h("button", { class: "btn primary", type: "button", onclick: () => createOpenSheet(q) }, icon("plus", 18, 2.2), "오픈채팅방 만들기")))]));
      };
      if (hit) draw(hit.rooms);
      else listEl.replaceChildren(...skeletonRows(5, 52));
      if (hit && Date.now() - hit.at < 15000) return;
      try {
        const { rooms } = await api("/api/open?q=" + encodeURIComponent(q));
        rooms.forEach(rememberOpen);
        S.openCache.set(key, { rooms, at: Date.now() });
        draw(rooms);
      } catch (e) { if (!hit && my === seq) listEl.replaceChildren(h("div", { class: "empty" }, e.message || "불러오지 못했어요")); }
    }
    fill("");
    return [
      h("header", { class: "top glass" },
        h("h1", null, "오픈채팅"),
        h("div", { class: "top-actions" }, h("button", { class: "icon-btn", type: "button", "aria-label": "오픈채팅방 만들기", onclick: () => createOpenSheet("") }, icon("plus", 22, 2.2)))),
      searchField(search),
      listEl,
    ];
  }

  function createOpenSheet(name) {
    let close;
    const nameIn = h("input", { maxlength: "30", required: true, value: name || "", placeholder: "예: 주말 등산 모임" });
    const descIn = h("input", { maxlength: "120", placeholder: "어떤 방인지 한 줄로 알려 주세요" });
    const err = h("p", { class: "err", role: "alert" });
    const btn = h("button", { class: "btn primary", type: "submit" }, "만들기");
    close = openSheet(h("h2", null, "오픈채팅방 만들기"),
      h("p", { class: "hint", style: "margin:-4px 0 0" }, "누구나 이름으로 찾아서 들어올 수 있어요. 만든 사람이 방장이 돼요."),
      h("form", { class: "stack", onsubmit: async (e) => {
        e.preventDefault();
        err.textContent = ""; btn.disabled = true;
        try {
          const r = await api("/api/open", { method: "POST", body: { name: nameIn.value, desc: descIn.value } });
          rememberOpen({ id: r.roomId, title: r.title, desc: descIn.value.trim(), owner: S.me.id, members: 1 });
          S.chats.set(r.roomId, { roomId: r.roomId, kind: "open", title: r.title, peerId: null, lastText: "", lastSender: "", lastAt: Date.now(), lastSeq: 0, unread: 0 });
          saveChats();
          S.openCache.clear();
          close();
          go("#/room/" + encodeURIComponent(r.roomId));
        } catch (ex) { err.textContent = ex.message; btn.disabled = false; }
      } },
        h("label", { class: "field" }, h("span", null, "방 이름"), nameIn),
        h("label", { class: "field" }, h("span", null, "소개 (선택)"), descIn),
        err, btn));
  }

  function joinOpenSheet(r) {
    let close;
    const btn = h("button", { class: "btn primary", type: "button", onclick: async () => {
      btn.disabled = true;
      try {
        const res = await api("/api/open/join", { method: "POST", body: { roomId: r.id } });
        rememberOpen(res.room);
        if (!S.chats.has(r.id)) S.chats.set(r.id, { roomId: r.id, kind: "open", title: res.room.title, peerId: null, lastText: "", lastSender: "", lastAt: Date.now(), lastSeq: 0, unread: 0 });
        saveChats();
        S.openCache.clear();
        close();
        go("#/room/" + encodeURIComponent(r.id));
      } catch (e) { toast(e.message); btn.disabled = false; }
    } }, "참여하기");
    close = openSheet(
      r.cover ? h("div", { class: "open-banner", style: `background-image:url("${r.cover.replace(/"/g, "%22")}")` }) : null,
      h("div", { class: "profile" },
        openAvatar(r.cover, 84),
        h("div", { class: "name" }, r.title),
        r.desc ? h("div", { class: "status" }, r.desc) : null,
        h("span", { class: "id-chip" }, `${r.members || 0}명 참여 중`)),
      h("div", { class: "sheet-actions" }, btn));
  }

  // 오픈채팅방 정보 (방장은 내보내기·방 설정)
  function openRoomSheet(R) {
    let close;
    const amOwner = R.owner === S.me.id;
    const ids = Object.keys(R.names).sort((a, b) => (a === R.owner ? -1 : b === R.owner ? 1 : a === S.me.id ? -1 : b === S.me.id ? 1 : (R.names[a] || "").localeCompare(R.names[b] || "", "ko")));
    const memberRow = (id) => {
      const u = userOf(id) || { id, name: R.names[id] };
      const kick = amOwner && id !== S.me.id ? h("button", { class: "kick-btn", type: "button", onclick: async (e) => {
        e.stopPropagation();
        if (!(await askConfirm({ title: `${u.name || id}님을 내보낼까요?`, message: "내보낸 사람은 이 방에 다시 들어올 수 없어요.", ok: "내보내기" }))) return;
        try {
          await api("/api/open/kick", { method: "POST", body: { roomId: R.id, id } });
          toast(`${u.name || id}님을 내보냈어요`);
          close();
        } catch (ex) { toast(ex.message); }
      } }, "내보내기") : null;
      return h("div", { class: "row member-row" },
        h("button", { class: "member-open", type: "button", onclick: () => { close(); setTimeout(() => openUserProfile(id), 220); } },
          avatar(u, 40, { online: id === S.me.id || !!R.online[id], me: id === S.me.id }),
          h("div", { class: "row-main" },
            h("span", { class: "row-name" }, (u.name || R.names[id]) + (id === S.me.id ? " (나)" : ""), id === R.owner ? h("span", { class: "owner-badge" }, icon("crown", 12, 2.2), "방장") : null),
            h("span", { class: "row-sub" }, "@" + id))),
        kick);
    };
    close = openSheet(
      R.cover ? h("div", { class: "open-banner", style: `background-image:url("${R.cover.replace(/"/g, "%22")}")` }) : null,
      h("div", { class: "profile" }, openAvatar(R.cover, 72), h("div", { class: "name" }, R.title),
        R.desc ? h("div", { class: "status" }, R.desc) : null,
        h("span", { class: "id-chip" }, `오픈채팅 · ${ids.length}명`)),
      amOwner ? h("div", { class: "sheet-actions" },
        h("button", { class: "btn primary", type: "button", onclick: () => { close(); setTimeout(() => openRoomSettings(R), 220); } }, icon("settings", 18), "방 설정")) : null,
      h("h3", { class: "sheet-sub" }, "참여자"),
      ids.map(memberRow),
      h("div", { class: "sheet-actions", style: "margin-top:12px" },
        h("button", { class: "btn danger", type: "button", onclick: async () => {
          const msg = amOwner && ids.length > 1 ? "방장은 가장 먼저 들어온 사람에게 넘어가요." : "대화 내용이 목록에서 사라져요.";
          if (!(await askConfirm({ title: `'${R.title}' 방에서 나갈까요?`, message: msg, ok: "나가기" }))) return;
          try {
            await api("/api/open/leave", { method: "POST", body: { roomId: R.id } });
            S.chats.delete(R.id); saveChats(); S.openCache.clear();
            close();
            go("#/open");
          } catch (e) { toast(e.message); }
        } }, icon("leave", 18), "방 나가기")));
  }

  function openRoomSettings(R) {
    let close;
    const nameIn = h("input", { maxlength: "30", value: R.title || "", required: true });
    const descIn = h("input", { maxlength: "120", value: R.desc || "", placeholder: "방 소개" });
    const pick = h("input", { type: "file", accept: "image/*", class: "sr-only", tabindex: "-1", "aria-hidden": "true" });
    const err = h("p", { class: "err", role: "alert" });
    let newCover = null, removeCover = false;
    const prevBox = h("div", { class: "bg-preview" });
    const drawPrev = () => {
      const src = newCover ? newCover.url : removeCover ? "" : R.cover;
      prevBox.style.backgroundImage = src ? `url("${src.replace(/"/g, "%22")}")` : "";
      prevBox.classList.toggle("empty", !src);
      if (src) prevBox.replaceChildren(); else prevBox.replaceChildren(h("span", null, "배경 없음"));
      rm.hidden = !src;
    };
    pick.addEventListener("change", async () => {
      const f = pick.files && pick.files[0]; pick.value = "";
      if (!f) return;
      try { const blob = await cropCover(f); if (!blob) return; if (newCover) URL.revokeObjectURL(newCover.url); newCover = { blob, url: URL.createObjectURL(blob) }; removeCover = false; drawPrev(); }
      catch (e) { toast(e.message || "사진을 열지 못했어요"); }
    });
    const rm = h("button", { class: "btn secondary", type: "button", onclick: () => { if (newCover) URL.revokeObjectURL(newCover.url); newCover = null; removeCover = true; drawPrev(); } }, "배경 지우기");
    const save = h("button", { class: "btn primary", type: "submit" }, "저장");
    close = openSheet(h("h2", null, "방 설정"),
      h("form", { class: "stack", onsubmit: async (e) => {
        e.preventDefault();
        err.textContent = ""; save.disabled = true; save.textContent = "저장 중…";
        try {
          if (newCover) await uploadBlob(`/api/open/cover?room=${encodeURIComponent(R.id)}`, newCover.blob, "room-bg.jpg");
          const body = { roomId: R.id, name: nameIn.value, desc: descIn.value };
          if (removeCover) body.cover = "";
          await api("/api/open/update", { method: "POST", body });
          S.openCache.clear();
          if (newCover) URL.revokeObjectURL(newCover.url);
          toast("방 설정을 저장했어요");
          close();
        } catch (ex) { err.textContent = ex.message; save.disabled = false; save.textContent = "저장"; }
      } },
        h("label", { class: "field" }, h("span", null, "방 이름"), nameIn),
        h("label", { class: "field" }, h("span", null, "소개"), descIn),
        h("div", { class: "field" }, h("span", null, "방 배경"), prevBox,
          h("div", { class: "bg-actions" }, h("button", { class: "btn secondary", type: "button", onclick: () => pick.click() }, icon("photo", 18), "사진 고르기"), rm)),
        pick, err, save));
    drawPrev();
  }

  // 이미지 불러오기 (사진 방향 보정 포함)
  async function loadImage(file) {
    if (window.createImageBitmap) {
      try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch {}
    }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = "async";
      img.src = url;
      await img.decode();
      return img;
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }

  const canvasBlob = (c, type, q) => new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("이미지를 만들지 못했어요"))), type, q));

  async function squareImage(file, size) {
    const img = await loadImage(file);
    const w = img.width, hgt = img.height, s = Math.min(w, hgt);
    const c = document.createElement("canvas");
    c.width = c.height = size;
    c.getContext("2d").drawImage(img, (w - s) / 2, (hgt - s) / 2, s, s, 0, 0, size, size);
    return canvasBlob(c, "image/jpeg", 0.88);
  }

  // 사진은 보내기 전에 적당한 크기로 줄여요 (긴 쪽 2048px)
  async function prepareImage(file) {
    if (file.type === "image/gif") {
      const img = await loadImage(file);
      return { blob: file, w: img.width, h: img.height, mime: "image/gif", name: file.name };
    }
    const img = await loadImage(file);
    const scale = Math.min(1, 2048 / Math.max(img.width, img.height));
    const w = Math.round(img.width * scale), hgt = Math.round(img.height * scale);
    const c = document.createElement("canvas");
    c.width = w; c.height = hgt;
    c.getContext("2d").drawImage(img, 0, 0, w, hgt);
    let blob = await canvasBlob(c, "image/jpeg", 0.85);
    let mime = "image/jpeg";
    if (scale === 1 && /^image\/(jpeg|png|webp)$/.test(file.type) && file.size < blob.size) { blob = file; mime = file.type; }
    const name = (file.name || "photo").replace(/\.[^.]+$/, "") + (mime === "image/jpeg" ? ".jpg" : mime === "image/png" ? ".png" : ".webp");
    return { blob, w, h: hgt, mime, name };
  }

  function videoSize(file) {
    return new Promise((res) => {
      const v = document.createElement("video");
      const url = URL.createObjectURL(file);
      const done = (w, hgt) => { URL.revokeObjectURL(url); res({ w, h: hgt }); };
      v.preload = "metadata";
      v.onloadedmetadata = () => done(v.videoWidth, v.videoHeight);
      v.onerror = () => done(0, 0);
      setTimeout(() => done(0, 0), 4000);
      v.src = url;
    });
  }

  // 업로드 (진행률 표시용으로 XHR 사용)
  function uploadBlob(path, blob, name, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", S.api + path);
      xhr.setRequestHeader("Authorization", "Bearer " + S.token);
      xhr.setRequestHeader("Content-Type", blob.type || "application/octet-stream");
      xhr.setRequestHeader("X-File-Name", encodeURIComponent(name || "file"));
      if (onProgress) xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
      xhr.onload = () => {
        let data = {};
        try { data = JSON.parse(xhr.responseText); } catch {}
        if (xhr.status >= 200 && xhr.status < 300) resolve(data);
        else reject(new Error(data.error || "올리지 못했어요 (" + xhr.status + ")"));
      };
      xhr.onerror = () => reject(new Error("인터넷 연결을 확인해 주세요"));
      xhr.send(blob);
    });
  }

  function fmtSize(n) {
    if (n < 1024) return n + "B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + "KB";
    return (n / 1024 / 1024).toFixed(1) + "MB";
  }

  const MAX_FILE = 25 * 1024 * 1024;

  // ---------- 채팅방 ----------
  function enterRoom(rid) {
    if (S.room) leaveRoom();
    const chat = S.chats.get(rid) || { roomId: rid, title: "", peerId: null };
    const R = {
      id: rid,
      title: chat.title,
      peerId: chat.peerId,
      names: {},
      readSeq: {},
      online: {},
      present: [],
      msgs: [],
      pending: new Map(LS.get("pending." + rid, []).map((m) => [m.cid, m])),
      peerTyping: false,
      hasMore: false,
      loadingMore: false,
      connected: false,
      typingOn: false,
      loaded: false,
      seen: new Set(),
      kind: chat.kind || (rid.startsWith("g.") ? "group" : rid.startsWith("o.") ? "open" : "dm"),
      typers: new Map(),
      lastSeen: {},
      hidden: new Set((LS.get("hidden." + rid, []) || []).map(String)),
      selecting: null,
      media: new Map(),
      localUrls: new Map(),
    };
    S.room = R;

    // 화면
    R.nameEl = h("span", { class: "name" }, R.title || "대화");
    R.stateEl = h("span", { class: "state" });
    R.avatarSlot = h("span", { class: "who-av" }, R.kind === "open" ? openAvatar(roomCover(rid), 56) : R.kind === "group" ? groupAvatar(56) : avatar(userOf(R.peerId) || { id: R.peerId || rid, name: R.title || "?" }, 56));
    R.inner = h("div", { class: "msgs-inner" });
    R.list = h("div", { class: "msgs", role: "log", "aria-label": "메시지" }, R.inner);
    R.typingWho = h("span", { class: "typing-who" });
    R.typingRow = h("div", { class: "typing-row", "aria-live": "polite" },
      h("div", { class: "typing", "aria-label": "입력 중" }, h("span"), h("span"), h("span")), R.typingWho);
    R.connBar = h("div", { class: "conn-bar", style: "display:none" }, "연결하는 중…");
    R.input = h("textarea", { rows: "1", "aria-label": "메시지 입력", placeholder: "메시지 입력", enterkeyhint: "send" });
    // 보내기 버튼은 입력창 안 오른쪽에: 글자를 쓰면 톡 나타나고, 비우면 사라져요 (아이메시지처럼)
    R.sendBtn = h("button", { class: "send", type: "button", "aria-label": "보내기", disabled: true }, icon("send", 18, 2.8));

    R.input.addEventListener("input", () => {
      autoGrow(R.input);
      R.sendBtn.disabled = !R.input.value.trim();
      typingPing();
    });
    R.input.addEventListener("keydown", (e) => {
      const coarse = window.matchMedia("(pointer: coarse)").matches;
      if (e.key === "Enter" && !e.shiftKey && !coarse && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        sendCurrent();
      }
    });
    R.input.addEventListener("blur", () => setTyping(false));
    R.sendBtn.addEventListener("mousedown", (e) => e.preventDefault()); // 키보드가 내려가지 않게
    R.sendBtn.addEventListener("click", sendCurrent);
    R.list.addEventListener("scroll", () => {
      if (R.list.scrollTop < 60) loadMore();
    }, { passive: true });
    // 말풍선 꾹 누르기 → 반응·메뉴 (PC는 오른쪽 클릭)
    R.list.addEventListener("pointerdown", (e) => {
      if (R.selecting || e.button !== 0) return;
      const bw = e.target.closest && e.target.closest(".bwrap");
      if (!bw) return;
      const x0 = e.clientX, y0 = e.clientY;
      clearTimeout(R.lpTimer);
      bw.classList.add("pressing");
      const cleanup = () => {
        clearTimeout(R.lpTimer);
        bw.classList.remove("pressing");
        R.list.removeEventListener("pointermove", move);
        R.list.removeEventListener("pointerup", cleanup);
        R.list.removeEventListener("pointercancel", cleanup);
      };
      const move = (ev) => { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) cleanup(); };
      R.list.addEventListener("pointermove", move);
      R.list.addEventListener("pointerup", cleanup);
      R.list.addEventListener("pointercancel", cleanup);
      R.lpTimer = setTimeout(() => {
        cleanup();
        R.lpFired = Date.now();
        if (navigator.vibrate) try { navigator.vibrate(10); } catch {}
        openMsgMenu(R, bw);
      }, 420);
    });
    R.list.addEventListener("click", (e) => {
      if (R.lpFired && Date.now() - R.lpFired < 700) { e.preventDefault(); e.stopPropagation(); }
    }, true);
    R.list.addEventListener("contextmenu", (e) => {
      const bw = e.target.closest && e.target.closest(".bwrap");
      e.preventDefault();
      if (bw && !R.selecting) openMsgMenu(R, bw);
    });

    // 머리말과 입력창은 반투명 유리처럼 메시지 위에 떠 있어요
    // 상단 줄 없이: 왼쪽 위 떠 있는 뒤로 버튼 + 가운데 프로필 사진과 유리 이름표 (아이메시지처럼)
    const head = h("header", { class: "room-head" },
      h("a", { class: "icon-btn back glass", href: "#/" + (S.sideView || "chats"), "aria-label": "뒤로", onclick: (e) => {
        e.preventDefault();
        S.uiNav = Date.now();
        // 목록에서 들어온 거면 기록을 되돌려서, 나중에 밀어서 뒤로 가기가 채팅방으로 다시 오지 않게
        if (S.canGoBack) history.back(); else location.replace("#/" + (S.sideView || "chats"));
      } }, icon("back", 22, 2.4)),
      h("button", { class: "room-who", type: "button", "aria-label": "대화 정보", onclick: roomInfoSheet },
        R.avatarSlot,
        h("span", { class: "room-title glass" },
          h("span", { class: "name-line" }, R.nameEl, icon("chev", 12, 2.8)),
          R.stateEl)));
    const fade = h("div", { class: "room-fade", "aria-hidden": "true" });
    R.photoInput = h("input", { type: "file", accept: "image/*,video/*", multiple: true, class: "sr-only", tabindex: "-1", "aria-hidden": "true" });
    R.fileInput = h("input", { type: "file", multiple: true, class: "sr-only", tabindex: "-1", "aria-hidden": "true" });
    for (const inp of [R.photoInput, R.fileInput]) {
      inp.addEventListener("change", () => {
        const list = [...(inp.files || [])];
        inp.value = "";
        for (const f of list.slice(0, 10)) sendFile(f);
      });
    }
    // 입력줄 배경 없이 세 요소(+, 입력창, 보내기)가 각각 유리 알약으로 떠 있어요
    const composer = h("div", { class: "composer" },
      h("button", { class: "icon-btn attach-btn glass", type: "button", "aria-label": "사진·파일 보내기", onclick: attachSheet }, icon("plus", 22)),
      h("label", { class: "input-wrap glass" }, R.input, R.sendBtn),
      R.photoInput, R.fileInput);
    R.doneBtn = h("button", { class: "done-btn glass", type: "button", onclick: () => exitSelect(R) }, "완료");
    R.selConfirm = h("button", { class: "sel-confirm glass", type: "button", onclick: () => deleteSelected(R) }, "");
    R.selBar = h("div", { class: "sel-bar" },
      h("button", { class: "icon-btn glass", type: "button", "aria-label": "선택한 메시지 삭제", onclick: () => {
        if (!R.selecting || !R.selecting.size) return;
        R.selConfirm.textContent = `${R.selecting.size}개의 메시지 삭제`;
        R.selBar.classList.toggle("confirming");
      } }, icon("trash", 22, 2)),
      R.selConfirm,
      h("button", { class: "icon-btn glass", type: "button", "aria-label": "선택한 메시지 공유", onclick: () => shareSelected(R) }, icon("share", 22, 2)));
    R.el = h("div", { class: "room" + (S.shell.main.querySelector(".room") ? " swap" : "") }, R.list, fade, head, R.connBar, composer, R.doneBtn, R.selBar);
    S.shell.main.replaceChildren(R.el);
    if (R.kind === "open" && S.openInfo[rid]) applyOpenMeta(R, S.openInfo[rid]);
    if ("ResizeObserver" in window) {
      R.ro = new ResizeObserver(() => {
        const stick = nearBottom(R);
        R.el.style.setProperty("--head-h", head.offsetHeight + "px");
        R.el.style.setProperty("--comp-h", composer.offsetHeight + "px");
        if (stick) R.list.scrollTop = R.list.scrollHeight;
      });
      R.ro.observe(head);
      R.ro.observe(composer);
    }

    renderMessages(true);
    updateHeader();
    updateTitle();
    R.headerTimer = setInterval(updateHeader, 30000);

    R.live = new Live(`${wsBase()}/ws/room/${encodeURIComponent(rid)}?token=${encodeURIComponent(S.token)}`, onRoomMessage, (open) => {
      R.connected = open;
      clearTimeout(R.connTimer);
      if (open) R.connBar.style.display = "none";
      else R.connTimer = setTimeout(() => { if (!R.connected && S.room === R) R.connBar.style.display = ""; }, 1500);
    });
    R.connTimer = setTimeout(() => { if (!R.connected && S.room === R) R.connBar.style.display = ""; }, 1500);
    if (!window.matchMedia("(pointer: coarse)").matches) setTimeout(() => R.input.focus(), 50);
  }

  function leaveRoom() {
    const R = S.room;
    if (!R) return;
    setTyping(false);
    clearTimeout(R.connTimer);
    for (const t of R.typers.values()) clearTimeout(t);
    clearInterval(R.headerTimer);
    clearTimeout(R.typingTimer);
    if (R.live) R.live.close();
    if (R.ro) R.ro.disconnect();
    S.room = null;
  }

  function autoGrow(ta) {
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 120) + "px";
  }

  // 글자 메시지만 기기에 남겨 둬요 (사진·파일은 다시 올려야 해서 제외)
  function savePending(R) { LS.set("pending." + R.id, [...R.pending.values()].filter((m) => !m.kind || m.kind === "text")); }

  function attachSheet() {
    const R = S.room;
    if (!R) return;
    let close;
    close = openSheet(
      h("h2", null, "보내기"),
      h("div", { class: "attach-grid" },
        h("button", { class: "attach", type: "button", onclick: () => { close(); R.photoInput.click(); } }, h("span", { class: "attach-ic" }, icon("photo", 26, 1.8)), "사진·동영상"),
        h("button", { class: "attach", type: "button", onclick: () => { close(); R.fileInput.click(); } }, h("span", { class: "attach-ic" }, icon("file", 26, 1.8)), "파일")),
      h("p", { class: "hint", style: "margin-top:14px" }, "한 번에 10개, 파일 하나에 25MB까지 보낼 수 있어요."));
  }

  async function sendFile(file) {
    const R = S.room;
    if (!R) return;
    let kind = /^image\/(jpeg|png|gif|webp|heic|heif|avif)$/.test(file.type) ? "image" : /^video\//.test(file.type) ? "video" : "file";
    let blob = file, w = 0, hgt = 0, mime = file.type || "application/octet-stream", name = file.name || "file";
    try {
      if (kind === "image") ({ blob, w, h: hgt, mime, name } = await prepareImage(file));
      else if (kind === "video") ({ w, h: hgt } = await videoSize(file));
    } catch {
      kind = "file"; // 브라우저가 못 여는 사진(예: HEIC)은 파일로 보내요
    }
    if (blob.size > MAX_FILE) { toast(`${name}: 25MB까지 보낼 수 있어요`); return; }
    const localUrl = URL.createObjectURL(blob);
    const m = { cid: newCid(), sender: S.me.id, kind, at: Date.now(), pending: true, progress: 0,
      meta: { url: localUrl, name, size: blob.size, mime, w, h: hgt }, blob };
    R.pending.set(m.cid, m);
    renderMessages(true);
    await uploadPending(R, m);
  }

  async function uploadPending(R, m) {
    m.failed = false;
    m.progress = 0;
    renderMessages(false);
    try {
      let last = 0;
      const res = await uploadBlob("/api/files?room=" + encodeURIComponent(R.id), m.blob, m.meta.name, (p) => {
        m.progress = p;
        if (p - last > 0.04 || p === 1) { last = p; updateProgress(R, m); }
      });
      R.localUrls.set(res.url, m.meta.url);
      m.remote = { url: res.url, name: res.name, size: res.size, mime: res.mime, w: m.meta.w, h: m.meta.h };
      m.uploaded = true;
      R.live.send({ t: "send", cid: m.cid, kind: m.kind, meta: m.remote });
      renderMessages(false);
    } catch (e) {
      m.failed = true;
      toast(e.message);
      renderMessages(false);
    }
  }

  function updateProgress(R, m) {
    const bar = R.inner.querySelector(`[data-cid="${CSS.escape(m.cid)}"] .progress i`);
    if (bar) bar.style.width = Math.round(m.progress * 100) + "%";
  }

  function newCid() { return S.me.id + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7); }

  function sendCurrent() {
    const R = S.room;
    if (!R) return;
    const text = R.input.value.replace(/\s+$/, "");
    if (!text.trim()) return;
    const m = { cid: newCid(), sender: S.me.id, kind: "text", text, at: Date.now(), pending: true };
    R.pending.set(m.cid, m);
    savePending(R);
    R.input.value = "";
    autoGrow(R.input);
    R.sendBtn.disabled = true;
    setTyping(false);
    R.live.send({ t: "send", cid: m.cid, text: m.text });
    renderMessages(true);
    // 보내기 버튼 살짝 튀어 오르기 + 진동(안드로이드)
    R.sendBtn.classList.remove("fly");
    void R.sendBtn.offsetWidth;
    R.sendBtn.classList.add("fly");
    if (navigator.vibrate) try { navigator.vibrate(8); } catch {}
  }

  function typingPing() {
    const R = S.room;
    if (!R) return;
    if (!R.input.value.trim()) { setTyping(false); return; }
    if (!R.typingOn) setTyping(true);
    clearTimeout(R.typingTimer);
    R.typingTimer = setTimeout(() => setTyping(false), 3500);
  }

  function setTyping(on) {
    const R = S.room;
    if (!R || R.typingOn === on) return;
    R.typingOn = on;
    if (!on) clearTimeout(R.typingTimer);
    if (R.live) R.live.send({ t: "typing", on });
  }

  function lastSeq(R) { return R.msgs.length ? R.msgs[R.msgs.length - 1].seq : 0; }

  function markRead() {
    const R = S.room;
    if (!R || document.visibilityState !== "visible") return;
    const seq = lastSeq(R);
    if (seq && (R.readSeq[S.me.id] || 0) < seq) {
      R.readSeq[S.me.id] = seq;
      R.live.send({ t: "read", seq });
    }
    const c = S.chats.get(R.id);
    if (c && c.unread) { c.unread = 0; saveChats(); updateTitle(); }
  }

  function insertMsg(R, m) {
    if (R.msgs.some((x) => x.seq === m.seq)) return false;
    let i = R.msgs.length;
    while (i > 0 && R.msgs[i - 1].seq > m.seq) i--;
    R.msgs.splice(i, 0, m);
    return true;
  }

  function onRoomMessage(d) {
    const R = S.room;
    if (!R) return;
    if (d.t === "init") {
      R.names = {};
      R.readSeq = {};
      for (const m of d.members) { R.names[m.id] = m.name; R.readSeq[m.id] = m.readSeq; }
      R.kind = (d.room && d.room.kind) || R.kind;
      ensureUsers(d.members.map((m) => m.id));
      if (R.kind === "open") {
        applyOpenMeta(R, d.room || {});
      } else if (R.kind === "group") {
        R.title = (d.room && d.room.title) || R.title;
        R.nameEl.textContent = R.title;
        R.avatarSlot.replaceChildren(groupAvatar(56));
      } else {
        const peer = d.members.find((m) => m.id !== S.me.id);
        if (peer) {
          R.peerId = peer.id;
          R.title = peer.name;
          R.nameEl.textContent = peer.name;
          R.avatarSlot.replaceChildren(avatar(userOf(peer.id) || peer, 56));
        }
      }
      R.present = d.present || [];
      R.msgs = d.messages.slice();
      for (const m of R.msgs) R.seen.add(msgKey(m));
      for (const m of R.pending.values()) R.seen.add(msgKey(m));
      R.loaded = true;
      R.hasMore = d.messages.length >= 60;
      // 확인 못 받은 메시지: 이미 저장된 건 정리하고 나머지는 다시 보내기
      for (const m of R.msgs) if (m.sender === S.me.id && R.pending.has(m.cid)) R.pending.delete(m.cid);
      for (const m of R.pending.values()) {
        if (!m.kind || m.kind === "text") R.live.send({ t: "send", cid: m.cid, text: m.text });
        else if (m.uploaded) R.live.send({ t: "send", cid: m.cid, kind: m.kind, meta: m.remote });
      }
      savePending(R);
      renderMessages(true);
      updateHeader();
      markRead();
      return;
    }
    if (d.t === "msg") {
      const m = d.m;
      const mine = m.sender === S.me.id;
      if (mine && R.pending.has(m.cid)) {
        const p = R.pending.get(m.cid);
        if (p.blob && R.media.has(p.cid)) R.media.set(msgKey(m), R.media.get(p.cid)); // 올린 사진을 그대로 이어서 보여 줘요
        R.pending.delete(m.cid);
        savePending(R);
      }
      insertMsg(R, m);
      if ((R.readSeq[m.sender] || 0) < m.seq) R.readSeq[m.sender] = m.seq;
      if (!mine && R.typers.has(m.sender)) { clearTimeout(R.typers.get(m.sender)); R.typers.delete(m.sender); showTyping(); }
      renderMessages(mine || nearBottom(R));
      updateHeader();
      if (!mine) markRead();
      return;
    }
    if (d.t === "read") {
      if ((R.readSeq[d.uid] || 0) < d.seq) { R.readSeq[d.uid] = d.seq; renderMessages(false); }
      return;
    }
    if (d.t === "typing") {
      if (d.uid === S.me.id) return;
      clearTimeout(R.typers.get(d.uid));
      if (d.on) R.typers.set(d.uid, setTimeout(() => { R.typers.delete(d.uid); showTyping(); }, 6000));
      else R.typers.delete(d.uid);
      showTyping();
      return;
    }
    if (d.t === "meta") { if (R.kind === "open") applyOpenMeta(R, d.room || {}); return; }
    if (d.t === "kicked") {
      toast("방장이 이 방에서 내보냈어요");
      S.chats.delete(R.id); saveChats();
      go("#/open");
      return;
    }
    if (d.t === "react") {
      const m = R.msgs.find((x) => x.seq === d.seq);
      if (m) {
        m.reactions = { ...(m.reactions || {}) };
        if (d.emoji) m.reactions[d.uid] = d.emoji; else delete m.reactions[d.uid];
        renderMessages(false);
      }
      return;
    }
    if (d.t === "unsent") {
      const m = R.msgs.find((x) => x.seq === d.seq);
      if (m) { m.kind = "unsent"; m.text = ""; m.reactions = {}; renderMessages(false); }
      return;
    }
    if (d.t === "members") {
      const names = {};
      for (const m of d.members) {
        names[m.id] = m.name;
        if (!(m.id in R.readSeq) || R.readSeq[m.id] < m.readSeq) R.readSeq[m.id] = m.readSeq;
      }
      R.names = names;
      ensureUsers(d.members.map((m) => m.id));
      updateHeader();
      renderMessages(false);
      return;
    }
    if (d.t === "presence") { R.present = d.present; updateHeader(); return; }
    if (d.t === "online") {
      R.online = d.online; R.lastSeen = d.lastSeen || {}; updateHeader();
      if (pfPage && pfPage.refresh && pfPage.key in R.online) pfPage.refresh();
      return;
    }
    if (d.t === "history") {
      const before = R.list.scrollHeight - R.list.scrollTop;
      let added = 0;
      for (const m of d.messages) { R.seen.add(msgKey(m)); if (insertMsg(R, m)) added++; }
      R.hasMore = d.messages.length >= 50;
      R.loadingMore = false;
      drawMessages(false);
      R.list.scrollTop = R.list.scrollHeight - before;
      if (!added) R.hasMore = false;
    }
  }

  function roomInfoSheet() {
    const R = S.room;
    if (!R) return;
    if (R.kind === "open") return openRoomSheet(R);
    if (R.kind !== "group") {
      return openUserProfile(R.peerId);
    }
    let close;
    const ids = Object.keys(R.names).sort((a, b) => (a === S.me.id ? -1 : b === S.me.id ? 1 : (R.names[a] || "").localeCompare(R.names[b] || "", "ko")));
    close = openSheet(
      h("div", { class: "profile" }, groupAvatar(72), h("div", { class: "name" }, R.title), h("div", { class: "status" }, `참여자 ${ids.length}명`)),
      h("div", { class: "sheet-actions" },
        h("button", { class: "btn primary", type: "button", onclick: () => { close(); groupSheet({ roomId: R.id, exclude: ids }); } }, icon("addFriend", 18), "친구 초대")),
      h("h3", { class: "sheet-sub" }, "참여자"),
      ids.map((id) => {
        const u = userOf(id) || { id, name: R.names[id] };
        const on = id === S.me.id || !!R.online[id];
        return h("button", { class: "row", type: "button", onclick: () => { close(); setTimeout(() => openUserProfile(id), 220); } }, avatar(u, 40, { online: on, me: id === S.me.id }),
          h("div", { class: "row-main" }, h("span", { class: "row-name" }, (u.name || R.names[id]) + (id === S.me.id ? " (나)" : "")), h("span", { class: "row-sub" }, "@" + id)));
      }),
      h("div", { class: "sheet-actions", style: "margin-top:12px" },
        h("button", { class: "btn danger", type: "button", onclick: async () => {
          if (!(await askConfirm({ title: `'${R.title}' 그룹에서 나갈까요?`, message: "대화 내용이 목록에서 사라져요.", ok: "나가기" }))) return;
          try {
            await api("/api/groups/leave", { method: "POST", body: { roomId: R.id } });
            S.chats.delete(R.id);
            saveChats();
            close();
            go("#/chats");
          } catch (e) { toast(e.message); }
        } }, icon("leave", 18), "그룹 나가기")));
  }

  // 사진 크게 보기
  function openViewer(url, name, isVideo) {
    const prev = document.activeElement;
    const media = isVideo
      ? h("video", { src: url, controls: true, playsinline: true, autoplay: true, class: "viewer-media" })
      : h("img", { src: url, alt: name || "사진", class: "viewer-media" });
    const back = h("div", { class: "viewer", role: "dialog", "aria-modal": "true", "aria-label": "사진 보기", onclick: (e) => { if (e.target === back || e.target === stage) close(); } });
    const stage = h("div", { class: "viewer-stage" }, media);
    function close() {
      back.classList.add("closing");
      document.removeEventListener("keydown", onKey);
      setTimeout(() => back.remove(), reduceMotion.matches ? 0 : 200);
      if (prev && prev.focus) try { prev.focus(); } catch {}
    }
    function onKey(e) { if (e.key === "Escape") close(); }
    back.append(
      h("div", { class: "viewer-bar" },
        h("button", { class: "icon-btn viewer-btn", type: "button", "aria-label": "닫기", onclick: close }, icon("close", 22)),
        h("a", { class: "icon-btn viewer-btn", href: url, download: name || "", target: "_blank", rel: "noopener", "aria-label": "저장" }, icon("download", 22))),
      stage);
    document.addEventListener("keydown", onKey);
    document.body.append(back);
  }

  // ---------- 말풍선 반응 · 꾹 누르기 메뉴 · 선택 ----------
  const QUICK_REACTIONS = ["❤️", "👍", "👎", "😂", "‼️", "❓"];
  const MORE_EMOJI = "😀 😁 😆 🥹 😊 😍 🥰 😘 😋 😎 🤩 🥳 😏 😮 😢 😭 😤 😡 🤯 😱 🤔 🫡 🤗 🙄 😴 🤤 😇 🤭 🫠 😬 👏 🙌 🙏 💪 👌 ✌️ 🤞 🫶 👀 🔥 ✨ 🎉 💯 ✅ ❌ 💔 💕 💖 🍀 🌈 ☀️ ⭐ 🍕 🍰 ☕ 🍺 🎂 🎁 ⚽ 🏀 🎮 🎵 📸 🐶 🐱".split(" ");

  function reactionBadge(m, mine) {
    const r = m.reactions || {};
    const vals = Object.values(r);
    if (!vals.length) return null;
    const uniq = [...new Set(vals)].slice(0, 3);
    const meToo = S.me && r[S.me.id];
    return h("span", { class: "react-badge glass" + (mine ? " left" : " right") + (meToo ? " me" : ""), "aria-label": `반응 ${vals.join(" ")}` },
      uniq.map((e) => h("span", null, e)), vals.length > 1 ? h("b", null, vals.length) : null);
  }

  function findMsg(R, key) {
    return R.msgs.find((m) => msgKey(m) === key) || [...R.pending.values()].find((m) => msgKey(m) === key);
  }

  function sendReaction(R, m, emoji) {
    const cur = (m.reactions || {})[S.me.id];
    const next = cur === emoji ? null : emoji;
    m.reactions = { ...(m.reactions || {}) };
    if (next) m.reactions[S.me.id] = next; else delete m.reactions[S.me.id];
    R.live.send({ t: "react", seq: m.seq, emoji: next });
    renderMessages(false);
  }

  let menuOpen = null;
  function openMsgMenu(R, bw) {
    if (menuOpen) return;
    const m = findMsg(R, bw.dataset.key);
    if (!m || m.pending || !m.seq || m.kind === "unsent") return;
    const mine = m.sender === S.me.id;
    const media = m.kind && m.kind !== "text";
    let meta = null;
    if (media) { try { meta = JSON.parse(m.text); } catch {} }
    // 누르는 동안 살짝 줄어든 상태라 원래 크기로 되돌려 계산해요
    const r0 = bw.getBoundingClientRect();
    const bwW = bw.offsetWidth, bwH = bw.offsetHeight;
    const rect = { left: r0.left + (r0.width - bwW) / 2, top: r0.top + (r0.height - bwH) / 2, width: bwW, height: bwH };
    rect.right = rect.left + bwW;
    const prev = document.activeElement;

    const close = () => {
      if (!menuOpen) return;
      menuOpen = null;
      document.removeEventListener("keydown", onKey);
      ov.classList.add("closing");
      setTimeout(() => ov.remove(), reduceMotion.matches ? 0 : 200);
      if (prev && prev.focus) try { prev.focus({ preventScroll: true }); } catch {}
    };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    const mine0 = (m.reactions || {})[S.me.id];
    const bar = h("div", { class: "mm-react glass", role: "toolbar", "aria-label": "반응 남기기" },
      QUICK_REACTIONS.map((e) => h("button", { type: "button", class: "mm-emo" + (mine0 === e ? " on" : ""), "aria-label": `${e} 반응`, onclick: () => { sendReaction(R, m, e); close(); } }, e)),
      h("button", { type: "button", class: "mm-emo more", "aria-label": "다른 이모지", onclick: () => { close(); emojiSheet((e) => sendReaction(R, m, e)); } }, icon("smile", 22, 1.8)));
    const item = (ic, label, fn, danger) => h("button", { type: "button", class: "mm-item" + (danger ? " danger" : ""), onclick: () => { close(); fn(); } }, h("span", null, label), icon(ic, 19, 1.9));
    const items = [];
    if (!media) items.push(item("copy", "복사", async () => {
      try { await navigator.clipboard.writeText(m.text); toast("복사했어요"); } catch { toast("복사하지 못했어요"); }
    }));
    if (media && meta) items.push(item("download", "저장", () => {
      const a = h("a", { href: meta.url, download: meta.name || "", target: "_blank", rel: "noopener" });
      document.body.append(a); a.click(); a.remove();
    }));
    items.push(item("select", "선택", () => enterSelect(R, m.seq)));
    if (mine) items.push(item("undo", "보내기 취소", () => R.live.send({ t: "unsend", seq: m.seq })));
    items.push(h("div", { class: "mm-sep" }));
    items.push(item("trash", "삭제", () => hideMsgs(R, [m.seq]), true));
    const menu = h("div", { class: "mm-menu glass", role: "menu" }, items);
    const clone = h("div", { class: "mm-clone msg " + (mine ? "mine" : "theirs") }, bw.firstChild.cloneNode(true));
    const ov = h("div", { class: "mm", role: "dialog", "aria-modal": "true", "aria-label": "메시지 메뉴", onclick: (e) => { if (e.target === ov) close(); } }, clone, bar, menu);
    document.body.append(ov);
    menuOpen = ov;
    document.addEventListener("keydown", onKey);

    // 위치: 말풍선 자리 그대로, 위에 반응 줄, 아래에 메뉴. 화면을 넘으면 전체를 올리거나 내려요.
    const vw = window.innerWidth, vh = window.innerHeight;
    const barW = bar.offsetWidth, barH = bar.offsetHeight, menuW = menu.offsetWidth, menuH = menu.offsetHeight;
    const gap = 10, edge = 10;
    let top = rect.top;
    const need = barH + gap + rect.height + gap + menuH;
    const safeTop = 50, safeBottom = vh - 20;
    if (top - gap - barH < safeTop) top = safeTop + barH + gap;
    if (top + rect.height + gap + menuH > safeBottom) top = Math.max(safeTop + barH + gap, safeBottom - menuH - gap - rect.height);
    if (need > safeBottom - safeTop) top = safeTop + barH + gap; // 아주 큰 사진
    const clampX = (x, w) => Math.max(edge, Math.min(vw - edge - w, x));
    clone.style.cssText = `left:${mine ? rect.left - 2 : rect.left}px;top:${rect.top}px;width:${rect.width + 2}px;--dy:${top - rect.top}px;transform-origin:${mine ? "right" : "left"} center`;
    const anchorX = mine ? rect.right : rect.left;
    bar.style.left = clampX(mine ? anchorX - barW : anchorX, barW) + "px";
    bar.style.top = top - gap - barH + "px";
    bar.style.transformOrigin = mine ? "right bottom" : "left bottom";
    menu.style.left = clampX(mine ? anchorX - menuW : anchorX, menuW) + "px";
    menu.style.top = Math.min(top + rect.height + gap, vh - menuH - 12) + "px";
    menu.style.transformOrigin = mine ? "right top" : "left top";
    requestAnimationFrame(() => ov.classList.add("show"));
    const first = bar.querySelector("button");
    if (first) first.focus({ preventScroll: true });
  }

  function emojiSheet(onPick) {
    let close;
    close = openSheet(
      h("h2", null, "반응 남기기"),
      h("div", { class: "emoji-grid" }, MORE_EMOJI.map((e) => h("button", { type: "button", class: "emoji-btn", "aria-label": e, onclick: () => { onPick(e); close(); } }, e))));
  }

  function hideMsgs(R, seqs) {
    for (const s of seqs) R.hidden.add(String(s));
    LS.set("hidden." + R.id, [...R.hidden].slice(-2000));
    toast(seqs.length > 1 ? `${seqs.length}개의 메시지를 지웠어요` : "메시지를 지웠어요");
    renderMessages(false);
  }

  function enterSelect(R, seq) {
    R.selecting = new Set(seq ? [seq] : []);
    R.el.classList.add("selecting");
    R.selBar.classList.remove("confirming");
    setTyping(false);
    R.input.blur();
    drawMessages(false);
  }

  function exitSelect(R) {
    R.selecting = null;
    R.el.classList.remove("selecting");
    R.selBar.classList.remove("confirming");
    drawMessages(false);
  }

  function toggleSelect(R, seq) {
    if (!R.selecting) return;
    if (R.selecting.has(seq)) R.selecting.delete(seq); else R.selecting.add(seq);
    R.selBar.classList.remove("confirming");
    drawMessages(false);
  }

  function deleteSelected(R) {
    if (!R.selecting || !R.selecting.size) return;
    const seqs = [...R.selecting];
    exitSelect(R);
    hideMsgs(R, seqs);
  }

  async function shareSelected(R) {
    if (!R.selecting || !R.selecting.size) return;
    const texts = R.msgs.filter((m) => R.selecting.has(m.seq)).map((m) => {
      if (!m.kind || m.kind === "text") return m.text;
      try { const x = JSON.parse(m.text); return `${x.name} ${x.url}`; } catch { return ""; }
    }).filter(Boolean).join("\n");
    try {
      if (navigator.share) await navigator.share({ text: texts });
      else { await navigator.clipboard.writeText(texts); toast("복사했어요. 원하는 곳에 붙여 넣으세요"); }
    } catch {}
  }

  function loadMore() {
    const R = S.room;
    if (!R || !R.hasMore || R.loadingMore || !R.msgs.length) return;
    if (R.live.send({ t: "history", before: R.msgs[0].seq })) R.loadingMore = true;
  }

  function nearBottom(R) { return R.list.scrollHeight - R.list.scrollTop - R.list.clientHeight < 120; }

  function showTyping() {
    const R = S.room;
    if (!R) return;
    const stick = nearBottom(R);
    const who = [...R.typers.keys()];
    R.typingRow.classList.toggle("show", who.length > 0);
    R.typingWho.textContent = isMulti(R.kind) && who.length
      ? who.slice(0, 2).map((id) => (userOf(id) || {}).name || R.names[id] || "누군가").join(", ") + (who.length > 2 ? ` 외 ${who.length - 2}명` : "") + "님이 입력 중"
      : "";
    if (stick) R.list.scrollTop = R.list.scrollHeight;
  }

  function updateHeader() {
    const R = S.room;
    if (!R) return;
    if (isMulti(R.kind)) {
      const n = Object.keys(R.names).length;
      R.stateEl.textContent = n ? `${n}명` : "";
      R.stateEl.className = "state";
      return;
    }
    const friend = friendById(R.peerId);
    const on = R.peerId in R.online ? !!R.online[R.peerId] : !!(friend && friend.online);
    const seen = R.lastSeen[R.peerId] || (friend && friend.lastSeen) || ((S.users.get(R.peerId) || {}).lastSeen) || 0;
    // 접속 중은 사진 오른쪽 아래 초록 동그라미로만. 마지막 접속은 상대 프로필 화면에서 보여줘요
    void seen;
    R.stateEl.textContent = "";
    R.stateEl.className = "state";
    const peerUser = userOf(R.peerId);
    if (peerUser && peerUser.avatar && !R.avatarSlot.querySelector("img")) R.avatarSlot.replaceChildren(avatar(peerUser, 56));
    const av = R.avatarSlot.querySelector(".avatar");
    if (av) {
      let dot = av.querySelector(".dot");
      if (on && !dot) av.append(h("span", { class: "dot", role: "img", "aria-label": "접속 중" }));
      else if (!on && dot) dot.remove();
    }
  }

  // 메시지 목록 그리기 (몇백 개 정도는 통째로 다시 그려도 충분히 빨라요)
  let renderQueued = null;
  function renderMessages(stickBottom) {
    if (renderQueued) { renderQueued.stick = renderQueued.stick || stickBottom; return; }
    renderQueued = { stick: stickBottom };
    requestAnimationFrame(() => {
      const opts = renderQueued;
      renderQueued = null;
      drawMessages(opts.stick);
    });
  }

  const msgKey = (m) => m.cid || "s" + m.seq;

  function skeletonBubbles() {
    const widths = [46, 62, 38, 70, 52, 34];
    return widths.map((w, i) => h("div", { class: "msg " + (i % 3 === 1 ? "mine" : "theirs") + " gap", "aria-hidden": "true" },
      h("span", { class: "sk bubble-sk", style: `width:${w}%` })));
  }

  function drawMessages(stickBottom) {
    const R = S.room;
    if (!R) return;
    const stick = stickBottom || nearBottom(R);
    if (!R.loaded && !R.pending.size) {
      R.inner.replaceChildren(...skeletonBubbles(), R.typingRow);
      R.list.scrollTop = R.list.scrollHeight;
      return;
    }
    const all = [...R.msgs.filter((m) => !R.hidden.has(String(m.seq))), ...[...R.pending.values()].filter((p) => !R.msgs.some((m) => m.cid === p.cid))];
    const others = Object.keys(R.names).filter((id) => id !== S.me.id);
    const group = isMulti(R.kind);
    const sel = R.selecting;
    const nodes = [];
    if (R.hasMore) nodes.push(h("div", { class: "loading-more" }, R.loadingMore ? "불러오는 중…" : "위로 올리면 이전 대화를 불러와요"));
    if (!all.length) nodes.push(h("div", { class: "empty fade-in" }, h("strong", null, group ? R.title : `${R.title || "친구"}님과의 대화`), "첫 메시지를 보내 보세요."));
    let prevDay = null;
    all.forEach((m, i) => {
      const dk = dayKey(m.at);
      if (dk !== prevDay) { nodes.push(h("div", { class: "day" }, dayLabel(m.at))); prevDay = dk; }
      const prev = all[i - 1];
      const next = all[i + 1];
      const mine = m.sender === S.me.id;
      if (m.kind === "system") {
        nodes.push(h("div", { class: "sys" }, m.text));
        return;
      }
      if (m.kind === "unsent") {
        const who = mine ? "" : ((userOf(m.sender) || {}).name || R.names[m.sender] || "상대") + "님이 ";
        nodes.push(h("div", { class: "sys unsent" }, `${who}메시지를 보내지 않았어요`));
        return;
      }
      const sameAsNext = next && next.sender === m.sender && dayKey(next.at) === dk && Math.floor(next.at / 60000) === Math.floor(m.at / 60000);
      const newGroup = !prev || prev.sender !== m.sender || dayKey(prev.at) !== dk || prev.kind === "system";
      const metaKids = [];
      if (mine) {
        if (m.failed) metaKids.push(h("button", { class: "retry", type: "button", onclick: () => uploadPending(R, m) }, icon("retry", 14, 2.4), "다시 보내기"));
        else if (m.pending) metaKids.push(h("span", { class: "time" }, "보내는 중"));
        else {
          const unreadBy = others.filter((id) => (R.readSeq[id] || 0) < m.seq).length;
          if (unreadBy) metaKids.push(h("span", { class: "rc", "aria-label": `${unreadBy}명 안 읽음` }, unreadBy));
        }
      }
      if (!sameAsNext && !m.pending) metaKids.push(h("span", { class: "time" }, clock(m.at)));
      const meta = metaKids.length ? h("div", { class: "meta" }, metaKids) : null;
      const key = msgKey(m);
      const inner = !m.kind || m.kind === "text" ? h("div", { class: "bubble" }, richText(m.text)) : mediaNode(R, m, key);
      const badge = reactionBadge(m, mine);
      const bubble = h("div", { class: "bwrap", "data-key": key }, inner, badge);
      const fresh = !R.seen.has(key);
      if (fresh) R.seen.add(key);
      const row = h("div", { class: "msg " + (mine ? "mine" : "theirs") + (m.pending ? " pending" : "") + (newGroup && i ? " gap" : "") + (fresh ? " pop" : "") + (group && !mine ? " in-group" : "") + (badge ? " has-react" : ""), "data-cid": m.cid || null },
        mine ? [meta, bubble] : [bubble, meta]);
      let node = row;
      if (group && !mine) {
        const u = userOf(m.sender) || { id: m.sender, name: R.names[m.sender] || "(나간 사람)" };
        node = h("div", { class: "msg-g" + (newGroup && i ? " gap" : "") },
          h("div", { class: "msg-av" }, newGroup ? avatar(u, 34) : null),
          h("div", { class: "msg-col" }, newGroup ? h("span", { class: "sender" }, u.name) : null, row));
      }
      if (sel && m.seq && !m.pending) {
        const on = sel.has(m.seq);
        node = h("div", { class: "sel-row" + (on ? " on" : ""), role: "checkbox", "aria-checked": String(on), tabindex: "0", onclick: () => toggleSelect(R, m.seq) },
          h("span", { class: "sel-box", "aria-hidden": "true" }, icon("check", 14, 3)), node);
      }
      nodes.push(node);
    });
    R.inner.replaceChildren(...nodes, R.typingRow);
    if (stick) R.list.scrollTop = R.list.scrollHeight;
  }

  // 사진·동영상·파일 말풍선 (한 번 만든 건 다시 써서 깜빡이지 않게)
  function mediaNode(R, m, key) {
    let meta = m.meta;
    if (!meta) { try { meta = JSON.parse(m.text); } catch { meta = {}; } }
    const pending = !!m.pending;
    const cached = R.media.get(key) || (m.cid && R.media.get(m.cid));
    let node = cached;
    if (!node) {
      const src = R.localUrls.get(meta.url) || meta.url;
      const ratio = meta.w && meta.h ? `aspect-ratio:${meta.w}/${meta.h};` : "";
      if (m.kind === "image") {
        node = h("button", { class: "media", type: "button", style: ratio, "aria-label": "사진 크게 보기", onclick: () => openViewer(src, meta.name) },
          h("img", { src, alt: "", loading: "lazy", decoding: "async", draggable: "false" }));
      } else if (m.kind === "video") {
        node = h("div", { class: "media", style: ratio || "aspect-ratio:16/9;" },
          h("video", { src: src + (src.startsWith("blob:") ? "" : "#t=0.1"), controls: true, playsinline: true, preload: "metadata" }));
      } else {
        node = h("a", { class: "file-card", href: src, download: meta.name || "", target: "_blank", rel: "noopener" },
          h("span", { class: "file-ic" }, icon("file", 22, 1.8)),
          h("span", { class: "file-text" }, h("span", { class: "file-name" }, meta.name || "파일"), h("span", { class: "file-size" }, fmtSize(meta.size || 0))),
          h("span", { class: "file-dl" }, icon("download", 18, 2)));
      }
      R.media.set(m.cid || key, node);
      if (m.cid && key !== m.cid) R.media.set(key, node);
    }
    node.classList.toggle("uploading", pending && !m.failed);
    let bar = node.querySelector(".progress");
    if (pending && !m.failed) {
      if (!bar) { bar = h("span", { class: "progress" }, h("i")); node.append(bar); }
      bar.firstChild.style.width = Math.round((m.progress || 0) * 100) + "%";
    } else if (bar) bar.remove();
    return node;
  }

  // ---------- 시작 ----------
  window.addEventListener("hashchange", render);
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest('a[href^="#/"]');
    if (a) S.uiNav = Date.now();
  }, true);
  document.addEventListener("visibilitychange", () => {
    sendVis();
    if (document.visibilityState === "visible") {
      if (S.hub) S.hub.nudge();
      if (S.room) { S.room.live.nudge(); markRead(); }
      if (S.token && S.sideView === "friends") loadFriends();
    }
  });
  window.addEventListener("online", () => { if (S.hub) S.hub.nudge(); if (S.room) S.room.live.nudge(); });

  window.addEventListener("pagehide", () => { if (S.hub) S.hub.send({ t: "vis", visible: false }); });
  if (touchDevice) {
    window.addEventListener("blur", sendVis);
    window.addEventListener("focus", sendVis);
  }

  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
    // 알림을 눌렀을 때 그 채팅방으로 이동
    navigator.serviceWorker.addEventListener("message", (e) => {
      if (e.data && e.data.t === "open" && typeof e.data.hash === "string") location.hash = e.data.hash;
    });
  }

  render();
  if (S.token) { loadFriends(); refreshMe(); syncPush(); }
})();
