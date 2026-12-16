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
    settings: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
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
    const el = h("span", {
      class: "avatar" + (opts.me ? " me" : ""),
      "aria-hidden": "true",
      style: `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.38)}px;` + (opts.me ? "" : `background:${bg};color:${fg};`),
    }, [...name][0]);
    if (opts.online) el.append(h("span", { class: "dot" }));
    return el;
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
    api: ((window.NOOK_CONFIG && window.NOOK_CONFIG.apiBase) || LS.get("api", "") || "").replace(/\/+$/, ""),
    token: LS.get("token"),
    me: LS.get("me"),
    friends: LS.get("friends", []),
    chats: new Map((LS.get("chats", []) || []).map((c) => [c.roomId, c])),
    chatsLoaded: LS.get("chats", null) !== null,
    friendsLoaded: LS.get("friends", null) !== null,
    prevUnread: new Map(),
    shell: null,
    sideView: "chats",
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
    for (const k of ["token", "me", "friends", "chats", "pushOn"]) LS.del(k);
    location.hash = "";
    render();
  }

  function sendVis() {
    if (S.hub) S.hub.send({ t: "vis", visible: document.visibilityState === "visible" });
  }

  function startHub() {
    if (S.hub || !S.token) return;
    S.hub = new Live(`${wsBase()}/ws/hub?token=${encodeURIComponent(S.token)}`, (d) => {
      if (d.t === "chats") {
        S.chatsLoaded = true;
        S.chats = new Map(d.chats.map((c) => [c.roomId, c]));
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
      } else if (d.t === "friends") {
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

  function pushCard() {
    const st = pushStatus();
    const card = h("div", { class: "card" }, h("h2", null, "알림"));
    const line = (text) => h("p", { class: "hint", style: "margin:0" }, text);
    if (st === "on") {
      const test = h("button", { class: "btn secondary", type: "button", onclick: async () => {
        test.disabled = true;
        try {
          const { sent } = await api("/api/push/test", { method: "POST" });
          toast(sent ? "테스트 알림을 보냈어요" : "보낼 기기가 없어요. 알림을 다시 켜 주세요");
          if (!sent) { LS.del("pushOn"); render(); }
        } catch (e) { toast(e.message); }
        test.disabled = false;
      } }, "테스트 알림 보내기");
      card.append(line("켜져 있어요. 앱을 보고 있지 않을 때 새 메시지가 오면 알려 줘요."), test);
    } else if (st === "off") {
      card.append(line("앱을 닫아도 새 메시지를 알려 줘요."),
        h("button", { class: "btn primary", type: "button", onclick: async () => { if (await enablePush()) render(); } }, "알림 켜기"));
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
      const { friends } = await api("/api/friends");
      S.friends = friends;
      S.friendsLoaded = true;
      LS.set("friends", friends);
      refreshLists();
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
    if (view === "friends" || view === "settings") return { view };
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
    if (r.view !== "room") S.sideView = r.view;
    S.view = r.view;
    if (r.view === "room") {
      if (!S.room || S.room.id !== r.id) enterRoom(r.id);
      sh.root.classList.add("in-room");
    } else {
      sh.root.classList.remove("in-room");
      if (S.room) {
        leaveRoom();
        const old = sh.main.firstChild;
        const swap = () => { if (!S.room && sh.main.firstChild === old) sh.main.replaceChildren(placeholder()); };
        if (wideMQ.matches || reduceMotion.matches) swap(); else setTimeout(swap, 380);
      }
    }
    renderSide();
    updateTitle();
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
    const content = view === "friends" ? friendsScreen() : view === "settings" ? settingsScreen() : chatsScreen();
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
      if (view === "chats" || view === "friends") renderSide();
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

  function tabbar(active) {
    const unread = totalUnread();
    const tab = (id, label, ic) => h("a", {
      class: "tab" + (active === id ? " active" : ""),
      href: "#/" + id,
      "aria-current": active === id ? "page" : null,
    }, icon(active === id ? ic + "On" : ic, 26, 1.8), label,
      id === "chats" && unread ? h("span", { class: "badge", "aria-label": `안 읽은 메시지 ${unread}개` }, unread > 99 ? "99+" : unread) : null);
    return h("nav", { class: "tabbar glass", "aria-label": "탭" },
      tab("friends", "친구", "friends"),
      tab("chats", "채팅", "chats"),
      h("a", { class: "tab" + (active === "settings" ? " active" : ""), href: "#/settings", "aria-current": active === "settings" ? "page" : null }, icon("settings", 26, 1.8), "설정"));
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
        location.hash = mode === "signup" ? "#/friends" : "#/chats";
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
        h("div", { class: "top-actions" }, h("button", { class: "icon-btn", type: "button", "aria-label": "새 채팅", onclick: newChatSheet }, icon("compose", 20)))),
      pushBanner(),
      h("label", { class: "search" }, icon("search", 18), search),
      listEl,
    ];
  }

  function friendById(id) { return S.friends.find((f) => f.id === id); }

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
      avatar({ id: c.peerId || c.roomId, name: c.title }, 52, { online: friend && friend.online }),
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
      h("button", { class: "me-card", type: "button", onclick: () => (location.hash = "#/settings") },
        avatar(me, 60, { me: true }),
        h("div", { style: "flex:1;min-width:0;display:flex;flex-direction:column;gap:3px" },
          h("span", { class: "name" }, me.name),
          h("span", { class: "status" }, me.status || "상태 메시지를 입력해 보세요")),
        h("span", { class: "id-chip" }, "@" + me.id)),
      h("div", { class: "divider" }),
      online.length ? [
        h("h2", { class: "section-title" }, `지금 접속 중 ${online.length}`),
        h("div", { class: "online-strip" }, online.map((f) =>
          h("button", { type: "button", onclick: () => profileSheet(f), "aria-label": `${f.name} 프로필` },
            avatar(f, 56, { online: true }), h("span", { class: "n" }, f.name)))),
      ] : null,
      h("h2", { class: "section-title" }, `친구 ${S.friends.length}`),
      !S.friends.length && !S.friendsLoaded
        ? skeletonRows(5, 44)
        : S.friends.length
        ? [...S.friends].sort((a, b) => a.name.localeCompare(b.name, "ko")).map((f) =>
            h("button", { class: "row", type: "button", style: "min-height:60px;padding-top:8px;padding-bottom:8px", onclick: () => profileSheet(f) },
              avatar(f, 44, { online: f.online }),
              h("div", { class: "row-main" },
                h("span", { class: "row-name" }, f.name),
                h("span", { class: "row-sub", style: "font-size:13px" }, f.status || "@" + f.id))))
        : h("div", { class: "empty" }, h("strong", null, "친구를 추가해 보세요"),
            "친구의 아이디를 알면 바로 추가할 수 있어요.",
            h("div", null, h("button", { class: "btn primary", type: "button", onclick: addFriendSheet }, "아이디로 친구 추가"))));
    return [
      h("header", { class: "top glass" },
        h("h1", null, "친구"),
        h("div", { class: "top-actions" }, h("button", { class: "icon-btn", type: "button", "aria-label": "아이디로 친구 추가", onclick: addFriendSheet }, icon("addFriend", 21)))),
      list,
    ];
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

  function profileSheet(f) {
    let close;
    const chatBtn = h("button", { class: "btn primary", type: "button", onclick: async () => {
      chatBtn.disabled = true;
      try { await startDm(f.id); close(); } catch (e) { toast(e.message); chatBtn.disabled = false; }
    } }, "1:1 채팅");
    close = openSheet(
      h("div", { class: "profile" },
        avatar(f, 96, { online: f.online }),
        h("div", { class: "name" }, f.name),
        h("div", { class: "status" }, f.status || ""),
        h("span", { class: "id-chip" }, "@" + f.id + (f.online ? " · 접속 중" : ""))),
      h("div", { class: "sheet-actions" }, chatBtn));
  }

  function addFriendSheet() {
    let close;
    const input = h("input", { autocapitalize: "off", spellcheck: "false", placeholder: "친구 아이디", required: true });
    const err = h("p", { class: "err", role: "alert" });
    const btn = h("button", { class: "btn primary", type: "submit" }, "추가하기");
    close = openSheet(
      h("h2", null, "아이디로 친구 추가"),
      h("form", { class: "stack", onsubmit: async (e) => {
        e.preventDefault();
        err.textContent = "";
        btn.disabled = true;
        try {
          const { friend } = await api("/api/friends", { method: "POST", body: { id: input.value } });
          if (!friendById(friend.id)) S.friends.push(friend);
          LS.set("friends", S.friends);
          close();
          toast(`${friend.name}님을 친구로 추가했어요`);
          refreshLists();
        } catch (ex) {
          err.textContent = ex.message;
          btn.disabled = false;
        }
      } },
        h("label", { class: "field" }, h("span", null, "아이디"), input, h("small", null, `내 아이디는 @${S.me.id} 예요. 친구에게 알려 주세요.`)),
        err, btn));
  }

  function newChatSheet() {
    let close;
    close = openSheet(
      h("h2", null, "새 채팅"),
      S.friends.length
        ? S.friends.map((f) => h("button", { class: "row", type: "button", onclick: async () => {
            try { await startDm(f.id); close(); } catch (e) { toast(e.message); }
          } }, avatar(f, 44, { online: f.online }), h("div", { class: "row-main" }, h("span", { class: "row-name" }, f.name), h("span", { class: "row-sub" }, "@" + f.id))))
        : h("div", { class: "empty" }, "먼저 친구를 추가해 주세요.",
            h("div", null, h("button", { class: "btn primary", type: "button", onclick: () => { close(); addFriendSheet(); } }, "아이디로 친구 추가"))));
  }

  async function startDm(fid) {
    const r = await api("/api/dm", { method: "POST", body: { id: fid } });
    if (!S.chats.has(r.roomId)) {
      S.chats.set(r.roomId, { roomId: r.roomId, kind: "dm", title: r.title, peerId: r.peerId, lastText: "", lastSender: "", lastAt: 0, lastSeq: 0, unread: 0 });
    }
    location.hash = "#/room/" + encodeURIComponent(r.roomId);
  }

  // ---------- 설정 ----------
  function settingsScreen() {
    const nameIn = h("input", { value: S.me.name, maxlength: "20", required: true });
    const statusIn = h("input", { value: S.me.status || "", maxlength: "60", placeholder: "상태 메시지" });
    const err = h("p", { class: "err", role: "alert" });
    const save = h("button", { class: "btn primary", type: "submit" }, "저장");
    return [
      h("header", { class: "top glass" }, h("h1", null, "설정")),
      h("div", { class: "rows" },
        h("div", { class: "settings" },
          h("form", { class: "card", onsubmit: async (e) => {
            e.preventDefault();
            err.textContent = "";
            save.disabled = true;
            try {
              const { user } = await api("/api/me", { method: "PATCH", body: { name: nameIn.value, status: statusIn.value } });
              S.me = user;
              LS.set("me", user);
              toast("저장했어요");
            } catch (ex) { err.textContent = ex.message; }
            save.disabled = false;
          } },
            h("h2", null, "내 프로필"),
            h("label", { class: "field" }, h("span", null, "이름"), nameIn),
            h("label", { class: "field" }, h("span", null, "상태 메시지"), statusIn),
            err, save),
          h("div", { class: "card" },
            h("h2", null, "계정"),
            h("div", { class: "kv" }, h("span", null, "아이디"), h("span", null, "@" + S.me.id)),
            h("div", { class: "kv" }, h("span", null, "서버"), h("span", null, S.api.replace(/^https?:\/\//, "")))),
          pushCard(),
          h("button", { class: "btn danger", type: "button", onclick: () => { if (confirm("로그아웃할까요?")) logout(); } }, "로그아웃"))),
    ];
  }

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
    };
    S.room = R;

    // 화면
    R.nameEl = h("span", { class: "name" }, R.title || "대화");
    R.stateEl = h("span", { class: "state" });
    R.avatarSlot = h("span", null, avatar({ id: R.peerId || rid, name: R.title || "?" }, 38));
    R.inner = h("div", { class: "msgs-inner" });
    R.list = h("div", { class: "msgs", role: "log", "aria-label": "메시지" }, R.inner);
    R.typingRow = h("div", { class: "typing-row", "aria-live": "polite" },
      h("div", { class: "typing", "aria-label": "상대가 입력 중" }, h("span"), h("span"), h("span")));
    R.connBar = h("div", { class: "conn-bar", style: "display:none" }, "연결하는 중…");
    R.input = h("textarea", { rows: "1", "aria-label": "메시지 입력", placeholder: "메시지 입력", enterkeyhint: "send" });
    R.sendBtn = h("button", { class: "icon-btn send", type: "button", "aria-label": "보내기", disabled: true }, icon("send", 20, 2.4));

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

    // 머리말과 입력창은 반투명 유리처럼 메시지 위에 떠 있어요
    const head = h("header", { class: "room-head glass" },
      h("a", { class: "icon-btn plain back", href: "#/" + (S.sideView || "chats"), "aria-label": "뒤로" }, icon("back", 24, 2.2)),
      R.avatarSlot,
      h("div", { class: "room-title" }, R.nameEl, R.stateEl));
    const composer = h("div", { class: "composer glass" },
      h("button", { class: "icon-btn", type: "button", "aria-label": "사진·파일 보내기", onclick: () => toast("사진·파일 보내기는 다음 업데이트에서 추가돼요") }, icon("plus", 22)),
      h("label", { class: "input-wrap" }, R.input),
      R.sendBtn);
    R.el = h("div", { class: "room" + (S.shell.main.querySelector(".room") ? " swap" : "") }, R.list, head, R.connBar, composer);
    S.shell.main.replaceChildren(R.el);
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
    clearTimeout(R.peerTypingTimer);
    clearTimeout(R.typingTimer);
    if (R.live) R.live.close();
    if (R.ro) R.ro.disconnect();
    S.room = null;
  }

  function autoGrow(ta) {
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 120) + "px";
  }

  function savePending(R) { LS.set("pending." + R.id, [...R.pending.values()]); }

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
      const peer = d.members.find((m) => m.id !== S.me.id);
      if (peer) {
        R.peerId = peer.id;
        if (R.title !== peer.name) {
          R.title = peer.name;
          R.nameEl.textContent = peer.name;
          R.avatarSlot.replaceChildren(avatar(peer, 38));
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
      for (const m of R.pending.values()) R.live.send({ t: "send", cid: m.cid, text: m.text });
      savePending(R);
      renderMessages(true);
      updateHeader();
      markRead();
      return;
    }
    if (d.t === "msg") {
      const m = d.m;
      const mine = m.sender === S.me.id;
      if (mine && R.pending.has(m.cid)) { R.pending.delete(m.cid); savePending(R); }
      insertMsg(R, m);
      if ((R.readSeq[m.sender] || 0) < m.seq) R.readSeq[m.sender] = m.seq;
      if (!mine) { R.peerTyping = false; clearTimeout(R.peerTypingTimer); }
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
      R.peerTyping = d.on;
      clearTimeout(R.peerTypingTimer);
      if (d.on) R.peerTypingTimer = setTimeout(() => { R.peerTyping = false; showTyping(); }, 6000);
      showTyping();
      return;
    }
    if (d.t === "presence") { R.present = d.present; updateHeader(); return; }
    if (d.t === "online") { R.online = d.online; updateHeader(); return; }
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
    R.typingRow.classList.toggle("show", !!R.peerTyping);
    if (stick) R.list.scrollTop = R.list.scrollHeight;
  }

  function updateHeader() {
    const R = S.room;
    if (!R) return;
    const peerHere = R.peerId && R.present.includes(R.peerId);
    const friend = friendById(R.peerId);
    const on = peerHere || (R.peerId && R.online[R.peerId]) || (friend && friend.online);
    R.stateEl.textContent = on ? "접속 중" : "";
    R.stateEl.className = "state" + (on ? " on" : "");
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
    const all = [...R.msgs, ...[...R.pending.values()].filter((p) => !R.msgs.some((m) => m.cid === p.cid))];
    const others = Object.keys(R.names).filter((id) => id !== S.me.id);
    const nodes = [];
    if (R.hasMore) nodes.push(h("div", { class: "loading-more" }, R.loadingMore ? "불러오는 중…" : "위로 올리면 이전 대화를 불러와요"));
    if (!all.length) nodes.push(h("div", { class: "empty fade-in" }, h("strong", null, `${R.title || "친구"}님과의 대화`), "첫 메시지를 보내 보세요."));
    let prevDay = null;
    all.forEach((m, i) => {
      const dk = dayKey(m.at);
      if (dk !== prevDay) { nodes.push(h("div", { class: "day" }, dayLabel(m.at))); prevDay = dk; }
      const prev = all[i - 1];
      const next = all[i + 1];
      const mine = m.sender === S.me.id;
      const sameAsNext = next && next.sender === m.sender && dayKey(next.at) === dk && Math.floor(next.at / 60000) === Math.floor(m.at / 60000);
      const newGroup = !prev || prev.sender !== m.sender || dayKey(prev.at) !== dk;
      const metaKids = [];
      if (mine) {
        if (m.pending) metaKids.push(h("span", { class: "time" }, "보내는 중"));
        else {
          const unreadBy = others.filter((id) => (R.readSeq[id] || 0) < m.seq).length;
          if (unreadBy) metaKids.push(h("span", { class: "rc", "aria-label": `${unreadBy}명 안 읽음` }, unreadBy));
        }
      }
      if (!sameAsNext && !m.pending) metaKids.push(h("span", { class: "time" }, clock(m.at)));
      const meta = metaKids.length ? h("div", { class: "meta" }, metaKids) : null;
      const bubble = h("div", { class: "bubble" }, richText(m.text));
      const key = msgKey(m);
      const fresh = !R.seen.has(key);
      if (fresh) R.seen.add(key);
      nodes.push(h("div", { class: "msg " + (mine ? "mine" : "theirs") + (m.pending ? " pending" : "") + (newGroup && i ? " gap" : "") + (fresh ? " pop" : "") },
        mine ? [meta, bubble] : [bubble, meta]));
    });
    R.inner.replaceChildren(...nodes, R.typingRow);
    if (stick) R.list.scrollTop = R.list.scrollHeight;
  }

  // ---------- 시작 ----------
  window.addEventListener("hashchange", render);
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
