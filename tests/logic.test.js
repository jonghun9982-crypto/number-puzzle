const L = require("../logic.js");
let pass = 0, fail = 0;
function eq(name, a, b) {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  if (ok) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name, "got", JSON.stringify(a), "want", JSON.stringify(b)); }
}
function ok(name, cond) { if (cond) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name); } }
const mv = (rows, dir) => L.toValues(L.move(L.fromValues(rows), dir).grid);

eq("[2,2,2,2] left -> [4,4,0,0]", mv([[2,2,2,2],[0,0,0,0],[0,0,0,0],[0,0,0,0]], "left")[0], [4,4,0,0]);
eq("[2,2,4,0] left -> [4,4,0,0]", mv([[2,2,4,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]], "left")[0], [4,4,0,0]);
eq("[4,4,8,8] left -> [8,16,0,0]", mv([[4,4,8,8],[0,0,0,0],[0,0,0,0],[0,0,0,0]], "left")[0], [8,16,0,0]);
eq("[4,4,4,0] left -> [8,4,0,0] (no double merge)", mv([[4,4,4,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]], "left")[0], [8,4,0,0]);
eq("[0,4,4,4] left -> [8,4,0,0]", mv([[0,4,4,4],[0,0,0,0],[0,0,0,0],[0,0,0,0]], "left")[0], [8,4,0,0]);
eq("[4,4,4,4] left -> [8,8,0,0]", mv([[4,4,4,4],[0,0,0,0],[0,0,0,0],[0,0,0,0]], "left")[0], [8,8,0,0]);
eq("[2,0,2,0] left -> [4,0,0,0]", mv([[2,0,2,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]], "left")[0], [4,0,0,0]);
eq("[2,2,2,2] right -> [0,0,4,4]", mv([[2,2,2,2],[0,0,0,0],[0,0,0,0],[0,0,0,0]], "right")[0], [0,0,4,4]);
eq("[4,4,4,0] right -> [0,0,4,8]", mv([[4,4,4,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]], "right")[0], [0,0,4,8]);
eq("[2,2,4,4] right -> [0,0,4,8]", mv([[2,2,4,4],[0,0,0,0],[0,0,0,0],[0,0,0,0]], "right")[0], [0,0,4,8]);
const up = mv([[2,0,0,0],[2,0,0,0],[2,0,0,0],[2,0,0,0]], "up").map(r => r[0]);
eq("[2,2,2,2] up -> [4,4,0,0]", up, [4,4,0,0]);
const down = mv([[4,0,0,0],[4,0,0,0],[8,0,0,0],[8,0,0,0]], "down").map(r => r[0]);
eq("[4,4,8,8] down -> [0,0,8,16]", down, [0,0,8,16]);
const down3 = mv([[4,0,0,0],[4,0,0,0],[4,0,0,0],[0,0,0,0]], "down").map(r => r[0]);
eq("[4,4,4,0] down -> [0,0,4,8]", down3, [0,0,4,8]);

const g = L.move(L.fromValues([[2,2,2,2],[0,0,0,0],[0,0,0,0],[0,0,0,0]]), "left");
eq("score gain for [2,2,2,2] = 8", g.gained, 8);
ok("moved flag true", g.moved);
const nm = L.move(L.fromValues([[2,4,8,16],[0,0,0,0],[0,0,0,0],[0,0,0,0]]), "left");
ok("no move when nothing changes", !nm.moved && nm.gained === 0);
const slide = L.move(L.fromValues([[0,0,0,2],[0,0,0,0],[0,0,0,0],[0,0,0,0]]), "left");
ok("slide without merge counts as move", slide.moved);

// spawn probabilities
let c2 = 0, c4 = 0, n = 20000;
for (let i = 0; i < n; i++) { const gr = L.emptyGrid(); const s = L.spawn(gr, 1); if (s.value === 2) c2++; else if (s.value === 4) c4++; }
ok("spawn only 2 or 4", c2 + c4 === n);
ok("spawn ~90% 2 (got " + (c2 / n).toFixed(3) + ")", Math.abs(c2 / n - 0.9) < 0.02);
const full = L.fromValues([[2,4,2,4],[4,2,4,2],[2,4,2,4],[4,2,4,2]]);
ok("spawn on full board returns null", L.spawn(full, 99) === null);
const one = L.fromValues([[2,4,2,4],[4,0,4,2],[2,4,2,4],[4,2,4,2]]);
const sp = L.spawn(one, 99);
ok("spawn goes to the only empty cell", sp.row === 1 && sp.col === 1);

// game over
ok("game over: full board, no equal neighbours", L.isGameOver(full));
ok("not over: full board with equal neighbours", !L.isGameOver(L.fromValues([[2,2,2,4],[4,2,4,2],[2,4,2,4],[4,2,4,2]])));
ok("not over: vertical equal neighbours", !L.isGameOver(L.fromValues([[2,4,2,4],[2,2,4,2],[4,4,2,4],[8,2,4,2]])));
ok("not over: empty cell exists", !L.isGameOver(L.fromValues([[2,4,2,4],[4,2,4,2],[2,4,0,4],[4,2,4,2]])));
ok("not over: empty board", !L.isGameOver(L.emptyGrid()));

// win
ok("win when 2048 exists", L.hasWon(L.fromValues([[2048,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]])));
ok("no win with 1024", !L.hasWon(L.fromValues([[1024,1024,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]])));
const w = L.move(L.fromValues([[1024,1024,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]]), "left");
ok("merge to 2048 wins", L.hasWon(w.grid) && w.gained === 2048);

// ids preserved for animation
const t = L.move(L.fromValues([[2,0,2,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]]), "left");
ok("merged tile keeps first tile id", t.grid[0][0].id === 1 && t.mergedIds.length === 1 && t.mergedIds[0] === 1);
ok("transitions include absorbed tile", t.transitions.filter(x => x.absorbed).length === 1);

// random play never produces invalid values
let rng = 12345; const rand = () => { rng = (rng * 1103515245 + 12345) % 2147483648; return rng / 2147483648; };
let grid = L.emptyGrid(); let id = 1; let s1 = L.spawn(grid, id++, rand); let s2 = L.spawn(grid, id++, rand);
let moves = 0, bad = false;
const dirs = ["left","right","up","down"];
while (!L.isGameOver(grid) && moves < 5000) {
  const d = dirs[Math.floor(rand() * 4)];
  const r = L.move(grid, d);
  if (r.moved) { grid = r.grid; const s = L.spawn(grid, id++, rand); moves++;
    for (const row of L.toValues(grid)) for (const v of row) if (v && (v < 2 || (v & (v - 1)) !== 0)) bad = true; }
}
ok("random game ends in game over (" + moves + " moves)", L.isGameOver(grid));
ok("all tile values are powers of two", !bad);

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
