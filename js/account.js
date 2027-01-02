/* 숫자 합치기 — 시작 로그인 화면, ☰ 서랍, 로그인 후에만 저장 (클라우드 우선)
   - 로그인 전(둘러보기): 게임은 할 수 있지만 아무것도 저장하지 않아요 (메모리에만).
   - 로그인하면 Firestore users/{uid}/apps/number-puzzle 문서를 먼저 내려받아요.
     그 전에 기기에 있던 예전 기록(numpuzzle.game / best / theme)은 numpuzzle.legacy 로 옮겨 보관만 해요 (합치지 않음).
     단, 계정에 최고 점수가 아직 없고 예전 최고 점수가 있으면 그 점수만 한 번 계정으로 옮겨요.
   - 로그인 중 바뀐 내용은 잠시 모았다가(디바운스) 클라우드에 저장하고, 오프라인 대비로 이 기기 사본(numpuzzle.cache)에도 둬요.
   - 로그아웃하면 이 기기 사본을 지워요. */
(function () {
  "use strict";
  var FB = "https://www.gstatic.com/firebasejs/10.12.5/";
  var APP = "number-puzzle";
  var KEY_GAME = "numpuzzle.game", KEY_BEST = "numpuzzle.best", KEY_THEME = "numpuzzle.theme";
  var KEY_LEGACY = "numpuzzle.legacy", KEY_CACHE = "numpuzzle.cache";
  var REDIR = "numpuzzle.redirecting";
  var C = window.NP_CONFIG || {};
  var cfg = C.firebase || {};
  var configured = !!(cfg.apiKey && cfg.projectId && cfg.appId) &&
    [cfg.apiKey, cfg.projectId, cfg.appId, cfg.messagingSenderId].every(function (v) { return String(v || "").indexOf("PLACEHOLDER") < 0; });
  var isLocal = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function ssGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} }
  function ssDel(k) { try { sessionStorage.removeItem(k); } catch (e) {} }
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function track(n, p) { try { if (window.NPGA) window.NPGA.event(n, p); } catch (e) {} }

  var F = null, auth = null, db = null;
  var mock = null;            // 시안·점검용 (localhost 또는 PLACEHOLDER일 때만)
  var mode = "start";         // start | guest | loading | user
  var user = null, uid = null;
  var ready = false, signing = false, pending = false, err = "";
  var syncState = "idle";     // idle | busy | ok | wait | off | err
  var lastSync = null, writeErr = "";
  var loaded = false;         // 이 계정의 클라우드 기록을 받았는지
  var mem = { game: null, best: 0, theme: null };
  var dirty = false, saveT = null, writing = false, again = false;
  var unsub = null, lastWritten = "";
  var drawerOpen = false, confirmOpen = false;
  var G = null;               // window.NumPuzzleGame

  try { pending = !!ssGet(REDIR) && Date.now() - (+ssGet(REDIR) || 0) < 120000; if (!pending) ssDel(REDIR); } catch (e) {}
  function clearPending() { pending = false; ssDel(REDIR); }

  /* ---------- 예전 기기 기록 ---------- */
  function readLegacy() { try { var d = JSON.parse(lsGet(KEY_LEGACY) || "null"); return d && typeof d === "object" ? d : null; } catch (e) { return null; } }
  function stashLegacy() {
    var g = lsGet(KEY_GAME), b = lsGet(KEY_BEST), t = lsGet(KEY_THEME);
    if (g == null && b == null && t == null) return readLegacy();
    var prev = readLegacy();
    var entry = { at: new Date().toISOString(), game: g, best: b, theme: t };
    var box = prev ? prev : { v: 1, items: [] };
    if (!Array.isArray(box.items)) box.items = [];
    box.items.push(entry);
    if (lsSet(KEY_LEGACY, JSON.stringify(box))) { lsDel(KEY_GAME); lsDel(KEY_BEST); lsDel(KEY_THEME); }
    return box;
  }
  function legacyBest(box) {
    var m = 0;
    if (!box || !Array.isArray(box.items)) return 0;
    box.items.forEach(function (it) {
      var n = parseInt(it && it.best || "0", 10) || 0;
      if (!n && it && it.game) { try { n = (JSON.parse(it.game) || {}).score || 0; } catch (e) {} }
      if (n > m) m = n;
    });
    return m;
  }

  /* ---------- 이 기기 사본 (로그인 중에만) ---------- */
  function readCache() { try { var d = JSON.parse(lsGet(KEY_CACHE) || "null"); return d && typeof d === "object" ? d : null; } catch (e) { return null; } }
  function writeCache() {
    if (mode !== "user" || !uid || !loaded) return;
    lsSet(KEY_CACHE, JSON.stringify({ v: 1, uid: uid, game: mem.game, best: mem.best, theme: mem.theme, at: Date.now() }));
  }
  function wipeCache() { lsDel(KEY_CACHE); }

  /* ---------- 게임 쪽에 보여 주기 ---------- */
  function applyMem(fresh) {
    if (!G) return;
    if (mem.theme === "light" || mem.theme === "dark") G.setTheme(mem.theme, true);
    G.loadSaved(mem.game, mem.best, fresh);
  }
  function resetMem() { mem = { game: null, best: 0, theme: null }; }

  /* ---------- 클라우드 ---------- */
  function docRef(u) { return F.fs.doc(db, "users", u, "apps", APP); }
  function packDoc() { return { v: 1, game: mem.game ? JSON.stringify(mem.game) : null, best: mem.best || 0, theme: mem.theme || null, updatedAt: Date.now() }; }
  function unpackDoc(d) {
    var game = null;
    if (d && typeof d.game === "string") { try { game = JSON.parse(d.game); } catch (e) { game = null; } }
    else if (d && d.game && typeof d.game === "object") game = d.game;
    return { game: game, best: d ? (parseInt(d.best, 10) || 0) : 0, theme: d && (d.theme === "light" || d.theme === "dark") ? d.theme : null };
  }
  function sig(o) { return JSON.stringify([o.game ? JSON.stringify(o.game) : null, o.best || 0, o.theme || null]); }

  function adoptCloud(d, exists) {
    var c = unpackDoc(exists ? d : null);
    var box = stashLegacy();
    var carried = false;
    if (!exists || !c.best) {
      var lb = legacyBest(box);
      if (lb > 0 && box && !box.bestCarried) { c.best = Math.max(c.best, lb); box.bestCarried = { at: new Date().toISOString(), best: lb }; lsSet(KEY_LEGACY, JSON.stringify(box)); carried = true; }
    }
    mem = c;
    loaded = true;
    lastWritten = exists ? sig(unpackDoc(d)) : "";
    mode = "user";
    applyMem(false);
    writeCache();
    syncState = "ok"; lastSync = new Date();
    if (carried || !exists) { dirty = true; scheduleSave(300); }
    render();
  }

  function enterAccount(u) {
    detach();
    user = u; uid = u.uid; loaded = false; err = ""; writeErr = "";
    mode = "loading"; syncState = "busy";
    resetMem();
    if (G) G.loadSaved(null, 0, true);
    render();
    if (mock) {
      var d = mock.cloud[uid];
      setTimeout(function () { if (uid !== u.uid) return; adoptCloud(d || null, !!d); }, 30);
      return;
    }
    var forUid = uid;
    F.fs.getDocFromServer(docRef(forUid)).then(function (snap) {
      if (uid !== forUid) return;
      adoptCloud(snap.exists() ? snap.data() : null, snap.exists());
      listen(forUid);
    }).catch(function (e) {
      if (uid !== forUid) return;
      // 오프라인: 이 기기 사본이 이 계정 것이면 그걸로 이어서 하고, 연결되면 클라우드를 먼저 받아요
      var c = readCache();
      if (c && c.uid === forUid) {
        stashLegacy();
        mem = { game: c.game || null, best: c.best || 0, theme: c.theme || null };
        loaded = true; mode = "user"; syncState = "off";
        applyMem(false);
      } else {
        syncState = "err"; writeErr = e && e.code || "unavailable";
      }
      render();
      listen(forUid);
    });
  }

  function listen(forUid) {
    if (mock || !F) return;
    detach();
    unsub = F.fs.onSnapshot(docRef(forUid), { includeMetadataChanges: true }, function (snap) {
      if (uid !== forUid || !loaded) {
        if (uid === forUid && !loaded && !snap.metadata.fromCache) {
          adoptCloud(snap.exists() ? snap.data() : null, snap.exists());
        }
        return;
      }
      if (snap.metadata.hasPendingWrites || snap.metadata.fromCache) return;
      if (dirty || writing) return;
      var remote = unpackDoc(snap.exists() ? snap.data() : null);
      if (sig(remote) === sig(mem)) { syncState = "ok"; lastSync = new Date(); render(); return; }
      mem = remote; lastWritten = sig(remote);
      applyMem(false); writeCache();
      syncState = "ok"; lastSync = new Date(); render();
    }, function () {});
  }
  function detach() { if (unsub) { try { unsub(); } catch (e) {} } unsub = null; }

  function leaveAccount() {
    flushSave();
    detach();
    user = null; uid = null; loaded = false; dirty = false; lastSync = null; writeErr = "";
    clearTimeout(saveT);
    wipeCache();
    resetMem();
    mode = "start"; syncState = "idle";
    if (G) { G.setTheme(systemTheme(), true); G.loadSaved(null, 0, true); }
    render();
  }
  function systemTheme() { return (window.matchMedia && matchMedia("(prefers-color-scheme: light)").matches) ? "light" : "dark"; }

  function scheduleSave(ms) {
    if (mode !== "user" || !loaded) return;
    clearTimeout(saveT);
    syncState = navigator.onLine === false ? "off" : "wait";
    render();
    saveT = setTimeout(flushSave, ms == null ? 1200 : ms);
  }
  function flushSave() {
    clearTimeout(saveT);
    if (mode !== "user" || !loaded || !dirty) return Promise.resolve();
    if (writing) { again = true; return Promise.resolve(); }
    var payload = packDoc();
    if (sig(mem) === lastWritten) { dirty = false; syncState = "ok"; render(); return Promise.resolve(); }
    dirty = false;
    if (mock) {
      mock.cloud[uid] = payload; mock.writes = (mock.writes || 0) + 1;
      lastWritten = sig(mem); syncState = "ok"; lastSync = new Date(); render();
      return Promise.resolve();
    }
    if (!F) { dirty = true; return Promise.resolve(); }
    writing = true; syncState = "busy"; render();
    var forUid = uid;
    return F.fs.setDoc(docRef(forUid), payload).then(function () {
      writing = false;
      if (uid !== forUid) return;
      lastWritten = sig(unpackDoc(payload)); writeErr = "";
      syncState = dirty ? "wait" : "ok"; lastSync = new Date(); render();
      if (again || dirty) { again = false; scheduleSave(400); }
    }).catch(function (e) {
      writing = false; dirty = true;
      writeErr = e && e.code || String(e);
      syncState = navigator.onLine === false ? "off" : "err"; render();
    });
  }

  function syncNow() {
    if (mode !== "user") return;
    if (!loaded) { if (user) enterAccount(user); return; }
    if (dirty) { flushSave(); return; }
    if (mock) { syncState = "ok"; lastSync = new Date(); render(); return; }
    if (!F) return;
    var forUid = uid;
    syncState = "busy"; render();
    F.fs.getDocFromServer(docRef(forUid)).then(function (snap) {
      if (uid !== forUid) return;
      var remote = unpackDoc(snap.exists() ? snap.data() : null);
      if (!dirty && sig(remote) !== sig(mem)) { mem = remote; applyMem(false); writeCache(); }
      lastWritten = sig(remote);
      syncState = "ok"; lastSync = new Date(); render();
    }).catch(function (e) { writeErr = e && e.code || String(e); syncState = navigator.onLine === false ? "off" : "err"; render(); });
  }

  function deleteAll() {
    if (mode !== "user" || !loaded) return Promise.resolve();
    var forUid = uid;
    function done() {
      mem = { game: null, best: 0, theme: mem.theme };
      dirty = false; lastWritten = "";
      if (G) G.loadSaved(null, 0, true);
      writeCache();
      syncState = "ok"; lastSync = new Date();
      render();
    }
    if (mock) { delete mock.cloud[forUid]; mock.deletes = (mock.deletes || 0) + 1; done(); return Promise.resolve(); }
    syncState = "busy"; render();
    return F.fs.deleteDoc(docRef(forUid)).then(done).catch(function (e) { writeErr = e && e.code || String(e); syncState = "err"; render(); });
  }

  /* ---------- 로그인 ---------- */
  function login() {
    err = "";
    if (mock) { return; }
    if (!configured) { err = "not-configured"; render(); return; }
    if (!F) { err = navigator.onLine === false ? "auth/network-request-failed" : "not-loaded"; render(); return; }
    var p = new F.auth.GoogleAuthProvider(); p.setCustomParameters({ prompt: "select_account" });
    var pr = F.auth.signInWithPopup(auth, p);   // 누른 직후 바로 팝업 (iPhone 팝업 차단 방지)
    signing = true; render();
    pr.then(function () { signing = false; render(); }).catch(function (e) {
      var c = e.code || String(e);
      if (c === "auth/operation-not-supported-in-environment" || c === "auth/popup-blocked") {
        ssSet(REDIR, String(Date.now())); pending = true; signing = false; render();
        F.auth.signInWithRedirect(auth, p).catch(function (e2) { clearPending(); err = e2.code || String(e2); render(); });
        return;
      }
      signing = false;
      if (c !== "auth/popup-closed-by-user" && c !== "auth/cancelled-popup-request") err = c;
      render();
    });
  }
  function logout() {
    closeConfirm(); closeDrawer();
    if (mock) { mock.user = null; leaveAccount(); return; }
    if (!F || !auth) { leaveAccount(); return; }
    F.auth.signOut(auth).catch(function () { leaveAccount(); });
  }
  function browse() { mode = "guest"; signing = false; clearPending(); resetMem(); if (G) G.loadSaved(null, 0, true); render(); track("guest_browse"); }

  function errHint(c) {
    if (c === "not-configured") return "로그인 준비 중이에요. 지금은 로그인 없이 둘러볼 수 있어요.";
    if (c === "not-loaded") return "로그인 기능을 불러오는 중이에요. 잠시 뒤 다시 눌러 주세요.";
    if (c === "auth/network-request-failed" || c === "unavailable") return "인터넷 연결을 확인해 주세요.";
    if (c === "auth/unauthorized-domain") return "이 주소에서는 로그인할 수 없어요.";
    if (c === "redirect-no-user") return "로그인이 끝나지 않았어요. 다시 시도해 주세요.";
    return "로그인하지 못했어요. 다시 시도해 주세요.";
  }

  /* ---------- 화면 ---------- */
  var GLOGO = '<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
  function gbtn(label) { return '<button type="button" class="gsi sIn">' + GLOGO + '<span>' + (label || "Google로 로그인") + "</span></button>"; }

  function buildDom() {
    var start = document.createElement("div");
    start.id = "startScr"; start.className = "start hide"; start.setAttribute("role", "dialog"); start.setAttribute("aria-modal", "true"); start.setAttribute("aria-label", "숫자 합치기 로그인");
    document.body.appendChild(start);

    var bg = document.createElement("div"); bg.id = "drawerBg"; bg.className = "dr-bg"; bg.hidden = true;
    var dr = document.createElement("aside"); dr.id = "drawer"; dr.className = "dr"; dr.hidden = true;
    dr.setAttribute("role", "dialog"); dr.setAttribute("aria-modal", "true"); dr.setAttribute("aria-label", "메뉴"); dr.setAttribute("aria-hidden", "true");
    dr.innerHTML = '<div class="dr-hd"><img src="icons/icon-192.png" alt=""><b>숫자 합치기</b><button type="button" id="drClose" class="dr-x" aria-label="닫기"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button></div>'
      + '<div class="dr-body">'
      + '<h3 class="sec">내 계정</h3><div class="gcard" id="acctBox"></div>'
      + '<h3 class="sec">동기화</h3><div class="gcard" id="syncBox"></div>'
      + '<div id="dataSec"><h3 class="sec">기록</h3><div class="gcard glist" id="dataBox"></div></div>'
      + '<h3 class="sec">화면 설정</h3><div class="gcard glist" id="prefBox"></div>'
      + '<h3 class="sec">개인정보</h3><div class="gcard" id="privBox"></div>'
      + '<div id="outBox"></div>'
      + '</div>';
    document.body.appendChild(bg); document.body.appendChild(dr);
    var cf = document.createElement("div"); cf.id = "cfBox"; cf.className = "cf"; cf.hidden = true;
    document.body.appendChild(cf);
    bg.addEventListener("click", closeDrawer);
    dr.querySelector("#drClose").addEventListener("click", closeDrawer);
    $("menuBtn").addEventListener("click", function () { openDrawer(); this.blur(); });
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      if (confirmOpen) { closeConfirm(); e.stopPropagation(); }
      else if (drawerOpen) closeDrawer();
    }, true);
  }

  function openDrawer() {
    renderDrawer();
    var bg = $("drawerBg"), dr = $("drawer");
    bg.hidden = false; dr.hidden = false; drawerOpen = true;
    $("menuBtn").setAttribute("aria-expanded", "true");
    document.body.classList.add("dr-open");
    requestAnimationFrame(function () { bg.classList.add("on"); dr.classList.add("on"); });
    dr.setAttribute("aria-hidden", "false");
    dr.querySelector(".dr-body").scrollTop = 0;
  }
  function closeDrawer() {
    if (!drawerOpen) return;
    drawerOpen = false;
    var bg = $("drawerBg"), dr = $("drawer");
    bg.classList.remove("on"); dr.classList.remove("on");
    dr.setAttribute("aria-hidden", "true");
    $("menuBtn").setAttribute("aria-expanded", "false");
    document.body.classList.remove("dr-open");
    setTimeout(function () { if (!drawerOpen) { bg.hidden = true; dr.hidden = true; } }, 280);
  }

  function confirmBox(title, text, okLabel, danger) {
    return new Promise(function (resolve) {
      var cf = $("cfBox");
      cf.innerHTML = '<div class="cfb" role="alertdialog" aria-modal="true" aria-labelledby="cfTitle"><h2 id="cfTitle">' + esc(title) + '</h2><p>' + text + '</p>'
        + '<div class="cf-row"><button type="button" class="cf-cancel">취소</button><button type="button" class="cf-ok' + (danger ? " danger" : "") + '">' + esc(okLabel) + '</button></div></div>';
      cf.hidden = false; confirmOpen = true;
      function fin(v) { cf.hidden = true; confirmOpen = false; resolve(v); }
      cf.querySelector(".cf-cancel").onclick = function () { fin(false); };
      cf.querySelector(".cf-ok").onclick = function () { fin(true); };
      cf.querySelector(".cf-cancel").focus({ preventScroll: true });
    });
  }
  function closeConfirm() { var cf = $("cfBox"); if (cf) cf.hidden = true; confirmOpen = false; }

  function relTime(d) {
    if (!d) return "-";
    var s = Math.round((Date.now() - d.getTime()) / 1000);
    if (s < 60) return "방금";
    if (s < 3600) return Math.floor(s / 60) + "분 전";
    return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
  }
  var ST = {
    ok: ["✓", "동기화됨"], busy: ["↻", "동기화 중…"], wait: ["↻", "저장 중…"], off: ["⚠", "오프라인"], err: ["⚠", "동기화 오류"], idle: ["○", "로그인 안 함"]
  };

  function renderStart() {
    var sc = $("startScr");
    var show = mode === "start";
    sc.classList.toggle("hide", !show);
    document.body.classList.toggle("starting", show);
    if (!show) { sc.innerHTML = ""; return; }
    var wait = pending || signing;
    sc.innerHTML = '<div class="top"><img src="icons/icon-192.png" alt=""><h1>숫자 합치기</h1>'
      + '<p class="lead">같은 숫자를 밀어 합쳐<br><b>2048을 만들어 보세요.</b></p>'
      + '<ul class="feat"><li><span class="n">1</span>로그인하면 게임과 최고 점수가 내 Google 계정에 저장돼요</li><li><span class="n">2</span>아이폰·아이패드·PC에서 이어서 할 수 있어요</li></ul></div>'
      + '<div class="bot">' + (err && !wait ? '<p class="serr" role="alert">' + esc(errHint(err)) + "</p>" : "")
      + (wait ? '<div class="waitrow"><span class="spin" aria-hidden="true"></span>로그인 중…</div>' : gbtn(err ? "Google로 다시 시도" : ""))
      + '<button type="button" class="skip">로그인 없이 둘러보기</button>'
      + '<p class="priv">로그인하지 않으면 기록이 저장되지 않아요.</p></div>';
    var g = sc.querySelector(".sIn"); if (g) g.onclick = login;
    sc.querySelector(".skip").onclick = browse;
  }

  function renderDrawer() {
    if (!$("drawer")) return;
    var u = mode === "user" || mode === "loading" ? user : null;
    var wait = pending || signing;
    var ab = $("acctBox");
    if (u) {
      var nm = u.displayName || (u.email || "").split("@")[0] || "?";
      ab.innerHTML = '<div class="prof">' + (u.photoURL ? '<img class="av" src="' + esc(u.photoURL) + '" alt="" referrerpolicy="no-referrer">' : '<span class="av" aria-hidden="true">' + esc(Array.from(nm)[0].toUpperCase()) + "</span>")
        + '<div class="pt"><div class="nm">' + esc(nm) + '</div><div class="em" title="' + esc(u.email || "") + '">' + esc(u.email || "") + "</div></div></div>"
        + '<p class="snote">게임 기록은 이 Google 계정에만 저장돼요.</p>';
    } else {
      ab.innerHTML = '<div class="nm">로그인하지 않았어요</div><p class="subt">둘러보기 중에는 기록이 저장되지 않아요. Google로 로그인하면 내 계정에만 저장돼요.</p>'
        + (wait ? '<div class="waitrow"><span class="spin" aria-hidden="true"></span>로그인 중…</div>' : '<button type="button" class="login-btn sIn">로그인</button>')
        + (err && !wait ? '<p class="serr" role="alert">' + esc(errHint(err)) + "</p>" : "");
    }
    var st = u ? syncState : "idle";
    if (st === "idle" && u) st = "busy";
    var s = ST[st] || ST.idle;
    var act = "";
    if (u && st === "err") act = '<button type="button" class="tbtn sNow">다시 시도</button>';
    else if (u) act = '<button type="button" class="tbtn sNow"' + (st === "busy" || mode === "loading" ? " disabled" : "") + ">지금 동기화</button>";
    var sub = st === "err" ? esc(errHint(writeErr)) : st === "off" ? "연결되면 자동으로 저장돼요" : u ? "마지막 동기화 <b>" + relTime(lastSync) + "</b>" : "로그인하면 계정 기록과 동기화돼요";
    var h = '<div class="syncrow st-' + st + '"><div class="t"><div class="sbig"><span class="sic" aria-hidden="true">' + s[0] + "</span><span>" + s[1] + '</span></div><div class="sub">' + sub + "</div></div>" + act + "</div>";
    if (u && loaded) h += '<div class="kv"><div><small>최고 점수</small><b>' + (mem.best || 0).toLocaleString("ko-KR") + '</b></div><div><small>저장 위치</small><b>내 Google 계정</b></div></div>';
    $("syncBox").innerHTML = h;

    var ds = $("dataSec"); ds.classList.toggle("hide", !(u && loaded));
    if (u && loaded) $("dataBox").innerHTML = '<button type="button" class="it danger-it" id="btnDelAll"><span>기록 전체 삭제<small>이 계정의 게임과 최고 점수를 지워요</small></span><b class="chev" aria-hidden="true">›</b></button>';

    var th = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
    $("prefBox").innerHTML = '<div class="it theme-it"><span>테마</span><div class="seg" role="group" aria-label="테마">'
      + '<button type="button" data-th="light" class="' + (th === "light" ? "on" : "") + '" aria-pressed="' + (th === "light") + '">☀️ 라이트</button>'
      + '<button type="button" data-th="dark" class="' + (th === "dark" ? "on" : "") + '" aria-pressed="' + (th === "dark") + '">🌙 다크</button></div></div>';

    var gaOff = window.NPGA ? window.NPGA.optedOut() : false;
    $("privBox").innerHTML = '<label class="gaopt" for="gaOpt"><span class="gaopt-t"><b>내 기기 분석 제외</b><small>켜 두면 이 기기의 사용 기록은 통계에서 빠져요</small></span><input type="checkbox" id="gaOpt" role="switch"' + (gaOff ? " checked" : "") + "></label>"
      + '<details class="privacy"><summary>개인정보 안내 <span class="more">자세히</span></summary><div class="full">'
      + "<p>게임 기록(진행 중인 게임, 최고 점수, 테마)은 Google로 로그인한 <b>내 계정 공간에만</b> 저장돼요. 다른 사용자는 볼 수 없어요.</p>"
      + "<p>로그인하지 않은 둘러보기에서는 <b>아무것도 저장되지 않아요</b>. 로그아웃하면 이 기기에 남은 사본은 지워지고, <b>계정의 기록은 그대로</b> 남아요.</p>"
      + "<p>앱 개선을 위해 <b>Google Analytics</b>로 화면 방문과 게임 시작·종료·되돌리기 횟수만 세요. 이때 쿠키를 써요. 광고에는 쓰지 않아요.</p>"
      + "</div></details>";

    $("outBox").innerHTML = u ? '<button type="button" class="logout sOut">로그아웃</button><p class="outnote">로그아웃하면 이 기기의 기록은 지워지고,<br>계정에는 그대로 남아 있어요</p>' : "";

    var lb = ab.querySelector(".sIn"); if (lb) lb.onclick = login;
    var sn = $("syncBox").querySelector(".sNow"); if (sn) sn.onclick = syncNow;
    var da = $("btnDelAll"); if (da) da.onclick = function () {
      confirmBox("기록을 모두 삭제할까요?", "이 계정의 <b>진행 중인 게임과 최고 점수</b>가 클라우드에서 지워져요.<br>삭제한 기록은 되돌릴 수 없어요.", "전체 삭제", true).then(function (ok) { if (ok) { deleteAll(); closeDrawer(); } });
    };
    $("prefBox").querySelectorAll("[data-th]").forEach(function (b) {
      b.onclick = function () { if (G) G.setTheme(b.getAttribute("data-th")); renderDrawer(); };
    });
    $("gaOpt").onchange = function () { if (window.NPGA) window.NPGA.setOptOut(this.checked); };
    var so = $("outBox").querySelector(".sOut"); if (so) so.onclick = function () {
      confirmBox("로그아웃할까요?", "기록은 계정에 안전하게 보관돼요.<br>로그아웃하면 로그인 화면부터 다시 시작해요.", "로그아웃", false).then(function (ok) { if (ok) logout(); });
    };
  }

  function render() {
    renderStart();
    var note = $("guestNote");
    if (note) note.hidden = !(mode === "guest");
    if (drawerOpen) renderDrawer();
    var mb = $("menuBtn");
    if (mb) mb.classList.toggle("hide", mode === "start");
  }

  /* ---------- 게임이 부르는 저장 창구 ---------- */
  window.NPAccount = {
    isUser: function () { return mode === "user" && loaded; },
    mode: function () { return mode; },
    saveGame: function (game, best) {
      if (mode !== "user" || !loaded) return;
      mem.game = game; mem.best = best || 0;
      dirty = true; writeCache(); scheduleSave();
    },
    saveTheme: function (t) {
      if (mode !== "user" || !loaded) return;
      mem.theme = t; dirty = true; writeCache(); scheduleSave();
    },
    initialTheme: function () {
      var c = readCache();
      return c && (c.theme === "light" || c.theme === "dark") ? c.theme : null;
    },
    attach: function (game) { G = game; render(); },
    refreshDrawer: function () { if (drawerOpen) renderDrawer(); }
  };

  /* ---------- 시작 ---------- */
  buildDom();
  if (!G && window.NumPuzzleGame) G = window.NumPuzzleGame;
  if (G) { resetMem(); G.loadSaved(null, 0, true); }
  render();

  window.addEventListener("online", function () { if (mode === "user") { if (!loaded && user) enterAccount(user); else if (dirty) flushSave(); else syncNow(); } });
  window.addEventListener("offline", function () { if (mode === "user") { syncState = "off"; render(); } });
  window.addEventListener("pagehide", function () { flushSave(); });
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flushSave(); });

  // 시안·점검용 가짜 로그인: localhost 또는 설정이 PLACEHOLDER일 때만 켜져요
  if (isLocal || !configured) {
    window.NPAccount._mock = {
      signIn: function (u, cloudDoc) {
        mock = mock || { cloud: {}, user: null };
        if (cloudDoc) mock.cloud[u.uid] = cloudDoc;
        mock.user = u; ready = true; clearPending();
        enterAccount(u);
      },
      signOut: function () { if (mock) mock.user = null; leaveAccount(); },
      cloud: function () { return mock ? JSON.parse(JSON.stringify(mock.cloud)) : null; },
      setCloud: function (u, d) { mock = mock || { cloud: {} }; if (d) mock.cloud[u] = d; else delete mock.cloud[u]; },
      browse: browse,
      flush: flushSave,
      state: function () { return { mode: mode, loaded: loaded, mem: JSON.parse(JSON.stringify(mem)), dirty: dirty, sync: syncState, writes: mock && mock.writes || 0, deletes: mock && mock.deletes || 0 }; }
    };
  }

  if (!configured) { ready = true; render(); return; }

  Promise.all([import(FB + "firebase-app.js"), import(FB + "firebase-auth.js"), import(FB + "firebase-firestore.js")]).then(function (m) {
    var A = m[0], Au = m[1], Fs = m[2];
    F = { app: A, auth: Au, fs: Fs };
    var app = A.initializeApp(cfg);
    auth = Au.initializeAuth(app, { persistence: [Au.indexedDBLocalPersistence, Au.browserLocalPersistence], popupRedirectResolver: Au.browserPopupRedirectResolver });
    db = Fs.initializeFirestore(app, { localCache: Fs.memoryLocalCache() });
    Au.getRedirectResult(auth).then(function (r) { if (pending && !r && !auth.currentUser) err = "redirect-no-user"; }).catch(function (e) { err = e.code || String(e); }).finally(function () { clearPending(); render(); });
    Au.onAuthStateChanged(auth, function (u) {
      if (mock) return;
      ready = true;
      if (u) {
        var same = uid === u.uid && (mode === "user" || mode === "loading");
        clearPending(); signing = false;
        if (!same) enterAccount(u);
        render();
      } else {
        if (uid || mode === "user" || mode === "loading") leaveAccount();
        else render();
      }
    });
  }).catch(function () { ready = true; render(); });
  setTimeout(function () { if (pending) { clearPending(); if (!user && !err) err = "redirect-no-user"; render(); } }, 8000);
})();
