// Games tab: Tic-tac-toe, Connect Four and Memory match, against the other person in a chat or against the phone.
// Two-player games are one row each in the database; a move sends a few hundred bytes. Games against the phone
// stay on this phone and use no data at all.
import { GAMES, memoryDeck, runningGame } from "./games-lib.js";
import { S, sb, $, el, changed, open, save, alertBox, toast, fileUrl, otherEmail, personByEmail, nameOf, loadGames } from "./state.js";

const PHONE = "phone";
let solo = {};           // games against the phone, one per kind: id "phone:<kind>" -> { id, kind, state }. shortcut: not kept once the app closes
let choosing = null;     // the game whose "who with?" list is open
let thinking = new Map(); // the phone's next move, on a short delay so you can see it; game id -> timer
let lastDrop = "";       // Connect Four: the disc already animated, so a redraw doesn't drop it again
const seen = new Map();  // Memory match: cards the phone has seen, per game id -> Map(index -> face)
const seenOf = (id) => { if (!seen.has(id)) seen.set(id, new Map()); return seen.get(id); };

const soloId = (kind) => `${PHONE}:${kind}`;
const isSolo = (g) => String(g.id).startsWith(`${PHONE}:`);
const allGames = () => [...S.games, ...Object.values(solo)];
const current = () => S.games.find((g) => g.id === S.gameId) ?? solo[S.gameId];
const partnerIn = (chatId) => personByEmail(otherEmail(S.chats.find((c) => c.id === chatId) ?? { members: [] }));
const who = (p) => (p === PHONE ? "The phone" : nameOf(p));
const photosIn = (chatId) => S.messages.filter((m) => m.image_path && (chatId == null || m.chat_id === chatId)).map((m) => m.image_path);
const fresh = (kind, players, chatId) =>
  kind === "memory" ? GAMES.memory.start(players, memoryDeck(photosIn(chatId))) : GAMES[kind].start(players);

function result(s) {
  if (s.winner === "draw") return "It's a draw";
  if (s.winner) return s.winner === S.me ? "You won! 🎉" : `${who(s.winner)} won`;
  return s.turn === S.me ? "Your turn" : `${who(s.turn)}'s turn`;
}

// ---------- the list ----------
const ICONS = {
  tictactoe: '<svg aria-hidden="true" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M14 5v30M26 5v30M5 14h30M5 26h30"/><path d="M7 7l5 5M12 7l-5 5" stroke="var(--accent)"/><circle cx="31" cy="31" r="3" stroke="var(--p2)"/></svg>',
  connect4: '<svg aria-hidden="true" viewBox="0 0 40 40"><rect x="3" y="6" width="34" height="30" rx="5" fill="var(--chip)"/><g fill="var(--wall)"><circle cx="11" cy="14" r="3.5"/><circle cx="20" cy="14" r="3.5"/><circle cx="29" cy="14" r="3.5"/><circle cx="29" cy="23" r="3.5"/></g><circle cx="11" cy="23" r="3.5" fill="var(--p2)"/><circle cx="20" cy="23" r="3.5" fill="var(--accent)"/><circle cx="11" cy="31" r="3.5" fill="var(--accent)"/><circle cx="20" cy="31" r="3.5" fill="var(--p2)"/><circle cx="29" cy="31" r="3.5" fill="var(--accent)"/></svg>',
  memory: '<svg aria-hidden="true" viewBox="0 0 40 40"><rect x="4" y="6" width="14" height="18" rx="3" fill="var(--out)"/><rect x="22" y="6" width="14" height="18" rx="3" fill="var(--in)" stroke="var(--line)"/><text x="29" y="19" font-size="9" text-anchor="middle">🐶</text><rect x="4" y="27" width="14" height="9" rx="3" fill="var(--out)"/><rect x="22" y="27" width="14" height="9" rx="3" fill="var(--out)"/></svg>',
};

export function renderGames() {
  $("#game-kinds").replaceChildren(...Object.entries(GAMES).map(([kind, g]) => {
    const b = el("button", "gkind");
    b.innerHTML = ICONS[kind];
    b.append(el("span", null, g.name));
    b.setAttribute("aria-expanded", choosing === kind);
    b.onclick = () => { choosing = choosing === kind ? null : kind; changed(); };
    return b;
  }));

  const who = $("#game-who");
  who.hidden = !choosing;
  if (choosing) {
    const people = S.chats.filter((c) => c.members.filter((e) => e !== S.myEmail).length === 1).map((c) => [c.id, partnerIn(c.id)]).filter(([, p]) => p); // games are 2-player: 1-to-1 chats only
    // One game of each kind runs at a time: a partner (or the phone) with one going can't be picked again yet.
    const pick = (chatId, label, start) => {
      const busy = !!runningGame(allGames(), choosing, chatId);
      const b = el("button", "gwho", busy ? `${label} · in progress` : label);
      b.disabled = busy;
      if (!busy) b.onclick = start;
      return b;
    };
    who.replaceChildren(el("p", "gwho-title", `Play ${GAMES[choosing].name} with`),
      ...people.map(([chatId, p]) => pick(chatId, p.name, () => startWith(choosing, chatId, p.id))),
      pick(null, "The phone", () => startSolo(choosing)));
  }

  const when = (g) => Date.parse(g.updated_at) || 0;
  const list = [...allGames()].sort((a, b) => (b.turn === S.me) - (a.turn === S.me) || when(b) - when(a)); // your turn first
  $("#game-list").replaceChildren(...(list.length ? list.map((g) => {
    const row = el("div", "row grow");
    const btn = el("button", "tmain");
    btn.onclick = () => openGame(g.id);
    btn.append(el("span", "ttitle", `${GAMES[g.kind].name} with ${isSolo(g) ? "the phone" : partnerIn(g.chat_id)?.name ?? "someone"}`),
      el("span", "tsub" + (g.turn === S.me ? " yours" : ""), result(g.state)));
    row.append(btn);
    return row;
  }) : [el("p", "none", "No games yet. Pick one above to start.")]));
}

async function startWith(kind, chatId, partner) {
  if (runningGame(allGames(), kind, chatId)) return toast("Finish the running game of this kind first.");
  const state = fresh(kind, [S.me, partner], chatId);
  const { data, error } = await sb.from("games").insert({ chat_id: chatId, kind, state }).select().single();
  if (error) return /already running/.test(error.message) ? toast("Finish the running game of this kind first.") : alertBox(error);
  choosing = null;
  S.games = [data, ...S.games.filter((g) => g.id !== data.id)];
  openGame(data.id);
}
function startSolo(kind) {
  if (runningGame(allGames(), kind, null)) return toast("Finish the running game of this kind first.");
  choosing = null;
  const id = soloId(kind);
  seen.delete(id);
  solo[id] = { id, kind, state: fresh(kind, [S.me, PHONE], null) };
  openGame(id);
}
export function openGame(id) {
  S.gameId = id;
  open("game");
}

// ---------- one game ----------
export function renderGame() {
  const g = current();
  if (!g) { $("#game-status").textContent = "This game was removed."; $("#board").replaceChildren(); return; }
  const s = g.state, [p0, p1] = s.players;
  $("#game-title").textContent = GAMES[g.kind].name;
  $("#game-sub").textContent = isSolo(g) ? "against the phone" : `with ${who(s.players.find((p) => p !== S.me))}`;
  $("#game-players").replaceChildren(...[[p0, "p0"], [p1, "p1"]].map(([p, cls]) => {
    const chip = el("span", `gchip ${cls}` + (s.turn === p ? " now" : ""));
    chip.append(el("span", "gmark", g.kind === "tictactoe" ? (cls === "p0" ? "✕" : "◯") : ""), el("span", null, who(p)));
    if (s.scores) chip.append(el("b", null, s.scores[p]));
    return chip;
  }));
  $("#game-status").textContent = result(s);
  $("#game-status").classList.toggle("yours", s.turn === S.me);
  $("#game-again").hidden = !!s.turn || !!runningGame(allGames(), g.kind, g.chat_id ?? null, g.id);
  $("#game-end").textContent = isSolo(g) ? "End game" : "Remove game";
  const board = $("#board");
  board.className = `board ${g.kind}` + (s.turn === S.me ? "" : " waiting");
  board.replaceChildren(...BOARDS[g.kind](s));
  const drop = `${g.id}:${s.last}`;
  if (g.kind === "connect4" && s.last != null && drop !== lastDrop) board.children[s.last].classList.add("last");
  lastDrop = drop;
}

const mark = (s, i) => (s.board[i] === null ? "" : s.board[i] === s.players[0] ? "p0" : "p1");
const BOARDS = {
  tictactoe: (s) => s.board.map((v, i) => {
    const b = el("button", `cell ${mark(s, i)}` + (s.line?.includes(i) ? " win" : ""), v === null ? "" : v === s.players[0] ? "✕" : "◯");
    b.setAttribute("aria-label", `Row ${Math.floor(i / 3) + 1}, column ${(i % 3) + 1}: ${v === null ? "empty" : who(v)}`);
    b.onclick = () => play(i);
    return b;
  }),
  connect4: (s) => s.board.map((v, i) => {
    const col = i % GAMES.connect4.cols;
    const b = el("button", `hole ${mark(s, i)}` + (s.line?.includes(i) ? " win" : ""));
    b.setAttribute("aria-label", `Column ${col + 1}`);
    b.onclick = () => play(col);
    return b;
  }),
  memory: (s) => s.cards.map((face, i) => {
    const up = s.taken[i] !== null || s.open.includes(i) || s.shown.includes(i);
    const b = el("button", "mcard" + (up ? " up" : "") + (s.taken[i] !== null ? ` got ${s.taken[i] === s.players[0] ? "p0" : "p1"}` : ""));
    b.setAttribute("aria-label", up ? (face.startsWith("e:") ? face.slice(2) : "Photo") : `Card ${i + 1}, face down`);
    if (up && face.startsWith("e:")) b.textContent = face.slice(2);
    if (up && face.startsWith("p:")) {
      const img = el("img");
      img.alt = "";
      fileUrl("photos", face.slice(2)).then((u) => u && (img.src = u));
      b.append(img);
    }
    b.onclick = () => play(i);
    return b;
  }),
};

function play(at) {
  const g = current(), next = g && GAMES[g.kind].move(g.state, S.me, at);
  if (next) apply(g, next);
}
// n counts every move (rematches too), so an older copy of the game is easy to spot.
async function apply(g, next) {
  g.state = { ...next, n: (g.state.n ?? 0) + 1 };
  g.turn = next.turn;
  changed();
  if (isSolo(g)) {
    const cards = seenOf(g.id);
    for (const i of [...(next.open ?? []), ...(next.shown ?? [])]) cards.set(i, next.cards[i]); // what the phone saw
    return phoneMoves(g);
  }
  if (!(await save(sb.from("games").update({ state: g.state }).eq("id", g.id)))) loadGames(); // didn't go through: back to the real board
}
function phoneMoves(g) {
  clearTimeout(thinking.get(g.id));
  if (g.state.turn !== PHONE) return;
  thinking.set(g.id, setTimeout(() => {
    thinking.delete(g.id);
    const s = g.state, cards = seenOf(g.id);
    apply(g, GAMES[g.kind].move(s, PHONE, GAMES[g.kind].computer(s, PHONE, Math.random, cards)));
  }, g.kind === "memory" ? 900 : 450));
}

// Rematch: the other player starts. Memory match gets a fresh shuffle.
$("#game-again").onclick = () => {
  const g = current();
  if (!g || g.state.turn) return;
  if (runningGame(allGames(), g.kind, g.chat_id ?? null, g.id)) return toast("Finish the running game of this kind first.");
  const [a, b] = g.state.players;
  seen.delete(g.id);
  apply(g, fresh(g.kind, [b, a], g.chat_id ?? null));
};
$("#game-end").onclick = async () => {
  const g = current();
  if (!g || !confirm(isSolo(g) ? "End this game?" : "Remove this game for both of you?")) return;
  clearTimeout(thinking.get(g.id));
  thinking.delete(g.id);
  if (isSolo(g)) { delete solo[g.id]; seen.delete(g.id); }
  else if (!(await save(sb.from("games").delete().eq("id", g.id)))) return;
  S.games = S.games.filter((x) => x.id !== g.id);
  history.back();
};
$("#game-back").onclick = () => history.back();

// Live updates: the row arrives with the change, so nothing is fetched again.
export function gameChanged(p) {
  if (p.eventType === "DELETE") S.games = S.games.filter((g) => g.id !== p.old.id);
  else {
    const mine = S.games.find((g) => g.id === p.new.id);
    if (mine && (p.new.state.n ?? 0) < (mine.state.n ?? 0)) return; // an echo of an older move of yours
    S.games = [p.new, ...S.games.filter((g) => g.id !== p.new.id)];
  }
  changed();
}
