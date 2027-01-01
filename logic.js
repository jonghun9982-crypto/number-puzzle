/* 숫자 합치기 — 게임 규칙 (화면과 분리되어 있어 node에서도 테스트할 수 있어요) */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NumPuzzleLogic = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var SIZE = 4;
  var WIN_VALUE = 2048;

  function emptyGrid() {
    var g = [];
    for (var r = 0; r < SIZE; r++) g.push([null, null, null, null]);
    return g;
  }

  function cloneGrid(grid) {
    return grid.map(function (row) {
      return row.map(function (t) { return t ? { id: t.id, value: t.value } : null; });
    });
  }

  /* 방향별로 "이동 방향 앞쪽부터" 줄을 읽기 위한 좌표 */
  function lineCoords(dir, i) {
    var coords = [];
    for (var k = 0; k < SIZE; k++) {
      if (dir === "left") coords.push([i, k]);
      else if (dir === "right") coords.push([i, SIZE - 1 - k]);
      else if (dir === "up") coords.push([k, i]);
      else coords.push([SIZE - 1 - k, i]);
    }
    return coords;
  }

  /* grid: 4x4, 칸은 null 또는 {id, value}. 반환: 새 grid, 점수 증가, 움직임 여부, 이동 목록, 합쳐진 타일 id */
  function move(grid, dir) {
    var next = emptyGrid();
    var gained = 0;
    var moved = false;
    var transitions = [];
    var mergedIds = [];
    for (var i = 0; i < SIZE; i++) {
      var coords = lineCoords(dir, i);
      var tiles = [];
      coords.forEach(function (c, k) {
        var t = grid[c[0]][c[1]];
        if (t) tiles.push({ tile: t, k: k });
      });
      var slot = 0;
      for (var j = 0; j < tiles.length; j++) {
        var a = tiles[j];
        var b = tiles[j + 1];
        var dest = coords[slot];
        if (b && a.tile.value === b.tile.value) {
          var value = a.tile.value * 2;
          next[dest[0]][dest[1]] = { id: a.tile.id, value: value };
          gained += value;
          mergedIds.push(a.tile.id);
          transitions.push({ id: a.tile.id, from: coords[a.k], to: dest, value: a.tile.value, merged: true });
          transitions.push({ id: b.tile.id, from: coords[b.k], to: dest, value: b.tile.value, merged: true, absorbed: true });
          moved = true;
          j++;
        } else {
          next[dest[0]][dest[1]] = { id: a.tile.id, value: a.tile.value };
          transitions.push({ id: a.tile.id, from: coords[a.k], to: dest, value: a.tile.value, merged: false });
          if (a.k !== slot) moved = true;
        }
        slot++;
      }
    }
    return { grid: next, gained: gained, moved: moved, transitions: transitions, mergedIds: mergedIds };
  }

  function emptyCells(grid) {
    var out = [];
    for (var r = 0; r < SIZE; r++) for (var c = 0; c < SIZE; c++) if (!grid[r][c]) out.push([r, c]);
    return out;
  }

  /* 새 타일: 90% 확률로 2, 10% 확률로 4 */
  function spawn(grid, nextId, rng) {
    rng = rng || Math.random;
    var cells = emptyCells(grid);
    if (!cells.length) return null;
    var pick = cells[Math.floor(rng() * cells.length)];
    var value = rng() < 0.9 ? 2 : 4;
    grid[pick[0]][pick[1]] = { id: nextId, value: value };
    return { id: nextId, value: value, row: pick[0], col: pick[1] };
  }

  function canMove(grid) {
    if (emptyCells(grid).length) return true;
    for (var r = 0; r < SIZE; r++) {
      for (var c = 0; c < SIZE; c++) {
        var v = grid[r][c].value;
        if (c + 1 < SIZE && grid[r][c + 1].value === v) return true;
        if (r + 1 < SIZE && grid[r + 1][c].value === v) return true;
      }
    }
    return false;
  }

  function isGameOver(grid) { return !canMove(grid); }

  function hasWon(grid) {
    for (var r = 0; r < SIZE; r++) for (var c = 0; c < SIZE; c++) {
      if (grid[r][c] && grid[r][c].value >= WIN_VALUE) return true;
    }
    return false;
  }

  function maxId(grid) {
    var m = 0;
    for (var r = 0; r < SIZE; r++) for (var c = 0; c < SIZE; c++) if (grid[r][c] && grid[r][c].id > m) m = grid[r][c].id;
    return m;
  }

  /* 숫자 배열로 쉽게 만들기 (테스트·시안용). 0은 빈 칸 */
  function fromValues(values) {
    var id = 1;
    return values.map(function (row) {
      return row.map(function (v) { return v ? { id: id++, value: v } : null; });
    });
  }
  function toValues(grid) {
    return grid.map(function (row) { return row.map(function (t) { return t ? t.value : 0; }); });
  }

  return {
    SIZE: SIZE, WIN_VALUE: WIN_VALUE,
    emptyGrid: emptyGrid, cloneGrid: cloneGrid, move: move, spawn: spawn,
    emptyCells: emptyCells, canMove: canMove, isGameOver: isGameOver, hasWon: hasWon,
    maxId: maxId, fromValues: fromValues, toValues: toValues
  };
});
