/**
 * engine.js — Moteur du jeu Songho
 * Variante Ewondo/Bulu, Cameroun
 * Pur JS, zero DOM, zero réseau.
 * Utilisable côté serveur (require) ET côté client (copie dans public/).
 */

const RULES = {
  pitsPerPlayer: 7,
  initialSeeds: 5,
  totalSeeds: 70,
  victoryScore: 40,
  lowBoardLimit: 10,
  captureValues: new Set([2, 3, 4]),
  maxNormal: 13
};

const CYCLE = [
  {p:"north",i:0},{p:"north",i:1},{p:"north",i:2},{p:"north",i:3},
  {p:"north",i:4},{p:"north",i:5},{p:"north",i:6},
  {p:"south",i:6},{p:"south",i:5},{p:"south",i:4},{p:"south",i:3},
  {p:"south",i:2},{p:"south",i:1},{p:"south",i:0}
];

const OPP_PATH = {
  north: [
    {p:"south",i:6},{p:"south",i:5},{p:"south",i:4},{p:"south",i:3},
    {p:"south",i:2},{p:"south",i:1},{p:"south",i:0}
  ],
  south: [
    {p:"north",i:0},{p:"north",i:1},{p:"north",i:2},{p:"north",i:3},
    {p:"north",i:4},{p:"north",i:5},{p:"north",i:6}
  ]
};

function other(pl)            { return pl === "north" ? "south" : "north"; }
function sumArr(a)            { return a.reduce((t,v)=>t+v,0); }
function samePit(a,b)         { return a.p===b.p && a.i===b.i; }
function attackPit(pl)        { return pl==="north" ? {p:"north",i:6} : {p:"south",i:0}; }
function opponentFirstPit(pl) { return pl==="north" ? {p:"south",i:6} : {p:"north",i:0}; }

function cycleIndexOf(pos) {
  return CYCLE.findIndex(x => samePit(x, pos));
}
function nextPositionsAfter(src) {
  const start = cycleIndexOf(src);
  const out = [];
  for (let s = 1; s <= 13; s++) out.push(CYCLE[(start+s) % 14]);
  return out;
}

function cloneState(s) {
  return {
    board:         { north: [...s.board.north], south: [...s.board.south] },
    scores:        { north: s.scores.north, south: s.scores.south },
    currentPlayer: s.currentPlayer,
    status:        s.status,
    winner:        s.winner,
    reason:        s.reason,
    moveNumber:    s.moveNumber,
    history:       s.history.map(x => Object.assign({}, x))
  };
}

function createGame(startingPlayer = "south") {
  return {
    board:         { north: [5,5,5,5,5,5,5], south: [5,5,5,5,5,5,5] },
    scores:        { north: 0, south: 0 },
    currentPlayer: startingPlayer,
    status:        "playing",
    winner:        null,
    reason:        null,
    moveNumber:    0,
    history:       []
  };
}

/* ── Semaille normale ── */
function sowNormal(state, pl, idx) {
  const seeds = state.board[pl][idx];
  const src = {p:pl, i:idx};
  state.board[pl][idx] = 0;
  const path = nextPositionsAfter(src);
  const visited = [];
  for (let k = 0; k < seeds; k++) {
    const pos = path[k];
    state.board[pos.p][pos.i]++;
    visited.push(pos);
  }
  return { visited, lastPosition: visited[visited.length-1], specialCapture: 0 };
}

/* ── Semaille grenier ── */
function sowGranary(state, pl, idx) {
  const seeds = state.board[pl][idx];
  state.board[pl][idx] = 0;
  const visited = [];
  let remaining = seeds;
  for (const pos of nextPositionsAfter({p:pl,i:idx})) {
    state.board[pos.p][pos.i]++;
    visited.push(pos);
    remaining--;
  }
  const path = OPP_PATH[pl];
  let specialCapture = 0;
  for (let k = 0; k < remaining; k++) {
    const pos = path[k % path.length];
    const isLast  = k === remaining - 1;
    const isFirst = samePit(pos, opponentFirstPit(pl));
    if (isLast && isFirst) {
      specialCapture = 1;
      visited.push(pos);
    } else {
      state.board[pos.p][pos.i]++;
      visited.push(pos);
    }
  }
  return { visited, lastPosition: visited[visited.length-1], specialCapture };
}

function sow(state, pl, idx) {
  const s = state.board[pl][idx];
  if (s <= 0) throw new Error("Case vide.");
  return s <= 13 ? sowNormal(state, pl, idx) : sowGranary(state, pl, idx);
}

/* ── Capture ── */
function isCaptureValue(n) { return RULES.captureValues.has(n); }

function canStartCapture(state, pl, last) {
  if (last.p === pl) return false;
  if (samePit(last, opponentFirstPit(pl))) return false;
  return isCaptureValue(state.board[last.p][last.i]);
}

function captureChainPositions(state, pl, lastPos) {
  const path = OPP_PATH[pl];
  const li = path.findIndex(x => samePit(x, lastPos));
  if (li <= 0) return [];
  const captured = [];
  for (let k = li; k >= 0; k--) {
    const pos = path[k];
    const cnt = state.board[pos.p][pos.i];
    if (!isCaptureValue(cnt)) break;
    captured.push({ p: pos.p, i: pos.i, seeds: cnt });
  }
  return captured;
}

function wouldEmptyOpponent(state, pl, captureList) {
  const opp = other(pl);
  const rem = [...state.board[opp]];
  for (const c of captureList) if (c.p === opp) rem[c.i] -= c.seeds;
  return sumArr(rem) === 0;
}

function applyCaptureIfAllowed(state, pl, captureList) {
  if (!captureList.length) return 0;
  if (wouldEmptyOpponent(state, pl, captureList)) return 0;
  let total = 0;
  for (const c of captureList) {
    state.board[c.p][c.i] -= c.seeds;
    total += c.seeds;
  }
  state.scores[pl] += total;
  return total;
}

function resolveCaptures(state, pl, sowRes) {
  if (sowRes.specialCapture > 0) {
    state.scores[pl] += sowRes.specialCapture;
    return { captured: sowRes.specialCapture, type: "special-granary", captureList: [] };
  }
  const last = sowRes.lastPosition;
  if (!canStartCapture(state, pl, last)) return { captured:0, type:"none", captureList:[] };
  const captureList = captureChainPositions(state, pl, last);
  const captured    = applyCaptureIfAllowed(state, pl, captureList);
  return {
    captured,
    type: captured > 0 ? (captureList.length > 1 ? "chain" : "normal") : "none",
    cancelledBecauseStarvation: captured === 0 && captureList.length > 0,
    captureList
  };
}

/* ── Case d'attaque ── */
function isAttackPitMove(pl, idx) {
  const ap = attackPit(pl);
  return ap.p === pl && ap.i === idx;
}
function wouldMoveCapture(state, pl, idx) {
  const sim = cloneState(state);
  const res = sow(sim, pl, idx);
  if (res.specialCapture > 0) return true;
  return canStartCapture(sim, pl, res.lastPosition);
}
function isForbiddenAttackMove(state, pl, idx) {
  if (!isAttackPitMove(pl, idx)) return false;
  const s = state.board[pl][idx];
  if (s === 1) return true;
  if (s === 2) return !wouldMoveCapture(state, pl, idx);
  return false;
}

/* ── Solidarité ── */
function opponentCampIsEmpty(state, pl) { return sumArr(state.board[other(pl)]) === 0; }

function countDeliveredToOpponent(state, pl, idx) {
  const sim    = cloneState(state);
  const before = sumArr(sim.board[other(pl)]);
  sow(sim, pl, idx);
  return sumArr(sim.board[other(pl)]) - before;
}

function ownNonEmptyMoves(state, pl) {
  const moves = [];
  for (let i = 0; i < 7; i++)
    if (state.board[pl][i] > 0) moves.push({ player:pl, pitIndex:i });
  return moves;
}

function getSolidarityMoves(state, pl) {
  const cands    = ownNonEmptyMoves(state, pl);
  const ordinary = cands.filter(m => !isForbiddenAttackMove(state, pl, m.pitIndex));
  const enriched = ordinary.map(m => ({ ...m, delivered: countDeliveredToOpponent(state, pl, m.pitIndex) }));

  const atLeast7 = enriched.filter(m => m.delivered >= 7);
  if (atLeast7.length) return atLeast7;

  const positive = enriched.filter(m => m.delivered > 0);
  if (positive.length) {
    const maxD = Math.max(...positive.map(m => m.delivered));
    return positive.filter(m => m.delivered === maxD);
  }
  const forced = cands.filter(m => isAttackPitMove(pl, m.pitIndex) && [1,2].includes(state.board[pl][m.pitIndex]));
  return forced.map(m => ({ ...m, forcedDonation: true }));
}

function getLegalMoves(state) {
  const pl = state.currentPlayer;
  if (state.status !== "playing") return [];
  if (opponentCampIsEmpty(state, pl)) return getSolidarityMoves(state, pl);
  return ownNonEmptyMoves(state, pl).filter(m => !isForbiddenAttackMove(state, pl, m.pitIndex));
}

/* ── Fin de partie ── */
function boardSeeds(state)  { return sumArr(state.board.north) + sumArr(state.board.south); }
function totalSeeds(state)  { return state.scores.north + state.scores.south + boardSeeds(state); }

function collectRemainingSeeds(state) {
  state.scores.north += sumArr(state.board.north);
  state.scores.south += sumArr(state.board.south);
  state.board.north = [0,0,0,0,0,0,0];
  state.board.south = [0,0,0,0,0,0,0];
}

function computeWinner(state) {
  if (state.scores.north >= 40) return "north";
  if (state.scores.south >= 40) return "south";
  if (state.scores.north > state.scores.south) return "north";
  if (state.scores.south > state.scores.north) return "south";
  return "draw";
}

function resolveEndGameAfterMove(state) {
  if (state.scores.north >= 40 || state.scores.south >= 40) {
    state.status = "ended"; state.reason = "score_40"; state.winner = computeWinner(state); return;
  }
  if (boardSeeds(state) < 10) {
    collectRemainingSeeds(state);
    state.status = "ended"; state.reason = "low_board"; state.winner = computeWinner(state); return;
  }
}

function resolveEndGameBeforeTurn(state) {
  if (getLegalMoves(state).length > 0) return;
  collectRemainingSeeds(state);
  state.status = "ended"; state.reason = "solidarity_impossible"; state.winner = computeWinner(state);
}

function assertTotalSeeds(state) {
  const t = totalSeeds(state);
  if (t !== 70) throw new Error(`Invariant: ${t} graines (attendu 70).`);
}

function applyForcedDonation(state, pl, idx) {
  const seeds = state.board[pl][idx];
  state.board[pl][idx] = 0;
  state.scores[other(pl)] += seeds;
  return { type:"forced-donation", donated: seeds };
}

function validateMove(state, move) {
  if (state.status !== "playing") return { ok:false, reason:"Partie terminée." };
  if (move.player !== state.currentPlayer) return { ok:false, reason:"Pas votre tour." };
  if (move.pitIndex < 0 || move.pitIndex > 6) return { ok:false, reason:"Case inconnue." };
  if (state.board[move.player][move.pitIndex] <= 0) return { ok:false, reason:"Case vide." };
  const legal = getLegalMoves(state);
  if (!legal.some(m => m.player===move.player && m.pitIndex===move.pitIndex))
    return { ok:false, reason:"Coup interdit." };
  return { ok:true };
}

function applyMove(state, move) {
  const v = validateMove(state, move);
  if (!v.ok) return { state, ok:false, error:v.reason };

  const legal = getLegalMoves(state);
  const lm    = legal.find(m => m.player===move.player && m.pitIndex===move.pitIndex);

  let actionResult;
  if (lm && lm.forcedDonation) {
    actionResult = applyForcedDonation(state, move.player, move.pitIndex);
  } else {
    const sowing  = sow(state, move.player, move.pitIndex);
    const capture = resolveCaptures(state, move.player, sowing);
    actionResult  = { type:"sow", sowing, capture };
  }

  state.moveNumber++;
  state.history.push({
    moveNumber: state.moveNumber,
    player:     move.player,
    pitIndex:   move.pitIndex,
    result:     actionResult
  });

  resolveEndGameAfterMove(state);
  if (state.status === "playing") {
    state.currentPlayer = other(state.currentPlayer);
    resolveEndGameBeforeTurn(state);
  }

  assertTotalSeeds(state);
  return { state, ok:true, action:actionResult };
}

/* ── Export Node.js ── */
if (typeof module !== "undefined") {
  module.exports = { createGame, applyMove, getLegalMoves, cloneState, other, sumArr, boardSeeds };
}
