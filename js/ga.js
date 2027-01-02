/* 숫자 합치기 — Google Analytics 4 (맥박 노트·My Sleep 방식)
   화면 방문과 게임 이벤트(game_start, game_over, undo) 횟수만 세요. 계정 정보나 기록 내용은 보내지 않아요.
   - anonymize_ip, Google 신호·광고 개인 최적화 끔, 주소는 ?·# 없이 보냄
   - 「내 기기 분석 제외」: ga_optout = '1' 이면 아무것도 보내지 않음. 주소에 ?me=1 이 있으면 제외로 저장
   - 측정 ID가 PLACEHOLDER이면 GA를 불러오지 않음 */
(function () {
  "use strict";
  var C = window.NP_CONFIG || {};
  var ID = String(C.gaMeasurementId || "");
  var K = "ga_optout";
  var configured = /^G-[A-Z0-9]{4,}$/.test(ID) && ID.indexOf("PLACEHOLDER") < 0;
  try { if (/[?&]me=1(?:&|$)/.test(location.search)) localStorage.setItem(K, "1"); } catch (e) {}
  function optedOut() { try { return localStorage.getItem(K) === "1"; } catch (e) { return false; } }
  var off = optedOut();
  if (off && configured) window["ga-disable-" + ID] = true;
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  window.gtag = window.gtag || gtag;
  var loaded = false;
  function load() {
    if (loaded || !configured || off) return;
    loaded = true;
    gtag("js", new Date());
    gtag("config", ID, {
      anonymize_ip: true, allow_google_signals: false, allow_ad_personalization_signals: false,
      page_title: "숫자 합치기", page_location: location.origin + location.pathname, page_referrer: ""
    });
    var s = document.createElement("script"); s.async = true;
    s.src = "https://www.googletagmanager.com/gtag/js?id=" + ID;
    document.head.appendChild(s);
  }
  load();
  var sent = [];
  window.NPGA = {
    configured: function () { return configured; },
    optedOut: optedOut,
    setOptOut: function (v) {
      try { if (v) localStorage.setItem(K, "1"); else localStorage.removeItem(K); } catch (e) {}
      off = !!v;
      if (configured) window["ga-disable-" + ID] = off;
      if (!off) load();
    },
    event: function (name, params) {
      try {
        if (!configured || off || window["ga-disable-" + ID]) return;
        if (!/^[a-z][a-z0-9_]{0,39}$/.test(name)) return;
        gtag("event", name, params || {});
        sent.push(name);
      } catch (e) {}
    },
    // 점수 구간: 0-499, 500-999, 1000-1999, 2000-3999, 4000-7999, 8000+
    scoreBucket: function (n) {
      n = +n || 0;
      if (n < 500) return "0-499";
      if (n < 1000) return "500-999";
      if (n < 2000) return "1000-1999";
      if (n < 4000) return "2000-3999";
      if (n < 8000) return "4000-7999";
      return "8000+";
    },
    _sent: sent
  };
})();
