"use strict";

(() => {
  const HOME = -1;
  const CIRCUIT = 68;
  const TRACK_LENGTH = 63;
  const FINISH = TRACK_LENGTH + 8;
  const speed = document.querySelector("#speed");
  const history = document.querySelector("#history");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let pendingAction;
  let travel;
  // El orden sigue las cuatro salidas del tablero en sentido horario.
  const players = ["red", "yellow", "blue", "green"];
  const corners = { red: [11, 0], yellow: [0, 0], blue: [0, 11], green: [11, 11] };
  const start = { red: 39, yellow: 56, blue: 5, green: 22 };
  const names = { red: "Rojo", yellow: "Amarillo", blue: "Azul", green: "Verde" };
  const defaults = { red: "human", yellow: "off", blue: "cpu", green: "off" };

  const board = document.querySelector("#board");
  const rollButton = document.querySelector("#roll");
  const resetButton = document.querySelector("#reset");
  const replayButton = document.querySelector("#replay");
  const mobileChoices = document.querySelector("#mobile-choices");
  const setupForm = document.querySelector("#player-setup");
  const setupNotice = document.querySelector("#setup-notice");
  const testPanel = document.querySelector("#test-panel");
  const test = testPanel ? window.parchisTest : null;
  const cells = new Map();
  const tokens = {};
  const houses = {};
  const safe = new Set();

  let game;
  let timer;
  let modes = { ...defaults };

  function isHuman(player = game.turn) {
    return modes[player] === "human";
  }

  // 0: salida; 63: entrada; 64–70: pasillo propio; 71: meta.
  function square(player, progress) {
    if (progress <= TRACK_LENGTH) {
      return (start[player] + progress) % CIRCUIT;
    }
    return `${player}-${progress}`;
  }

  function place(element, row, col, span = 1) {
    element.style.setProperty("--row", row + 1);
    element.style.setProperty("--col", col + 1);
    element.style.setProperty("--rows", span);
    element.style.setProperty("--cols", span);
  }

  function slots(parent, count, className) {
    for (let index = 0; index < count; index += 1) {
      const slot = document.createElement("div");
      slot.className = className;
      parent.append(slot);
    }
    return parent.children;
  }

  function addCell(key, row, col, kind, label, title) {
    const cell = document.createElement("div");
    cell.className = `cell ${kind}`;
    cell.title = title;
    cell.innerHTML = '<span class="cell-number" aria-hidden="true"></span>';
    cell.firstChild.textContent = label;
    const pieces = document.createElement("div");
    pieces.className = "pieces";
    cell.append(pieces);
    cells.set(key, pieces);
    place(cell, row, col);
    board.append(cell);
  }

  // Giramos un tramo de 17 casillas cuatro veces para dibujar la vuelta.
  function drawBoard() {
    const quarter = [[0, 9], [0, 10]];
    for (let row = 1; row <= 7; row += 1) quarter.push([row, 10]);
    for (let col = 11; col <= 18; col += 1) quarter.push([8, col]);

    let section = quarter;
    for (let side = 0; side < 4; side += 1) {
      section.forEach(([row, col], offset) => {
        const index = side * quarter.length + offset;
        const color = players.find((player) => start[player] === index);
        const isSafe = color || [0, 5, 12].includes(offset);
        if (isSafe) safe.add(index);
        const kind = color ? `safe start ${color}` : isSafe ? "safe" : "";
        const title = color ? `Salida ${names[color]} · segura` :
          `Casilla ${index + 1}${isSafe ? " · segura" : ""}`;
        addCell(index, row, col, kind, index + 1, title);
      });
      section = section.map(([row, col]) => [col, 18 - row]);
    }

    const lanePoint = {
      blue: (step) => [step, 9],
      green: (step) => [9, 18 - step],
      red: (step) => [18 - step, 9],
      yellow: (step) => [9, step]
    };
    players.forEach((player) => {
      for (let step = 1; step <= 7; step += 1) {
        const [row, col] = lanePoint[player](step);
        addCell(square(player, TRACK_LENGTH + step), row, col, `lane ${player}`,
          8 - step, `Pasillo ${names[player]} · faltan ${8 - step} pasos`);
      }
    });

    const center = document.createElement("div");
    center.className = "center";
    board.append(center);

    players.forEach((player) => {
      const [row, col] = corners[player];
      const house = document.createElement("div");
      house.className = `house ${player}`;
      house.innerHTML = '<div class="house-inner"><span class="house-label">Casa</span><div class="house-slots"></div><span class="house-label"></span></div>';
      house.querySelector(".house-label:last-child").textContent = names[player];
      houses[player] = house;
      place(house, row, col, 8);
      board.append(house);
      const homeSlots = slots(house.querySelector(".house-slots"), 4, "house-slot");

      const goal = document.createElement("div");
      goal.className = `goal ${player}`;
      goal.setAttribute("aria-label", `Meta · ${names[player]}`);
      goal.innerHTML = '<div class="goal-slots"></div>';
      center.append(goal);
      const goalSlots = slots(goal.querySelector(".goal-slots"), 4, "goal-slot");

      tokens[player] = Array.from({ length: 4 }, (_, index) => {
        const button = document.createElement("button");
        button.className = `piece ${player}`;
        button.type = "button";
        button.textContent = index + 1;
        button.addEventListener("click", () => {
          if (game.turn === player && isHuman() && game.phase === "choose") {
            playMove(game.moves.find((move) => move.index === index));
          }
        });
        preview(button, () => !button.disabled && game.moves.find((move) => move.index === index));
        return { button, home: homeSlots[index], goal: goalSlots[index] };
      });
    });
  }

  // Casa y meta quedan fuera de la ocupación. Los pasillos son exclusivos.
  function occupancy(position) {
    const result = new Map();
    players.forEach((player) => {
      (position[player] || []).forEach((progress, index) => {
        if (progress === HOME || progress === FINISH) return;
        const key = square(player, progress);
        if (!result.has(key)) result.set(key, []);
        result.get(key).push({ player, index });
      });
    });
    return result;
  }

  function validMoves(position, player, value, blocked, bonus = false) {
    const steps = !bonus && value === 6 && !position[player].includes(HOME) ? 7 : value;
    const occupied = occupancy(position);
    const moves = [];

    position[player].forEach((from, index) => {
      const exiting = from === HOME;
      const to = exiting ? 0 : from + steps;
      if (from === FINISH) return;
      if (exiting && (value !== 5 || bonus)) {
        blocked?.add("home");
        return;
      }
      if (to > FINISH) {
        blocked?.add("overshoot");
        return;
      }

      // Se revisan todas las casillas intermedias, también en saltos de 20.
      for (let progress = exiting ? 0 : from + 1; progress <= to; progress += 1) {
        const key = square(player, progress);
        const pieces = occupied.get(key) || [];
        if (pieces.length === 2 && pieces[0].player === pieces[1].player) {
          blocked?.add("barrier");
          return;
        }
      }

      const key = square(player, to);
      const destination = occupied.get(key) || [];
      if (destination.length >= 2) {
        blocked?.add("full");
        return;
      }
      const victim = (exiting || !safe.has(key)) && destination.find((piece) => piece.player !== player);
      moves.push({ index, from, to, victim });
    });

    if (!bonus && value === 5) {
      const exits = moves.filter((move) => move.from === HOME);
      if (exits.length) return exits;
    }
    if (!bonus && value === 6) {
      const opening = moves.filter((move) => {
        const origin = occupied.get(square(player, move.from)) || [];
        return origin.length === 2 && origin.every((piece) => piece.player === player);
      });
      if (opening.length) return opening;
    }
    return moves;
  }

  function applyMove(position, player, move) {
    position[player][move.index] = move.to;
    if (move.victim) position[move.victim.player][move.victim.index] = HOME;
  }

  function aiPriority(move) {
    if (move.victim) return 3;
    if (move.from === HOME) return 2;
    if (move.to === FINISH) return 1;
    return 0;
  }

  function isExposed(move) {
    const player = game.turn;
    const position = Object.fromEntries(game.active.map((color) => [color, [...game.position[color]]]));
    applyMove(position, player, move);
    // Comprueba qué rivales podrían capturar la ficha con una tirada.
    return game.active.some((rival) => {
      if (rival === player) return false;
      for (let die = 1; die <= 6; die += 1) {
        if (validMoves(position, rival, die).some((reply) =>
          reply.victim?.player === player && reply.victim.index === move.index)) return true;
      }
      return false;
    });
  }

  function chooseAIMove() {
    return game.moves
      .map((move) => {
        const priority = aiPriority(move);
        return { move, priority, exposed: priority === 0 && isExposed(move) };
      })
      .sort((a, b) => b.priority - a.priority || Number(a.exposed) - Number(b.exposed) || b.move.to - a.move.to)[0].move;
  }

  // Describe el resultado antes de que la persona elija su ficha.
  function describeMove(move) {
    if (move.to === FINISH) return "Entrar en meta";
    if (move.from === HOME) return move.victim ? "Salir y capturar a " + names[move.victim.player] : "Salir de casa";
    if (move.to > TRACK_LENGTH) return `Pasillo · a ${FINISH - move.to} de meta`;
    const key = square(game.turn, move.to);
    if (move.victim) return `Capturar a ${names[move.victim.player]} en ${key + 1}`;
    return `Casilla ${key + 1}${safe.has(key) ? " · seguro" : ""}`;
  }

  function showDestination(move) {
    board.querySelector(".destination")?.classList.remove("destination");
    if (!move || game.phase !== "choose" || !game.moves.includes(move)) return;
    const target = move.to === FINISH ? tokens[game.turn][move.index].goal :
      cells.get(square(game.turn, move.to)).parentElement;
    target.classList.add("destination");
  }

  const previews = new WeakMap();
  function preview(button, currentMove) {
    previews.set(button, currentMove);
    for (const event of ["pointerenter", "focus"]) {
      button.addEventListener(event, () => showDestination(currentMove()));
    }
    button.addEventListener("pointerleave", () => {
      if (document.activeElement !== button) {
        showDestination(previews.get(document.activeElement)?.());
      }
    });
    button.addEventListener("blur", () => {
      if (!button.matches(":hover")) showDestination(null);
    });
  }

  function record(message) {
    const entry = document.createElement("li");
    entry.textContent = message;
    history.prepend(entry);
    if (history.children.length > 20) history.lastElementChild.remove();
  }

  function render() {
    showDestination(null);
    const finished = game.phase === "finished";
    const turnText = `Turno ${names[game.turn].toLowerCase()}${isHuman() ? "" : " · Ordenador"}`;
    document.querySelector("#turn").textContent = finished ? "Partida terminada" : turnText;
    document.querySelector("#turn-dot").className = `dot ${game.turn}`;
    document.querySelector("#die").textContent = game.lastRoll?.value ?? "–";
    document.querySelector("#last-roll").textContent = game.lastRoll
      ? `${names[game.lastRoll.player]} · Dado: ${game.lastRoll.value}`
      : "Aún sin tiradas";
    document.querySelector("#message").textContent = game.message;
    document.querySelector("#die").dataset.value = game.lastRoll?.value ?? "";
    rollButton.disabled = !isHuman() || game.phase !== "roll";
    replayButton.hidden = !finished;

    // En pantallas estrechas, las fichas también se eligen con botones grandes.
    const selecting = isHuman() && game.phase === "choose";
    rollButton.hidden = finished || selecting;
    rollButton.textContent = isHuman() ? "Tirar dado" : "El ordenador está jugando…";
    mobileChoices.hidden = !selecting;
    mobileChoices.replaceChildren();
    if (selecting) {
      game.moves.forEach((move) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = `Ficha ${move.index + 1} · ${describeMove(move)}`;
        button.addEventListener("click", () => playMove(move));
        if (game.moves.length === 1) button.textContent = "Mover automáticamente · " + button.textContent;
        preview(button, () => move);
        mobileChoices.append(button);
      });
    }

    for (const player of players) {
      const active = game.active.includes(player);
      document.querySelector(`#score-${player}`).classList.toggle("current-player", !finished && player === game.turn);
      houses[player].toggleAttribute("data-inactive", !active);
      document.querySelector(`#score-${player}`).hidden = !active;
      document.querySelector(`#kind-${player}`).textContent = isHuman(player) ? "Persona" : "Ordenador";
      const counts = { home: 0, track: 0, goal: 0 };
      game.position[player].forEach((progress, index) => {
        const token = tokens[player][index];
        let category = "track";
        let target;
        if (progress === HOME) {
          category = "home";
          target = token.home;
        } else if (progress === FINISH) {
          category = "goal";
          target = token.goal;
        } else {
          target = cells.get(square(player, progress));
        }
        counts[category] += 1;
        // Conserva los nodos y el foco mientras la ficha permanezca en su sitio.
        if (token.button.parentElement !== target) target.append(token.button);
        token.button.hidden = !active;
        token.button.disabled = player !== game.turn || !selecting ||
          !game.moves.some((move) => move.index === index);
        const option = !token.button.disabled && game.moves.find((move) => move.index === index);
        token.button.title = option ? describeMove(option) : "";
        const color = names[player].toLowerCase();
        const location = category === "home" ? "en casa" : category === "goal" ? "en la meta" :
          progress <= TRACK_LENGTH ? `en la casilla ${square(player, progress) + 1}` :
            `en el pasillo, a ${FINISH - progress} pasos de la meta`;
        token.button.setAttribute("aria-label", `Ficha ${index + 1} de ${color} ${location}${option ? ". " + describeMove(option) : ""}`);
      });
      for (const [category, count] of Object.entries(counts)) {
        document.querySelector(`#${player}-${category}`).textContent = count;
      }
    }
  }

  // Solo hay una acción automática pendiente. Reiniciar invalida esa acción.
  function later(action) {
    clearTimeout(timer);
    pendingAction = action;
    timer = setTimeout(() => {
      pendingAction = null;
      action();
    }, Number(speed.value));
  }

  function focusRoll() {
    if (!rollButton.disabled && [document.body, rollButton].includes(document.activeElement)) {
      rollButton.focus({ preventScroll: true });
    }
  }

  function waitForRoll() {
    game.phase = "roll";
    game.moves = [];
    game.bonus = false;
    render();
    if (!isHuman()) later(rollDie);
    else focusRoll();
  }

  function passTurn(message) {
    const next = (game.active.indexOf(game.turn) + 1) % game.active.length;
    game.turn = game.active[next];
    game.sixes = 0;
    game.lastMoved = null;
    game.message = `${message} Turno ${names[game.turn].toLowerCase()}.`;
    waitForRoll();
  }

  function offerMoves(moves, message, bonus = false) {
    game.phase = "choose";
    game.bonus = bonus;
    game.moves = moves;
    game.message = message;
    if (!isHuman() && !bonus) {
      // El ordenador ya esperó antes de tirar. Ejecuta ahora la jugada normal.
      playMove(chooseAIMove());
      return;
    }
    render();
    if (!isHuman()) later(() => playMove(chooseAIMove()));
    else mobileChoices.firstElementChild.focus({ preventScroll: true });
  }

  function explainNoMoves(value, blocked) {
    const reasons = ["No hay movimientos válidos."];
    if (blocked.has("home")) reasons.push("Hace falta un 5 para salir de casa.");
    if (blocked.has("overshoot")) reasons.push("La tirada se pasa de la meta.");
    if (blocked.has("barrier")) reasons.push("Una barrera impide el paso.");
    if (blocked.has("full")) reasons.push("La llegada ya tiene dos fichas.");
    return reasons.join(" ");
  }

  function rollDie() {
    if (game.phase !== "roll") return;
    // La página principal carece de panel de pruebas y siempre usa Math.random.
    const value = test ? test.nextRoll() : Math.floor(Math.random() * 6) + 1;
    game.lastRoll = { player: game.turn, value };
    game.sixes = value === 6 ? game.sixes + 1 : 0;
    const seven = value === 6 && !game.position[game.turn].includes(HOME);
    const subject = `${names[game.turn]} sacó un ${value}${seven ? " (cuenta como 7)" : ""}.`;
    if (!reducedMotion.matches) document.querySelector("#die").animate(
      [{ transform: "rotate(-18deg) scale(.9)" }, { transform: "rotate(12deg)" }, { transform: "none" }],
      { duration: 230 }
    );

    if (game.sixes === 3) {
      const index = game.lastMoved;
      let penalty = "La ficha está protegida en el pasillo o en la meta.";
      if (index !== null && game.position[game.turn][index] <= TRACK_LENGTH) {
        game.position[game.turn][index] = HOME;
        penalty = `La ficha ${index + 1} vuelve a casa.`;
      }
      const message = `${names[game.turn]}: tercer 6 consecutivo. ${penalty}`;
      record(message);
      passTurn(message);
      return;
    }

    const blocked = new Set();
    const moves = validMoves(game.position, game.turn, value, blocked);
    if (moves.length === 0) {
      const message = `${subject} ${explainNoMoves(value, blocked)}`;
      record(message);
      passTurn(message);
      return;
    }
    offerMoves(moves, `${subject} Elige un movimiento o pulsa una ficha resaltada.`);
  }

  function finishMove(message) {
    // Un 6 conserva la nueva tirada aunque antes haya una bonificación.
    if (game.lastRoll.value === 6) {
      game.message = `${message} ${isHuman() ? "Vuelve a tirar." : `${names[game.turn]} vuelve a tirar.`}`;
      waitForRoll();
    } else {
      passTurn(message);
    }
  }

  // La ficha visual recorre los centros de todas las casillas antes de confirmar la jugada.
  async function slide(player, move) {
    const token = tokens[player][move.index];
    const rect = token.button.getBoundingClientRect();
    const base = board.getBoundingClientRect();
    const originX = base.left + board.clientLeft + rect.width / 2;
    const originY = base.top + board.clientTop + rect.height / 2;
    const frame = (r) => ({
      transform: `translate(${r.left + r.width / 2 - originX}px, ${r.top + r.height / 2 - originY}px)`
    });
    const path = [frame(rect)];
    for (let step = move.from + 1; step <= move.to; step++) {
      const slot = step === FINISH ? token.goal : cells.get(square(player, step));
      path.push(frame(slot.getBoundingClientRect()));
    }
    const ghost = token.button.cloneNode(true);
    ghost.disabled = true;
    ghost.setAttribute("aria-hidden", "true");
    ghost.classList.add("traveller");
    ghost.style.width = rect.width + "px";
    ghost.style.height = rect.height + "px";
    board.append(ghost);
    token.button.classList.add("travelling");
    const animation = ghost.animate(path, { duration: Math.min(1150, (path.length - 1) * 100), fill: "both" });
    travel = animation;
    try {
      await animation.finished;
    } catch (error) {
      if (error.name !== "AbortError") throw error;
    } finally {
      ghost.remove();
      token.button.classList.remove("travelling");
      if (travel === animation) travel = null;
    }
  }

  async function playMove(move) {
    if (game.phase !== "choose" || !game.moves.includes(move)) return;
    const session = game;
    const player = game.turn;
    const human = isHuman(player);
    const steps = move.to - move.from;
    const lead = game.bonus
      ? `${names[player]} usó los ${game.bonus} pasos y`
      : `${names[player]} sacó un ${game.lastRoll.value} y`;
    const piece = `la ficha ${move.index + 1}`;
    game.phase = "moving";
    game.message = `${names[player]} mueve ${piece}.`;
    render();
    if (!reducedMotion.matches) await slide(player, move);
    if (game !== session) return;
    game.lastMoved = move.index;
    applyMove(game.position, player, move);

    if (!reducedMotion.matches && (move.victim || move.to === FINISH)) {
      render();
      const effect = move.victim ? tokens[move.victim.player][move.victim.index] : tokens[player][move.index];
      effect.button.animate([{transform:"scale(.6)", opacity:.4}, {transform:"scale(1.2)"}, {transform:"none", opacity:1}], {duration:280});
    }
    if (game.position[player].every((progress) => progress === FINISH)) {
      game.phase = "finished";
      game.moves = [];
      game.message = `¡Ganó ${names[player]}${human ? "" : " (ordenador)"}! Sus cuatro fichas llegaron a la meta.`;
      record(`${lead} llevó ${piece} a la meta. ${game.message}`);
      render();
      if (human || document.activeElement === document.body) {
        replayButton.focus({ preventScroll: true });
      }
      return;
    }

    const action = move.from === HOME ? `sacó ${piece} de casa` :
      move.to === FINISH ? `llevó ${piece} a la meta` :
        `avanzó ${steps} pasos con ${piece}`;
    let message = `${lead} ${action}.`;
    if (move.victim) message += ` Capturó a ${names[move.victim.player]}.`;
    const reward = move.victim ? 20 : move.to === FINISH ? 10 : 0;
    if (reward) {
      const bonusMoves = validMoves(game.position, player, reward, undefined, true);
      if (bonusMoves.length) {
        message += ` Bonificación de ${reward} pasos.`;
        record(message);
        offerMoves(bonusMoves, message, reward);
        return;
      }
      message += ` No se pueden usar los ${reward} pasos de bonificación.`;
    }
    record(message);
    finishMove(message);
  }

  function newGame() {
    clearTimeout(timer);
    pendingAction = null;
    travel?.cancel();
    history.replaceChildren();
    const active = players.filter((player) => modes[player] !== "off");
    const summary = document.querySelector("#active-summary");
    if (summary) {
      const people = active.filter((color) => isHuman(color)).length;
      summary.textContent = `${people} ${people === 1 ? "persona" : "personas"} · ${active.length - people} IA`;
    }
    const setup = test?.reset();
    const position = Object.fromEntries(players.map((player) =>
      [player, setup?.position?.[player] ?? Array(4).fill(HOME)]));
    game = {
      active,
      position,
      turn: active.includes(setup?.turn) ? setup.turn : active[0],
      phase: "roll",
      sixes: 0,
      lastRoll: null,
      lastMoved: null,
      moves: [],
      bonus: false,
      message: setup?.message ?? (isHuman(active[0]) ? "Tira el dado. Con un 5 puedes sacar una ficha de casa." : `${names[active[0]]} tirará automáticamente.`)
    };
    waitForRoll();
  }

  function applySetup(event) {
    event.preventDefault();
    const selection = Object.fromEntries(players.map((color) =>
      [color, document.querySelector(`#mode-${color}`).value]));
    if (players.filter((color) => selection[color] !== "off").length < 2) {
      const configuration = document.querySelector("#configuration");
      if (configuration) configuration.open = true;
      setupNotice.textContent = "Selecciona al menos dos participantes.";
      setupNotice.hidden = false;
      return;
    }
    setupNotice.hidden = true;
    modes = selection;
    const configuration = document.querySelector("#configuration");
    if (configuration) configuration.open = false;
    newGame();
  }

  drawBoard();
  setupForm.addEventListener("submit", applySetup);
  setupForm.addEventListener("change", () => {
    const changed = players.some((color) => document.querySelector(`#mode-${color}`).value !== modes[color]);
    setupNotice.textContent = "Pulsa Empezar partida para aplicar esta selección.";
    setupNotice.hidden = !changed;
  });
  speed.addEventListener("change", () => { if (pendingAction) later(pendingAction); });
  rollButton.addEventListener("click", () => {
    const configuration = document.querySelector("#configuration");
    if (configuration) configuration.open = false;
    rollDie();
  });
  // Los accesos rápidos aplican la combinación y empiezan desde casa.
  setupForm.querySelectorAll("[data-players]").forEach((button) => {
    button.addEventListener("click", () => {
      const selection = button.dataset.players.split(",");
      players.forEach((color, index) => {
        document.querySelector(`#mode-${color}`).value = selection[index];
      });
      setupForm.requestSubmit();
    });
  });
  resetButton.addEventListener("click", () => setupForm.requestSubmit());
  replayButton.addEventListener("click", () => {
    newGame();
    focusRoll();
  });
  testPanel?.addEventListener("change", newGame);
  newGame();
})();
