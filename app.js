/* 숫자 합치기 — 화면, 입력, 저장 */
(function () {
  "use strict";
  var L = window.NumPuzzleLogic;
  var SLIDE_MS = 130;

  var board = document.getElementById("board");
  var cellsEl = document.getElementById("cells");
  var tilesEl = document.getElementById("tiles");
  var overlay = document.getElementById("overlay");
  var ovEmoji = document.getElementById("ovEmoji");
  var ovTitle = document.getElementById("ovTitle");
  var ovText = document.getElementById("ovText");
  var ovRow = document.getElementById("ovRow");
  var scoreEl = document.getElementById("score");
  var bestEl = document.getElementById("best");
  var gainEl = document.getElementById("gain");
  var undoBtn = document.getElementById("undoBtn");
  var newBtn = document.getElementById("newBtn");
  var themeBtn = document.getElementById("themeBtn");

  var reduceMotion = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  var state = null; // { grid, score, won, keepGoing, over, moves, prev, nextId }
  var best = 0;
  var busy = false;
  var tileEls = {};

  /* ---------- 저장 ---------- */

  // 로그인했을 때만 저장해요 (계정 모듈이 클라우드로 보냄). 둘러보기 중에는 메모리에만 있어요.
  function canStore() { return !!(window.NPAccount && window.NPAccount.isUser()); }
  function track(name, params) { try { if (window.NPGA) window.NPGA.event(name, params); } catch (e) {} }
  function exportGame() {
    return {
      v: 1, grid: state.grid, score: state.score, won: state.won, keepGoing: state.keepGoing,
      over: state.over, moves: state.moves, prev: state.prev, nextId: state.nextId
    };
  }

  function save() {
    if (!canStore()) return;
    window.NPAccount.saveGame(exportGame(), best);
  }

  function validGrid(g) {
    if (!Array.isArray(g) || g.length !== 4) return false;
    return g.every(function (row) {
      return Array.isArray(row) && row.length === 4 && row.every(function (t) {
        return t === null || (t && typeof t.id === "number" && typeof t.value === "number" && t.value >= 2);
      });
    });
  }

  function parseGame(raw) {
    if (!raw) return null;
    try {
      var d = JSON.parse(raw);
      if (!d || !validGrid(d.grid)) return null;
      state = {
        grid: d.grid, score: d.score || 0, won: !!d.won, keepGoing: !!d.keepGoing, over: !!d.over,
        moves: d.moves || 0, nextId: d.nextId || (L.maxId(d.grid) + 1),
        prev: d.prev && validGrid(d.prev.grid) ? d.prev : null
      };
      if (state.prev) state.prev.won = !!state.prev.won;
      return state;
    } catch (e) { return null; }
  }

  // 계정 모듈이 클라우드(또는 이 기기 사본)에서 받은 기록을 넣어요. 없으면 새 게임.
  function loadSaved(game, bestScore, fresh) {
    best = parseInt(bestScore, 10) || 0;
    var ok = game && parseGame(typeof game === "string" ? game : JSON.stringify(game));
    if (!ok) {
      state = { grid: L.emptyGrid(), score: 0, won: false, keepGoing: false, over: false, moves: 0, prev: null, nextId: 1 };
      L.spawn(state.grid, state.nextId++);
      L.spawn(state.grid, state.nextId++);
      hideOverlay();
      renderAll();
      return;
    }
    if (state.score > best) best = state.score;
    renderAll();
    if (state.over) showOver();
    else if (state.won && !state.keepGoing) showWin();
    else hideOverlay();
  }

  /* ---------- 게임 흐름 ---------- */
  function newGame() {
    state = { grid: L.emptyGrid(), score: 0, won: false, keepGoing: false, over: false, moves: 0, prev: null, nextId: 1 };
    L.spawn(state.grid, state.nextId++);
    L.spawn(state.grid, state.nextId++);
    hideOverlay();
    renderAll();
    save();
    track("game_start");
  }

  function snapshot() {
    return { grid: L.cloneGrid(state.grid), score: state.score, won: state.won, keepGoing: state.keepGoing, over: state.over, moves: state.moves };
  }

  function doMove(dir) {
    if (busy || !state || state.over) return;
    if (!overlay.hidden && overlay.dataset.kind !== "") return;
    var before = snapshot();
    var res = L.move(state.grid, dir);
    if (!res.moved) return;
    busy = true;
    state.prev = before;
    state.grid = res.grid;
    state.score += res.gained;
    state.moves++;
    if (state.score > best) best = state.score;
    var spawned = L.spawn(state.grid, state.nextId++);

    animateMove(res, spawned, function () {
      if (res.gained) showGain(res.gained);
      if (!state.won && L.hasWon(state.grid)) {
        state.won = true;
        if (!state.keepGoing) showWin();
      }
      if (L.isGameOver(state.grid)) {
        state.over = true;
        showOver();
        track("game_over", { score_bucket: window.NPGA ? window.NPGA.scoreBucket(state.score) : "", score: state.score });
      }
      updateHud();
      save();
      busy = false;
    });
    updateHud();
  }

  function undo() {
    if (busy || !state || !state.prev) return;
    var p = state.prev;
    state.grid = L.cloneGrid(p.grid);
    state.score = p.score;
    state.won = !!p.won;
    state.keepGoing = !!p.keepGoing;
    state.over = !!p.over;
    state.moves = p.moves || 0;
    state.prev = null;
    hideOverlay();
    renderAll();
    if (state.over) showOver();
    save();
    track("undo");
  }

  function inProgress() {
    return state && state.moves > 0 && !state.over;
  }

  /* ---------- 그리기 ---------- */
  function metrics() {
    var w = tilesEl.clientWidth;
    var gap = parseFloat(getComputedStyle(board).getPropertyValue("--gap")) || 10;
    var cell = (w - 3 * gap) / 4;
    return { cell: cell, gap: gap };
  }

  function place(el, r, c, m) {
    m = m || metrics();
    var x = c * (m.cell + m.gap);
    var y = r * (m.cell + m.gap);
    el.style.transform = "translate(" + x + "px," + y + "px)";
  }

  function tileClass(v) {
    if (v > 2048) return "vbig";
    return "v" + v;
  }
  function digitClass(v) {
    var d = String(v).length;
    return d >= 5 ? "d5" : d === 4 ? "d4" : "";
  }

  function makeTile(id, v, r, c, m) {
    var el = document.createElement("div");
    el.className = "tile " + tileClass(v) + " " + digitClass(v);
    el.dataset.id = id;
    var inner = document.createElement("div");
    inner.className = "tile-inner";
    inner.textContent = v;
    el.appendChild(inner);
    place(el, r, c, m);
    tilesEl.appendChild(el);
    tileEls[id] = el;
    return el;
  }

  function setTileValue(el, v) {
    el.className = el.className.replace(/\bv(big|\d+)\b/, "").replace(/\bd[45]\b/, "");
    el.classList.add(tileClass(v));
    var dc = digitClass(v);
    if (dc) el.classList.add(dc);
    el.firstChild.textContent = v;
  }

  function layoutCells() {
    var m = metrics();
    var cells = cellsEl.children;
    var i = 0;
    for (var r = 0; r < 4; r++) for (var c = 0; c < 4; c++) {
      var el = cells[i++];
      el.style.left = c * (m.cell + m.gap) + "px";
      el.style.top = r * (m.cell + m.gap) + "px";
    }
  }

  function renderAll() {
    tilesEl.innerHTML = "";
    tileEls = {};
    layoutCells();
    var m = metrics();
    for (var r = 0; r < 4; r++) for (var c = 0; c < 4; c++) {
      var t = state.grid[r][c];
      if (t) makeTile(t.id, t.value, r, c, m);
    }
    updateHud();
  }

  function animateMove(res, spawned, done) {
    var m = metrics();
    var absorbed = [];
    res.transitions.forEach(function (tr) {
      var el = tileEls[tr.id];
      if (!el) return;
      if (tr.absorbed) { el.classList.add("absorbed"); absorbed.push(el); delete tileEls[tr.id]; }
      place(el, tr.to[0], tr.to[1], m);
    });
    var wait = reduceMotion ? 0 : SLIDE_MS;
    setTimeout(function () {
      absorbed.forEach(function (el) { if (el.parentNode) el.parentNode.removeChild(el); });
      res.mergedIds.forEach(function (id) {
        var el = tileEls[id];
        if (!el) return;
        var v = null;
        for (var r = 0; r < 4; r++) for (var c = 0; c < 4; c++) if (state.grid[r][c] && state.grid[r][c].id === id) v = state.grid[r][c].value;
        if (v) setTileValue(el, v);
        el.classList.remove("absorbed");
        void el.offsetWidth;
        el.classList.add("merged");
        setTimeout(function () { el.classList.remove("merged"); }, 240);
      });
      if (spawned) {
        var ne = makeTile(spawned.id, spawned.value, spawned.row, spawned.col, m);
        ne.classList.add("fresh");
        setTimeout(function () { ne.classList.remove("fresh"); }, 220);
      }
      done();
    }, wait);
  }

  function updateHud() {
    scoreEl.textContent = state.score.toLocaleString("ko-KR");
    bestEl.textContent = best.toLocaleString("ko-KR");
    undoBtn.disabled = !state.prev;
  }

  function showGain(n) {
    gainEl.textContent = "+" + n.toLocaleString("ko-KR");
    gainEl.classList.remove("show");
    void gainEl.offsetWidth;
    gainEl.classList.add("show");
  }

  /* ---------- 안내 창 ---------- */
  function button(label, cls, fn) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "btn " + (cls || "");
    b.textContent = label;
    b.addEventListener("click", fn);
    return b;
  }

  function showOverlay(kind, emoji, emojiCls, title, text, buttons) {
    overlay.dataset.kind = kind;
    ovEmoji.textContent = emoji;
    ovEmoji.className = "emoji " + (emojiCls || "");
    ovTitle.textContent = title;
    ovText.textContent = text;
    ovRow.innerHTML = "";
    ovRow.className = "row" + (buttons.length === 1 ? " one" : "");
    buttons.forEach(function (b) { ovRow.appendChild(b); });
    overlay.hidden = false;
    var first = ovRow.querySelector("button");
  }
  function hideOverlay() { overlay.hidden = true; overlay.dataset.kind = ""; }

  function showWin() {
    showOverlay("win", "2048", "", "2048을 만들었어요!", "이번 점수는 " + state.score.toLocaleString("ko-KR") + "점이에요.", [
      button("계속하기", "", function () { state.keepGoing = true; hideOverlay(); save(); }),
      button("새 게임", "secondary", function () { newGame(); })
    ]);
  }
  function showOver() {
    var btns = [];
    if (state.prev) btns.push(button("되돌리기", "secondary", function () { undo(); }));
    btns.push(button("새 게임", "", function () { newGame(); }));
    showOverlay("over", "!", "over", "게임 오버", "더 움직일 수 없어요. 점수는 " + state.score.toLocaleString("ko-KR") + "점이에요.", btns);
  }
  function askNew() {
    showOverlay("confirm", "↻", "ask", "새 게임을 시작할까요?", "지금 하던 게임은 사라져요.", [
      button("취소", "secondary", function () { hideOverlay(); }),
      button("새 게임", "", function () { newGame(); })
    ]);
  }

  /* ---------- 입력 ---------- */
  var KEYS = {
    ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down",
    a: "left", d: "right", w: "up", s: "down", A: "left", D: "right", W: "up", S: "down"
  };
  window.addEventListener("keydown", function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (document.body.classList.contains("starting") || document.body.classList.contains("dr-open")) return;
    var dir = KEYS[e.key];
    if (!dir) {
      if (e.key === "Escape" && overlay.dataset.kind === "confirm") hideOverlay();
      return;
    }
    e.preventDefault();
    if (!overlay.hidden) return;
    doMove(dir);
  });

  var startX = 0, startY = 0, tracking = false;
  board.addEventListener("touchstart", function (e) {
    if (e.touches.length !== 1) { tracking = false; return; }
    startX = e.touches[0].clientX; startY = e.touches[0].clientY; tracking = true;
  }, { passive: true });
  board.addEventListener("touchmove", function (e) { if (tracking) e.preventDefault(); }, { passive: false });
  board.addEventListener("touchend", function (e) {
    if (!tracking) return;
    tracking = false;
    var t = e.changedTouches[0];
    var dx = t.clientX - startX, dy = t.clientY - startY;
    var ax = Math.abs(dx), ay = Math.abs(dy);
    if (Math.max(ax, ay) < 24) return;
    if (!overlay.hidden) return;
    if (ax > ay) doMove(dx > 0 ? "right" : "left");
    else doMove(dy > 0 ? "down" : "up");
  }, { passive: true });
  board.addEventListener("touchcancel", function () { tracking = false; });
  // 보드 밖 화면 전체가 당겨져 흔들리지 않게
  document.addEventListener("touchmove", function (e) { if (e.touches.length === 1) e.preventDefault(); }, { passive: false });
  document.addEventListener("gesturestart", function (e) { e.preventDefault(); });

  undoBtn.addEventListener("click", function () { undo(); undoBtn.blur(); });
  newBtn.addEventListener("click", function () {
    newBtn.blur();
    if (inProgress()) askNew(); else newGame();
  });

  function applyTheme(t) {
    document.documentElement.setAttribute("data-theme", t);
    themeBtn.textContent = t === "dark" ? "☀️" : "🌙";
    themeBtn.setAttribute("aria-label", t === "dark" ? "밝은 화면으로 바꾸기" : "어두운 화면으로 바꾸기");
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", t === "dark" ? "#0b1436" : "#e8ecff");
  }
  function setTheme(next, silent) {
    if (next !== "light" && next !== "dark") return;
    applyTheme(next);
    if (!silent && canStore()) window.NPAccount.saveTheme(next);
    if (window.NPAccount && window.NPAccount.refreshDrawer) window.NPAccount.refreshDrawer();
  }
  themeBtn.addEventListener("click", function () {
    setTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark");
    themeBtn.blur();
  });

  window.addEventListener("resize", function () { if (state) renderAll(); });

  /* ---------- 시작 ---------- */
  for (var i = 0; i < 16; i++) { var c = document.createElement("div"); c.className = "cell"; cellsEl.appendChild(c); }
  applyTheme(document.documentElement.getAttribute("data-theme") || "dark");
  // 저장된 기록은 로그인 뒤 계정 모듈이 클라우드에서 받아 넣어요. 그 전에는 새 게임(메모리)으로 시작해요.
  loadSaved(null, 0, true);

  if ("serviceWorker" in navigator && location.protocol.indexOf("http") === 0) {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
  }

  // 시안·점검용: 원하는 판을 넣을 수 있어요
  window.NumPuzzleGame = { loadSaved: loadSaved, setTheme: setTheme };
  if (window.NPAccount && window.NPAccount.attach) window.NPAccount.attach(window.NumPuzzleGame);

  window.NumPuzzle = {
    setState: function (values, opts) {
      opts = opts || {};
      state = {
        grid: L.fromValues(values), score: opts.score || 0, won: !!opts.won, keepGoing: !!opts.keepGoing,
        over: false, moves: opts.moves == null ? 1 : opts.moves, prev: null, nextId: 100
      };
      if (opts.undo !== false && state.moves > 0) state.prev = snapshot();
      if (opts.best != null) best = opts.best;
      if (state.score > best) best = state.score;
      hideOverlay();
      renderAll();
      if (L.isGameOver(state.grid)) { state.over = true; showOver(); }
      else if (L.hasWon(state.grid) && !state.keepGoing) { state.won = true; showWin(); }
      save();
    },
    getState: function () { return { grid: L.toValues(state.grid), score: state.score, best: best, over: state.over, won: state.won, moves: state.moves, canUndo: !!state.prev }; }
  };
})();
