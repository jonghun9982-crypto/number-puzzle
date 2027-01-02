// 숫자 합치기 — 로그인·저장·GA4·서랍 규칙 점검 (소스 기준)
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const rd = f => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
function ok(name, cond) { if (cond) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name); } }

const app = rd("app.js"), acc = rd("js/account.js"), ga = rd("js/ga.js"), cfg = rd("js/firebase-config.js");
const html = rd("index.html"), sw = rd("sw.js"), css = rd("style.css");

ok("app.js never touches localStorage", !/localStorage/.test(app));
ok("app.js saves only when logged in", /function save\(\) \{\s*if \(!canStore\(\)\) return;/.test(app));
ok("game events: game_start, game_over, undo", /track\("game_start"\)/.test(app) && /track\("game_over"/.test(app) && /track\("undo"\)/.test(app));
ok("game_over sends score bucket", /score_bucket: window\.NPGA \? window\.NPGA\.scoreBucket/.test(app));

ok("config file holds placeholders", /PLACEHOLDER_API_KEY/.test(cfg) && /projectId: "number-puzzle-app"/.test(cfg) && /G-PLACEHOLDER/.test(cfg));
ok("config loaded before ga and account", html.indexOf("js/firebase-config.js") < html.indexOf("js/ga.js") && html.indexOf("js/ga.js") < html.indexOf("js/account.js"));
ok("no real api key committed", !/AIza[0-9A-Za-z_-]{20,}/.test(cfg + acc + html));

ok("Firebase SDK 10.12.5 from gstatic", acc.includes("https://www.gstatic.com/firebasejs/10.12.5/"));
const loginBody = acc.slice(acc.indexOf("function login()"), acc.indexOf("function logout()"));
ok("signInWithPopup is the first call path in login", loginBody.indexOf("signInWithPopup") > 0 && !/await /.test(loginBody.slice(0, loginBody.indexOf("signInWithPopup"))));
ok("falls back to signInWithRedirect", /signInWithRedirect/.test(loginBody) && /auth\/popup-blocked/.test(loginBody));
ok("cloud doc users/{uid}/apps/number-puzzle", /doc\(db, "users", u, "apps", APP\)/.test(acc) && /var APP = "number-puzzle"/.test(acc));
ok("cloud-first download on login", /getDocFromServer/.test(acc));
ok("legacy keys moved to numpuzzle.legacy", /KEY_LEGACY = "numpuzzle.legacy"/.test(acc) && /lsDel\(KEY_GAME\); lsDel\(KEY_BEST\); lsDel\(KEY_THEME\)/.test(acc));
ok("legacy best carried once", /bestCarried/.test(acc));
ok("writes debounced", /scheduleSave/.test(acc) && /setTimeout\(flushSave/.test(acc));
ok("logout wipes local cache", /function leaveAccount\(\)[\s\S]*wipeCache\(\)/.test(acc));
ok("mock only on localhost or placeholder config", /if \(isLocal \|\| !configured\)/.test(acc));

ok("GA: anonymize_ip, signals off, ad personalization off", /anonymize_ip: true/.test(ga) && /allow_google_signals: false/.test(ga) && /allow_ad_personalization_signals: false/.test(ga));
ok("GA: URL without query/hash", /page_location: location\.origin \+ location\.pathname/.test(ga));
ok("GA: ga_optout and ?me=1", /K = "ga_optout"/.test(ga) && /\[\?&\]me=1/.test(ga));
ok("GA: placeholder id does not load gtag", /PLACEHOLDER/.test(ga) && /configured/.test(ga));

ok("start screen buttons", /Google로 로그인/.test(acc) && /로그인 없이 둘러보기/.test(acc));
ok("guest note", /로그인하면 기록이 저장돼요/.test(html));
ok("top-left menu button", /id="menuBtn"/.test(html) && html.indexOf('id="menuBtn"') < html.indexOf('class="brand"'));
["내 계정", "지금 동기화", "라이트", "다크", "내 기기 분석 제외", "기록 전체 삭제", "개인정보 안내", "로그아웃"].forEach(t => ok("drawer has " + t, acc.includes(t)));

ok("service worker cache bumped to v2", /CACHE = "numpuzzle-v2"/.test(sw));
ok("service worker caches new scripts", ["js/firebase-config.js", "js/ga.js", "js/account.js"].every(f => sw.includes(f)));
ok("no beige colors", !/#f5f5dc|#f5f0e1|beige/i.test(css));

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
