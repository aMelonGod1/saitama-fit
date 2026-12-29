/* ============================================================
   Saitama Fit — Mobile UI Controller + Tauri v2 Bridge
   Zero-build-step ES6 with seamless localStorage browser fallback
   ============================================================ */

(function () {
  "use strict";

  const RING_CIRCUMFERENCE = 2 * Math.PI * 26; // r = 26 -> 163.3628
  const STORAGE_KEY = "saitama_fit_state_v1";

  const DIFFICULTY_TIERS = [
    { id: "beginner",       label: "Beginner",       pct: "25%",  scale: 0.25, desc: "25 push-ups · 25 sit-ups · 25 squats · 2.5 km" },
    { id: "class_c",        label: "Class C",        pct: "50%",  scale: 0.50, desc: "50 push-ups · 50 sit-ups · 50 squats · 5 km" },
    { id: "class_b",        label: "Class B",        pct: "75%",  scale: 0.75, desc: "75 push-ups · 75 sit-ups · 75 squats · 7.5 km" },
    { id: "saitama",        label: "Saitama",        pct: "100%", scale: 1.00, desc: "100 push-ups · 100 sit-ups · 100 squats · 10 km" },
    { id: "limiter_broken", label: "Limiter Broken", pct: "150%", scale: 1.50, desc: "150 push-ups · 150 sit-ups · 150 squats · 15 km" },
  ];

  const RANK_LADDER = [
    { name: "C-Class",   short: "C",  minDays: 0,   subtitle: "Rookie Hero · Start the daily grind" },
    { name: "B-Class",   short: "B",  minDays: 7,   subtitle: "Rising Contender · 7+ quests complete" },
    { name: "A-Class",   short: "A",  minDays: 30,  subtitle: "Elite Fighter · 30+ quests complete" },
    { name: "S-Class",   short: "S",  minDays: 100, subtitle: "Disaster-Level Strength · 100+ quests" },
    { name: "One Punch", short: "★",  minDays: 365, subtitle: "Limiter Shattered · 365+ quests" },
  ];

  let appState = null;
  let selectedHeatmapDate = null;
  let toastTimer = null;

  // ==================== Tauri v2 Bridge ====================
  function getTauriInvoke() {
    if (window.__TAURI__ && window.__TAURI__.core && typeof window.__TAURI__.core.invoke === "function") {
      return window.__TAURI__.core.invoke;
    }
    if (window.__TAURI_INTERNALS__ && typeof window.__TAURI_INTERNALS__.invoke === "function") {
      return window.__TAURI_INTERNALS__.invoke;
    }
    return null;
  }

  function isTauriRuntime() {
    return getTauriInvoke() !== null;
  }

  async function callBackend(cmd, args) {
    const invoke = getTauriInvoke();
    if (invoke) {
      return invoke(cmd, args || {});
    }
    return fallbackInvoke(cmd, args || {});
  }

  // ==================== LocalStorage Fallback (Browser Preview) ====================
  function localDateStr(dateObj) {
    const d = dateObj || new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function targetsForTier(tier) {
    const found = DIFFICULTY_TIERS.find((t) => t.id === tier) || DIFFICULTY_TIERS[3];
    return {
      pushups: Math.round(100 * found.scale),
      situps: Math.round(100 * found.scale),
      squats: Math.round(100 * found.scale),
      runKm: Math.round(10 * found.scale * 100) / 100,
    };
  }

  function heroRankForDays(days) {
    if (days >= 365) return "One Punch";
    if (days >= 100) return "S-Class";
    if (days >= 30) return "A-Class";
    if (days >= 7) return "B-Class";
    return "C-Class";
  }

  function emptyToday() {
    return {
      pushups: 0,
      situps: 0,
      squats: 0,
      runKm: 0.0,
      noAc: false,
      bananaBreakfast: false,
      threeMeals: false,
      completed: false,
    };
  }

  function loadFallbackRaw() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {
      // ignore parse errors
    }
    return {
      todayDate: localDateStr(),
      difficulty: "saitama",
      today: emptyToday(),
      history: [],
      bestStreak: 0,
    };
  }

  function saveFallbackRaw(data) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (_) {
      // ignore quota errors
    }
  }

  function computeFallbackState(raw) {
    const todayStr = localDateStr();
    if (raw.todayDate !== todayStr) {
      // Archive previous day into history if it had any activity
      const prev = raw.today || emptyToday();
      if (prev.pushups > 0 || prev.situps > 0 || prev.squats > 0 || prev.runKm > 0 || prev.completed) {
        const filtered = (raw.history || []).filter((h) => h.date !== raw.todayDate);
        filtered.push({
          date: raw.todayDate,
          pushups: prev.pushups,
          situps: prev.situps,
          squats: prev.squats,
          runKm: prev.runKm,
          completed: !!prev.completed,
        });
        filtered.sort((a, b) => a.date.localeCompare(b.date));
        raw.history = filtered.slice(-30);
      }
      raw.todayDate = todayStr;
      raw.today = emptyToday();
    }

    const targets = targetsForTier(raw.difficulty);
    const t = raw.today;
    t.completed =
      t.pushups >= targets.pushups &&
      t.situps >= targets.situps &&
      t.squats >= targets.squats &&
      t.runKm >= targets.runKm;

    const pastHistory = (raw.history || []).filter((h) => h.date !== todayStr);
    const allDays = [
      ...pastHistory,
      {
        date: todayStr,
        pushups: t.pushups,
        situps: t.situps,
        squats: t.squats,
        runKm: t.runKm,
        completed: t.completed,
      },
    ];

    const completedSet = new Set(allDays.filter((d) => d.completed).map((d) => d.date));
    let streak = 0;
    const cursor = new Date();
    if (!completedSet.has(todayStr)) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (completedSet.has(localDateStr(cursor))) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    const bestStreak = Math.max(raw.bestStreak || 0, streak);
    raw.bestStreak = bestStreak;

    const totalDaysCompleted = allDays.filter((d) => d.completed).length;
    const totalPushups = allDays.reduce((s, d) => s + (d.pushups || 0), 0);
    const totalSitups = allDays.reduce((s, d) => s + (d.situps || 0), 0);
    const totalSquats = allDays.reduce((s, d) => s + (d.squats || 0), 0);
    const totalRunKm = Math.round(allDays.reduce((s, d) => s + (d.runKm || 0), 0) * 100) / 100;
    const limiterPercent = Math.round((totalDaysCompleted / 1095) * 10000) / 100;

    saveFallbackRaw(raw);

    return {
      todayDate: todayStr,
      difficulty: raw.difficulty,
      targets,
      today: { ...t },
      streak,
      bestStreak,
      totalDaysCompleted,
      totalPushups,
      totalSitups,
      totalSquats,
      totalRunKm,
      heroRank: heroRankForDays(totalDaysCompleted),
      limiterPercent,
      history: allDays.slice(-30),
    };
  }

  function fallbackInvoke(cmd, args) {
    const raw = loadFallbackRaw();
    if (cmd === "log_reps") {
      const ex = args.exercise;
      const delta = Number(args.delta) || 0;
      if (ex === "pushups" || ex === "situps" || ex === "squats") {
        raw.today[ex] = Math.max(0, (raw.today[ex] || 0) + delta);
      }
    } else if (cmd === "log_run") {
      const deltaKm = Number(args.deltaKm) || 0;
      const next = Math.max(0, (raw.today.runKm || 0) + deltaKm);
      raw.today.runKm = Math.round(next * 100) / 100;
    } else if (cmd === "toggle_habit") {
      if (args.habit === "no_ac") raw.today.noAc = !raw.today.noAc;
      if (args.habit === "banana_breakfast") raw.today.bananaBreakfast = !raw.today.bananaBreakfast;
      if (args.habit === "three_meals") raw.today.threeMeals = !raw.today.threeMeals;
    } else if (cmd === "set_difficulty") {
      if (DIFFICULTY_TIERS.some((t) => t.id === args.tier)) {
        raw.difficulty = args.tier;
      }
    } else if (cmd === "reset_today") {
      raw.today = emptyToday();
    }
    return Promise.resolve(computeFallbackState(raw));
  }

  // ==================== UI Helpers ====================
  function haptic(ms) {
    if (navigator.vibrate) {
      try { navigator.vibrate(ms || 10); } catch (_) { /* ignore */ }
    }
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2200);
  }

  function formatKm(val) {
    const n = Number(val) || 0;
    return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, "");
  }

  function formatDateDisplay(isoDate) {
    if (!isoDate) return "DAILY QUEST";
    const parts = isoDate.split("-").map(Number);
    if (parts.length !== 3) return isoDate;
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }).toUpperCase();
  }

  function setRingProgress(ringId, pctId, barId, doneId, cardId, current, target) {
    const safeTarget = target > 0 ? target : 1;
    const ratio = Math.min(1, Math.max(0, current / safeTarget));
    const pct = Math.round(ratio * 100);
    const offset = RING_CIRCUMFERENCE * (1 - ratio);

    const ring = document.getElementById(ringId);
    if (ring) {
      ring.style.strokeDasharray = String(RING_CIRCUMFERENCE);
      ring.style.strokeDashoffset = String(offset);
    }
    const pctEl = document.getElementById(pctId);
    if (pctEl) pctEl.textContent = `${pct}%`;

    const barEl = document.getElementById(barId);
    if (barEl) barEl.style.width = `${pct}%`;

    const isDone = current >= safeTarget;
    const doneEl = document.getElementById(doneId);
    if (doneEl) doneEl.classList.toggle("hidden", !isDone);

    const cardEl = document.getElementById(cardId);
    if (cardEl) cardEl.classList.toggle("is-complete", isDone);
  }

  // ==================== Render Functions ====================
  function renderState(state) {
    if (!state) return;
    const prevCompleted = appState && appState.today ? appState.today.completed : false;
    appState = state;

    // Header
    document.getElementById("today-date-label").textContent = formatDateDisplay(state.todayDate);

    const rankBadge = document.getElementById("hero-rank-badge");
    rankBadge.textContent = state.heroRank || "C-Class";
    rankBadge.className = "rank-badge";
    if (state.heroRank === "S-Class") rankBadge.classList.add("rank-s");
    if (state.heroRank === "One Punch") rankBadge.classList.add("rank-onepunch");

    document.getElementById("streak-value").textContent = `${state.streak || 0}d`;

    const limPct = Math.max(0, Number(state.limiterPercent) || 0);
    const limBarWidth = Math.min(100, limPct);
    document.getElementById("limiter-percent-text").textContent =
      `${limPct.toFixed(1)}% · ${state.totalDaysCompleted || 0}/1095d`;
    document.getElementById("limiter-fill").style.width = `${limBarWidth}%`;
    document.getElementById("limiter-progressbar").setAttribute("aria-valuenow", String(Math.round(limBarWidth)));

    // Celebratory Banner
    const banner = document.getElementById("quest-complete-banner");
    const isComplete = !!(state.today && state.today.completed);
    banner.classList.toggle("hidden", !isComplete);
    if (isComplete && !prevCompleted) {
      haptic([30, 40, 60]);
    }

    // Difficulty chip & overall daily %
    const tierInfo = DIFFICULTY_TIERS.find((t) => t.id === state.difficulty) || DIFFICULTY_TIERS[3];
    document.getElementById("daily-difficulty-chip").textContent = `${tierInfo.label} · ${tierInfo.pct}`;

    const t = state.today || emptyToday();
    const tgt = state.targets || targetsForTier(state.difficulty);

    const rPush = Math.min(1, t.pushups / Math.max(1, tgt.pushups));
    const rSit  = Math.min(1, t.situps / Math.max(1, tgt.situps));
    const rSq   = Math.min(1, t.squats / Math.max(1, tgt.squats));
    const rRun  = Math.min(1, t.runKm / Math.max(0.1, tgt.runKm));
    const overallPct = Math.round(((rPush + rSit + rSq + rRun) / 4) * 100);
    document.getElementById("daily-completion-pct").textContent = `${overallPct}%`;

    // 4 Workout Cards
    document.getElementById("val-pushups").textContent = String(t.pushups);
    document.getElementById("tgt-pushups").textContent = String(tgt.pushups);
    setRingProgress("ring-pushups", "pct-pushups", "bar-pushups", "done-pushups", "card-pushups", t.pushups, tgt.pushups);

    document.getElementById("val-situps").textContent = String(t.situps);
    document.getElementById("tgt-situps").textContent = String(tgt.situps);
    setRingProgress("ring-situps", "pct-situps", "bar-situps", "done-situps", "card-situps", t.situps, tgt.situps);

    document.getElementById("val-squats").textContent = String(t.squats);
    document.getElementById("tgt-squats").textContent = String(tgt.squats);
    setRingProgress("ring-squats", "pct-squats", "bar-squats", "done-squats", "card-squats", t.squats, tgt.squats);

    document.getElementById("run-card-title").textContent = `${formatKm(tgt.runKm)} km Run`;
    document.getElementById("val-run").textContent = (Number(t.runKm) || 0).toFixed(1);
    document.getElementById("tgt-run").textContent = formatKm(tgt.runKm);
    setRingProgress("ring-run", "pct-run", "bar-run", "done-run", "card-run", t.runKm, tgt.runKm);

    // Habits
    updateHabitEl("habit-no_ac", !!t.noAc);
    updateHabitEl("habit-banana_breakfast", !!t.bananaBreakfast);
    updateHabitEl("habit-three_meals", !!t.threeMeals);
    const habitsDone = [t.noAc, t.bananaBreakfast, t.threeMeals].filter(Boolean).length;
    document.getElementById("habits-count").textContent = `${habitsDone}/3`;

    // History & Rank View
    renderHeatmap(state);
    renderLifetimeStats(state);
    renderRankLadder(state);

    // Settings View
    renderDifficultyOptions(state.difficulty);
  }

  function updateHabitEl(id, checked) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.toggle("is-checked", checked);
    el.setAttribute("aria-pressed", String(checked));
  }

  function renderHeatmap(state) {
    const grid = document.getElementById("heatmap-grid");
    if (!grid) return;

    const historyMap = new Map();
    (state.history || []).forEach((entry) => {
      if (entry && entry.date) historyMap.set(entry.date, entry);
    });
    // Ensure today is always up to date in the map
    if (state.todayDate && state.today) {
      historyMap.set(state.todayDate, {
        date: state.todayDate,
        pushups: state.today.pushups,
        situps: state.today.situps,
        squats: state.today.squats,
        runKm: state.today.runKm,
        completed: state.today.completed,
      });
    }

    const baseDateParts = (state.todayDate || localDateStr()).split("-").map(Number);
    const endDate = new Date(baseDateParts[0], baseDateParts[1] - 1, baseDateParts[2]);
    const tgt = state.targets || targetsForTier(state.difficulty);

    const cells = [];
    let completedIn30 = 0;

    for (let i = 29; i >= 0; i--) {
      const d = new Date(endDate);
      d.setDate(endDate.getDate() - i);
      const iso = localDateStr(d);
      const entry = historyMap.get(iso) || {
        date: iso,
        pushups: 0,
        situps: 0,
        squats: 0,
        runKm: 0,
        completed: false,
      };

      let level = 0;
      if (entry.completed) {
        level = 3;
        completedIn30 += 1;
      } else {
        const pct =
          (Math.min(1, entry.pushups / Math.max(1, tgt.pushups)) +
            Math.min(1, entry.situps / Math.max(1, tgt.situps)) +
            Math.min(1, entry.squats / Math.max(1, tgt.squats)) +
            Math.min(1, entry.runKm / Math.max(0.1, tgt.runKm))) / 4;
        if (pct >= 0.5) level = 2;
        else if (pct > 0) level = 1;
      }

      cells.push({
        iso,
        dayNum: d.getDate(),
        monStr: d.toLocaleDateString(undefined, { month: "short" }),
        level,
        entry,
      });
    }

    document.getElementById("heatmap-completed-badge").textContent = `${completedIn30}/30 DONE`;

    grid.innerHTML = "";
    cells.forEach((cell) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `heatmap-cell lvl-${cell.level}`;
      if (selectedHeatmapDate === cell.iso) btn.classList.add("selected");
      btn.setAttribute("aria-label", `${cell.iso}: ${cell.entry.completed ? "Completed" : "Incomplete"}`);
      btn.innerHTML = `<span class="cell-day">${cell.dayNum}</span><span class="cell-mon">${cell.monStr}</span>`;
      btn.addEventListener("click", () => {
        selectedHeatmapDate = cell.iso;
        grid.querySelectorAll(".heatmap-cell").forEach((c) => c.classList.remove("selected"));
        btn.classList.add("selected");
        renderHeatmapDetail(cell.entry);
      });
      grid.appendChild(btn);
    });

    const activeCell = cells.find((c) => c.iso === selectedHeatmapDate) || cells[cells.length - 1];
    if (activeCell) {
      renderHeatmapDetail(activeCell.entry);
    }
  }

  function renderHeatmapDetail(entry) {
    const el = document.getElementById("heatmap-detail");
    if (!el || !entry) return;
    const status = entry.completed ? "★ QUEST COMPLETE" : "IN PROGRESS / REST";
    el.innerHTML =
      `<strong>${entry.date}</strong> · ${status}<br>` +
      `Push-ups: <strong>${entry.pushups}</strong> · ` +
      `Sit-ups: <strong>${entry.situps}</strong> · ` +
      `Squats: <strong>${entry.squats}</strong> · ` +
      `Run: <strong>${(Number(entry.runKm) || 0).toFixed(1)} km</strong>`;
  }

  function renderLifetimeStats(state) {
    document.getElementById("total-pushups").textContent = (state.totalPushups || 0).toLocaleString();
    document.getElementById("total-situps").textContent = (state.totalSitups || 0).toLocaleString();
    document.getElementById("total-squats").textContent = (state.totalSquats || 0).toLocaleString();
    document.getElementById("total-run").textContent = (Number(state.totalRunKm) || 0).toFixed(1);
    document.getElementById("best-streak-badge").textContent = `BEST: ${state.bestStreak || 0}d`;
    document.getElementById("total-days-completed").textContent = String(state.totalDaysCompleted || 0);
    document.getElementById("history-streak").textContent = `${state.streak || 0}d`;
  }

  function renderRankLadder(state) {
    const list = document.getElementById("rank-ladder");
    if (!list) return;
    const currentRank = state.heroRank || "C-Class";
    document.getElementById("ladder-current-rank").textContent = currentRank;
    const currentIdx = Math.max(0, RANK_LADDER.findIndex((r) => r.name === currentRank));

    list.innerHTML = "";
    RANK_LADDER.forEach((rank, idx) => {
      const li = document.createElement("li");
      const isCurrent = idx === currentIdx;
      const isUnlocked = idx <= currentIdx;
      li.className = "rank-step";
      if (isUnlocked) li.classList.add("is-unlocked");
      if (isCurrent) li.classList.add("is-current");

      const tagText = isCurrent ? "CURRENT" : isUnlocked ? "UNLOCKED" : `${rank.minDays}d`;
      li.innerHTML =
        `<div class="rank-step-left">` +
          `<div class="rank-medallion">${rank.short}</div>` +
          `<div>` +
            `<div class="rank-step-title">${rank.name}</div>` +
            `<div class="rank-step-sub">${rank.subtitle}</div>` +
          `</div>` +
        `</div>` +
        `<span class="rank-step-tag">${tagText}</span>`;
      list.appendChild(li);
    });
  }

  function renderDifficultyOptions(currentTier) {
    const container = document.getElementById("difficulty-list");
    if (!container) return;
    container.innerHTML = "";
    DIFFICULTY_TIERS.forEach((tier) => {
      const btn = document.createElement("button");
      btn.type = "button";
      const isActive = tier.id === currentTier;
      btn.className = `difficulty-option${isActive ? " active" : ""}`;
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", String(isActive));
      btn.innerHTML =
        `<div>` +
          `<div class="difficulty-option-title">${tier.label}</div>` +
          `<div class="difficulty-option-desc">${tier.desc}</div>` +
        `</div>` +
        `<span class="difficulty-pct">${tier.pct}</span>`;
      btn.addEventListener("click", async () => {
        if (appState && appState.difficulty === tier.id) return;
        haptic(15);
        try {
          const next = await callBackend("set_difficulty", { tier: tier.id });
          renderState(next);
          showToast(`Difficulty set to ${tier.label} (${tier.pct})`);
        } catch (err) {
          showToast(`Error: ${err}`);
        }
      });
      container.appendChild(btn);
    });
  }

  // ==================== Built-in Workout / Rest Timer ====================
  const timer = {
    mode: "stopwatch", // "stopwatch" | "rest"
    running: false,
    intervalId: null,
    elapsedMs: 0,
    lastTick: 0,
    restDurationMs: 60000,
    restRemainingMs: 60000,
  };

  function formatTimerMs(ms) {
    const clamped = Math.max(0, ms);
    const totalTenths = Math.floor(clamped / 100);
    const tenths = totalTenths % 10;
    const totalSeconds = Math.floor(totalTenths / 10);
    const secs = totalSeconds % 60;
    const mins = Math.floor(totalSeconds / 60);
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
  }

  function updateTimerUI() {
    const display = document.getElementById("timer-display");
    const status = document.getElementById("timer-status");
    const toggleBtn = document.getElementById("timer-toggle-btn");
    const fill = document.getElementById("rest-progress-fill");

    display.classList.remove("timer-finished");

    if (timer.mode === "stopwatch") {
      display.textContent = formatTimerMs(timer.elapsedMs);
      status.textContent = timer.running ? "TRAINING IN PROGRESS" : timer.elapsedMs > 0 ? "PAUSED" : "STOPWATCH READY";
    } else {
      display.textContent = formatTimerMs(timer.restRemainingMs);
      const pct = timer.restDurationMs > 0 ? (timer.restRemainingMs / timer.restDurationMs) * 100 : 0;
      fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
      if (timer.restRemainingMs <= 0) {
        status.textContent = "REST OVER — BACK TO WORK!";
        display.classList.add("timer-finished");
      } else {
        status.textContent = timer.running ? "RESTING..." : "REST TIMER READY";
      }
    }

    toggleBtn.textContent = timer.running ? "PAUSE" : "START";
    toggleBtn.classList.toggle("is-running", timer.running);
  }

  function stopTimerInterval() {
    if (timer.intervalId !== null) {
      clearInterval(timer.intervalId);
      timer.intervalId = null;
    }
    timer.running = false;
  }

  function startTimer() {
    if (timer.mode === "rest" && timer.restRemainingMs <= 0) {
      timer.restRemainingMs = timer.restDurationMs;
    }
    timer.running = true;
    timer.lastTick = performance.now();
    timer.intervalId = setInterval(() => {
      const now = performance.now();
      const dt = now - timer.lastTick;
      timer.lastTick = now;
      if (timer.mode === "stopwatch") {
        timer.elapsedMs += dt;
      } else {
        timer.restRemainingMs = Math.max(0, timer.restRemainingMs - dt);
        if (timer.restRemainingMs <= 0) {
          stopTimerInterval();
          haptic([60, 40, 60]);
          showToast("Rest complete! Next set!");
        }
      }
      updateTimerUI();
    }, 80);
    updateTimerUI();
  }

  function initTimerControls() {
    const modeStopwatch = document.getElementById("mode-stopwatch");
    const modeRest = document.getElementById("mode-rest");
    const presetsWrap = document.getElementById("rest-presets");
    const restTrack = document.getElementById("rest-progress-track");

    function setMode(nextMode) {
      stopTimerInterval();
      timer.mode = nextMode;
      modeStopwatch.classList.toggle("active", nextMode === "stopwatch");
      modeStopwatch.setAttribute("aria-selected", String(nextMode === "stopwatch"));
      modeRest.classList.toggle("active", nextMode === "rest");
      modeRest.setAttribute("aria-selected", String(nextMode === "rest"));
      presetsWrap.classList.toggle("hidden", nextMode !== "rest");
      restTrack.classList.toggle("hidden", nextMode !== "rest");
      updateTimerUI();
    }

    modeStopwatch.addEventListener("click", () => setMode("stopwatch"));
    modeRest.addEventListener("click", () => setMode("rest"));

    presetsWrap.querySelectorAll(".preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        stopTimerInterval();
        const secs = Number(btn.dataset.seconds) || 60;
        timer.restDurationMs = secs * 1000;
        timer.restRemainingMs = timer.restDurationMs;
        presetsWrap.querySelectorAll(".preset-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        haptic(10);
        updateTimerUI();
      });
    });

    document.getElementById("timer-toggle-btn").addEventListener("click", () => {
      haptic(12);
      if (timer.running) {
        stopTimerInterval();
        updateTimerUI();
      } else {
        startTimer();
      }
    });

    document.getElementById("timer-reset-btn").addEventListener("click", () => {
      haptic(12);
      stopTimerInterval();
      if (timer.mode === "stopwatch") {
        timer.elapsedMs = 0;
      } else {
        timer.restRemainingMs = timer.restDurationMs;
      }
      updateTimerUI();
    });

    updateTimerUI();
  }

  // ==================== Event Wiring ====================
  function initNavigation() {
    const navButtons = document.querySelectorAll(".nav-btn");
    const views = {
      today: document.getElementById("view-today"),
      history: document.getElementById("view-history"),
      settings: document.getElementById("view-settings"),
    };

    navButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const tab = btn.dataset.tab;
        if (!views[tab]) return;
        haptic(8);
        navButtons.forEach((b) => {
          const isActive = b.dataset.tab === tab;
          b.classList.toggle("active", isActive);
          if (isActive) b.setAttribute("aria-current", "page");
          else b.removeAttribute("aria-current");
        });
        Object.keys(views).forEach((key) => {
          views[key].classList.toggle("active", key === tab);
        });
        window.scrollTo({ top: 0, behavior: "instant" });
      });
    });
  }

  function initWorkoutActions() {
    document.querySelectorAll(".btn-delta").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const action = btn.dataset.action;
        const delta = Number(btn.dataset.delta);
        haptic(10);
        try {
          let next;
          if (action === "reps") {
            next = await callBackend("log_reps", {
              exercise: btn.dataset.exercise,
              delta: Math.trunc(delta),
            });
          } else if (action === "run") {
            next = await callBackend("log_run", {
              deltaKm: delta,
            });
          }
          if (next) renderState(next);
        } catch (err) {
          showToast(`Failed to log: ${err}`);
        }
      });
    });

    document.querySelectorAll(".habit-item").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const habit = btn.dataset.habit;
        haptic(12);
        try {
          const next = await callBackend("toggle_habit", { habit });
          renderState(next);
        } catch (err) {
          showToast(`Failed to update rule: ${err}`);
        }
      });
    });
  }

  function initResetModal() {
    const modal = document.getElementById("reset-modal");
    const openBtn = document.getElementById("open-reset-modal-btn");
    const cancelBtn = document.getElementById("cancel-reset-btn");
    const confirmBtn = document.getElementById("confirm-reset-btn");

    openBtn.addEventListener("click", () => {
      haptic(12);
      modal.classList.remove("hidden");
    });

    cancelBtn.addEventListener("click", () => {
      modal.classList.add("hidden");
    });

    modal.addEventListener("click", (e) => {
      if (e.target === modal) modal.classList.add("hidden");
    });

    confirmBtn.addEventListener("click", async () => {
      modal.classList.add("hidden");
      haptic(20);
      try {
        const next = await callBackend("reset_today");
        renderState(next);
        showToast("Today's training reset to zero.");
      } catch (err) {
        showToast(`Reset failed: ${err}`);
      }
    });
  }

  // ==================== Bootstrap ====================
  async function init() {
    initNavigation();
    initWorkoutActions();
    initTimerControls();
    initResetModal();

    const footer = document.getElementById("runtime-mode-indicator");
    if (footer) {
      footer.textContent = isTauriRuntime()
        ? "Saitama Fit v1.0 · Native Tauri Android Engine"
        : "Saitama Fit v1.0 · Browser Preview Mode (localStorage)";
    }

    try {
      const state = await callBackend("get_state");
      renderState(state);
    } catch (err) {
      showToast(`Could not load state: ${err}`);
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
