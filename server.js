const express = require("express");
const http = require("http");
const WebSocket = require("ws");
const path = require("path");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });
const PORT = process.env.PORT || 3000;
const ROOM_PIN = process.env.ROOM_PIN || "2468";

app.use(express.static(path.join(__dirname, "public")));
app.get("/", (_, res) => res.redirect("/host.html"));
app.get("/health", (_, res) => res.json({ ok: true, app: "svoyachok" }));

const categories = [
  { name: "МЕМЫ", questions: [
    ["Как называется мем с собакой, которая сидит в горящей комнате?", "This is fine"],
    ["Как зовут зелёную лягушку — символ интернет-мемов?", "Пепе (Pepe the Frog)"],
    ["Какой мем сопровождается фразой «Ight, Imma head out»?", "Губка Боб, выходящий из комнаты"],
    ["Что обычно означает «POV» в подписи к ролику?", "Point of View — точка зрения"],
    ["Как называется мем с человеком, который отворачивается от одной девушки к другой?", "Distracted Boyfriend"]
  ]},
  { name: "КИНО", questions: [
    ["Как зовут волшебника, который учился в Хогвартсе?", "Гарри Поттер"],
    ["Какой предмет помогает Доку Брауну путешествовать во времени?", "Машина времени DeLorean"],
    ["Как называется вымышленная страна Чёрной пантеры?", "Ваканда"],
    ["Как зовут ковбоя из «Истории игрушек»?", "Вуди"],
    ["Какой фильм начинается с ограбления казино и команды Дэнни?", "«Одиннадцать друзей Оушена»"]
  ]},
  { name: "ИГРЫ", questions: [
    ["Из какого материала в Minecraft делают факел?", "Палка и уголь или древесный уголь"],
    ["Как зовут главного героя GTA: San Andreas?", "Карл «Си-Джей» Джонсон"],
    ["Сколько игроков в одной команде CS2 одновременно начинают раунд?", "Пять"],
    ["Как называется измерение с Эндер-драконом?", "Край (The End)"],
    ["Какой персонаж Nintendo носит красную кепку и усы?", "Марио"]
  ]},
  { name: "МУЗЫКА", questions: [
    ["Сколько струн обычно у стандартной гитары?", "Шесть"],
    ["Как называется человек, который руководит оркестром?", "Дирижёр"],
    ["Какой музыкальный инструмент имеет клавиши, молоточки и струны?", "Фортепиано / пианино"],
    ["Как называется повторяющаяся часть песни между куплетами?", "Припев"],
    ["Какой британский коллектив выпустил альбом «Abbey Road»?", "The Beatles"]
  ]},
  { name: "ИНТЕРНЕТ", questions: [
    ["Как называется платформа, на которой проходит эта трансляция?", "Twitch"],
    ["Что означает сокращение URL?", "Uniform Resource Locator"],
    ["Как называется формат коротких вертикальных видео YouTube?", "Shorts"],
    ["Как зовут создателя Linux?", "Линус Торвальдс"],
    ["Как называется интернет-энциклопедия, которую редактируют добровольцы?", "Википедия"]
  ]},
  { name: "ЧТО ЗА ХРЕНЬ?", questions: [
    ["Как называется боязнь числа 13?", "Трискайдекафобия"],
    ["У какого животного три сердца?", "У осьминога"],
    ["Какой газ придаёт голосу более низкое звучание, чем гелий?", "Нетипичный эффект: гексафторид серы (SF₆)"],
    ["Как называется самая маленькая кость человеческого тела?", "Стремечко"],
    ["Какое животное не умеет прыгать?", "Слон"]
  ]}
];

const players = [
  { id: 1, name: "ИГРОК 1", score: 0, connected: false },
  { id: 2, name: "ИГРОК 2", score: 0, connected: false },
  { id: 3, name: "ИГРОК 3", score: 0, connected: false }
];

let state = {
  categories, players, activeQuestion: null, questionOpen: false,
  answerShown: false, buzzedBy: null, buzzLocked: false,
  status: "Ожидание начала игры", round: 1, updatedAt: Date.now()
};
const clients = new Map();

function publicState() {
  return JSON.parse(JSON.stringify(state));
}
function broadcast() {
  state.updatedAt = Date.now();
  const msg = JSON.stringify({ type: "state", state: publicState() });
  for (const ws of wss.clients) if (ws.readyState === WebSocket.OPEN) ws.send(msg);
}
function send(ws, obj) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}
function playerFor(id) { return state.players.find(p => p.id === Number(id)); }

wss.on("connection", (ws) => {
  clients.set(ws, { role: null, playerId: null });
  send(ws, { type: "hello", state: publicState() });

  ws.on("message", raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    const client = clients.get(ws) || {};
    if (msg.type === "join") {
      if (String(msg.pin || "") !== ROOM_PIN) return send(ws, { type: "error", message: "Неверный PIN комнаты" });
      if (msg.role === "host") {
        client.role = "host";
        send(ws, { type: "joined", role: "host" });
      } else if (msg.role === "player") {
        const p = playerFor(msg.playerId);
        if (!p) return send(ws, { type: "error", message: "Неизвестный игрок" });
        client.role = "player"; client.playerId = p.id;
        p.connected = true;
        if (msg.name && String(msg.name).trim()) p.name = String(msg.name).trim().slice(0, 24);
        send(ws, { type: "joined", role: "player", playerId: p.id });
        broadcast();
      } else if (msg.role === "board") {
        client.role = "board";
        send(ws, { type: "joined", role: "board" });
      }
      clients.set(ws, client);
      broadcast();
      return;
    }
    if (client.role === "player" && msg.type === "buzz") {
      if (!state.questionOpen || state.buzzLocked || state.buzzedBy) return;
      state.buzzedBy = client.playerId;
      state.buzzLocked = true;
      state.status = `${playerFor(client.playerId).name} нажал первым!`;
      broadcast();
      return;
    }
    if (client.role !== "host") return;
    if (msg.type === "openQuestion") {
      const cat = state.categories[msg.category];
      const q = cat && cat.questions[msg.question];
      if (!q) return;
      state.activeQuestion = { category: msg.category, question: msg.question, points: (msg.question + 1) * 100, text: q[0], answer: q[1] };
      state.questionOpen = true; state.answerShown = false; state.buzzedBy = null; state.buzzLocked = false;
      state.status = "Вопрос открыт — жмите кнопку!";
    } else if (msg.type === "showAnswer") {
      if (!state.activeQuestion) return;
      state.answerShown = true; state.questionOpen = false;
      state.status = "Правильный ответ";
    } else if (msg.type === "closeQuestion") {
      state.questionOpen = false; state.buzzLocked = true;
      state.status = "Вопрос закрыт";
    } else if (msg.type === "score") {
      const p = playerFor(msg.playerId);
      if (p) p.score = Math.max(0, p.score + Number(msg.delta || 0));
    } else if (msg.type === "rename") {
      const p = playerFor(msg.playerId);
      if (p && msg.name) p.name = String(msg.name).trim().slice(0, 24) || p.name;
    } else if (msg.type === "resetBuzz") {
      state.buzzedBy = null; state.buzzLocked = false; state.questionOpen = true;
      state.status = "Повторная попытка — жмите!";
    } else if (msg.type === "resetGame") {
      state.players.forEach(p => p.score = 0);
      state.activeQuestion = null; state.questionOpen = false; state.answerShown = false;
      state.buzzedBy = null; state.buzzLocked = false; state.status = "Новая игра";
    } else if (msg.type === "clearQuestion") {
      state.activeQuestion = null; state.questionOpen = false; state.answerShown = false;
      state.buzzedBy = null; state.buzzLocked = false; state.status = "Выберите следующий вопрос";
    } else return;
    broadcast();
  });
  ws.on("close", () => {
    const client = clients.get(ws);
    if (client?.role === "player") {
      const p = playerFor(client.playerId);
      if (p) p.connected = false;
      broadcast();
    }
    clients.delete(ws);
  });
});

server.listen(PORT, () => console.log(`СВОЯЧОК listening on ${PORT}`));