/**
 * server.js — Serveur Songho v2
 * Express + Socket.io
 * Déploiement recommandé : Render (Web Service, node server.js)
 */

const express  = require("express");
const http     = require("http");
const { Server } = require("socket.io");
const path     = require("path");
const { createGame, applyMove, getLegalMoves, cloneState } = require("./engine");

const app    = express();
const server = http.createServer(app);
const io     = new Server(server, {
  cors: { origin: "*", methods: ["GET","POST"] }
});

const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, "public")));
app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

/* ── Rooms ── */
// rooms[code] = { code, state, players: { north: socketId|null, south: socketId|null }, spectators: [] }

const rooms = new Map();

function generateCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code;
  do { code = Array.from({length:4}, () => chars[Math.floor(Math.random()*chars.length)]).join(""); }
  while (rooms.has(code));
  return code;
}

function publicState(room) {
  const s = room.state;
  const lm = s.status === "playing" ? getLegalMoves(s) : [];
  return {
    board:         s.board,
    scores:        s.scores,
    currentPlayer: s.currentPlayer,
    status:        s.status,
    winner:        s.winner,
    reason:        s.reason,
    moveNumber:    s.moveNumber,
    history:       s.history.slice(-50),   // 50 derniers coups max
    legalMoves:    lm,
    players:       {
      north: room.players.north ? "connected" : "waiting",
      south: room.players.south ? "connected" : "waiting"
    }
  };
}

function broadcastState(room, eventName = "state-update", extra = {}) {
  io.to(room.code).emit(eventName, { ...publicState(room), ...extra });
}

/* ── Socket.io handlers ── */
io.on("connection", socket => {
  let currentRoom = null;
  let myRole      = null;   // "north" | "south" | "spectator"

  /* ── create-room ── */
  socket.on("create-room", ({ role }) => {
    if (!["north","south"].includes(role)) {
      return socket.emit("error", { message: "Rôle invalide." });
    }
    const code  = generateCode();
    const room  = {
      code,
      state:   createGame("south"),
      players: { north: null, south: null },
      spectators: []
    };
    room.players[role] = socket.id;
    rooms.set(code, room);

    currentRoom = room;
    myRole      = role;
    socket.join(code);

    socket.emit("room-created", { code, role });
    broadcastState(room, "state-update");
    console.log(`[${code}] Salle créée par ${role} (${socket.id})`);
  });

  /* ── join-room ── */
  socket.on("join-room", ({ code, role }) => {
    const room = rooms.get(code?.toUpperCase());
    if (!room) {
      return socket.emit("error", { message: `Salle "${code}" introuvable.` });
    }
    if (role === "spectator") {
      room.spectators.push(socket.id);
      myRole = "spectator";
    } else if (["north","south"].includes(role)) {
      if (room.players[role] && room.players[role] !== socket.id) {
        // Slot taken — try as spectator
        room.spectators.push(socket.id);
        myRole = "spectator";
        socket.emit("role-assigned", { role: "spectator", message: `Rôle ${role} déjà pris. Vous rejoignez en spectateur.` });
      } else {
        room.players[role] = socket.id;
        myRole = role;
      }
    } else {
      // Auto-assign: take the free slot
      if (!room.players.south) { room.players.south = socket.id; myRole = "south"; }
      else if (!room.players.north) { room.players.north = socket.id; myRole = "north"; }
      else { room.spectators.push(socket.id); myRole = "spectator"; }
    }

    currentRoom = room;
    socket.join(code.toUpperCase());

    socket.emit("role-assigned", { role: myRole });
    broadcastState(room, "state-update");
    io.to(room.code).emit("player-joined", { role: myRole });
    console.log(`[${room.code}] ${myRole} (${socket.id}) a rejoint`);
  });

  /* ── play-move ── */
  socket.on("play-move", ({ pitIndex }) => {
    if (!currentRoom || myRole === "spectator") {
      return socket.emit("error", { message: "Action non autorisée." });
    }
    if (myRole !== currentRoom.state.currentPlayer) {
      return socket.emit("error", { message: "Ce n'est pas votre tour." });
    }
    if (currentRoom.state.status !== "playing") {
      return socket.emit("error", { message: "La partie est terminée." });
    }

    const result = applyMove(currentRoom.state, { player: myRole, pitIndex });
    if (!result.ok) {
      return socket.emit("error", { message: result.error });
    }

    currentRoom.state = result.state;

    const payload = {
      ...publicState(currentRoom),
      lastAction: result.action,
      lastMove: { player: myRole, pitIndex }
    };
    io.to(currentRoom.code).emit("state-update", payload);

    if (result.state.status === "ended") {
      io.to(currentRoom.code).emit("game-over", {
        winner: result.state.winner,
        reason: result.state.reason,
        scores: result.state.scores
      });
    }
    console.log(`[${currentRoom.code}] Coup: ${myRole} S${pitIndex} → scores N${currentRoom.state.scores.north}/S${currentRoom.state.scores.south}`);
  });

  /* ── new-game ── */
  socket.on("new-game", () => {
    if (!currentRoom) return;
    // Only allow if both players are present or game already ended
    currentRoom.state = createGame("south");
    broadcastState(currentRoom, "state-update");
    io.to(currentRoom.code).emit("game-reset");
    console.log(`[${currentRoom.code}] Nouvelle partie`);
  });

  /* ── chat ── */
  socket.on("chat-msg", ({ text }) => {
    if (!currentRoom || !text || text.length > 120) return;
    const safe = text.replace(/</g,"&lt;").replace(/>/g,"&gt;");
    io.to(currentRoom.code).emit("chat-msg", {
      role: myRole,
      text: safe,
      ts:   Date.now()
    });
  });

  /* ── disconnect ── */
  socket.on("disconnect", () => {
    if (!currentRoom) return;
    const room = currentRoom;
    if (room.players.north === socket.id) room.players.north = null;
    if (room.players.south === socket.id) room.players.south = null;
    room.spectators = room.spectators.filter(id => id !== socket.id);

    io.to(room.code).emit("player-disconnected", { role: myRole });
    broadcastState(room, "state-update");
    console.log(`[${room.code}] ${myRole} (${socket.id}) déconnecté`);

    // Clean empty rooms after 10 min
    const allGone = !room.players.north && !room.players.south && room.spectators.length === 0;
    if (allGone) {
      setTimeout(() => {
        if (!rooms.get(room.code)?.players.north && !rooms.get(room.code)?.players.south) {
          rooms.delete(room.code);
          console.log(`[${room.code}] Salle supprimée.`);
        }
      }, 10 * 60 * 1000);
    }
  });
});

server.listen(PORT, () => {
  console.log(`Songho v2 → http://localhost:${PORT}`);
  console.log(`Salles actives: 0`);
});
