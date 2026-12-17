const STORAGE_KEY = "methode_sme_state_v1";

function defaultCategories() {
  return [
    {
      id: "cat_nourriture_prep",
      section: "maison",
      name: "Nourriture préparée",
      target_limit: 10000,
      subpoints: ["Haricots", "Oignons", "Tomates"]
    },
    {
      id: "cat_nourriture_ach",
      section: "maison",
      name: "Nourriture achetée",
      target_limit: 10000,
      subpoints: ["Repas achetés", "Pain & épicerie"]
    },
    {
      id: "cat_ecole",
      section: "sylva",
      name: "École",
      target_limit: 10000,
      subpoints: ["Frais & fournitures", "Transport école"]
    },
    {
      id: "cat_hors_ecole",
      section: "sylva",
      name: "Hors école",
      target_limit: 10000,
      subpoints: ["Parking", "Transport", "Loisirs & divers"]
    }
  ];
}

let state = {
  categories: defaultCategories(),
  expenses: [],
  minPercent: 25,
  reminders: ["09:00", "20:00"],
  soundEnabled: true,
  reminderLogs: [],
  cycleStart: new Date().toISOString()
};

let activeTab = "maison";
let pendingGrandSection = "maison";
let pendingSubCategoryId = null;

function formatFCFA(n) {
  return `${Math.round(Number(n) || 0).toLocaleString("fr-FR")} FCFA`;
}

function saveLocal() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function loadLocal() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      state = { ...state, ...JSON.parse(raw) };
    }
  } catch (e) {}
}

function setOnlineBadge(isOnline) {
  const pill = document.getElementById("statusPill");
  if (!pill) return;
  pill.textContent = isOnline ? "En ligne" : "Hors ligne";
  pill.classList.toggle("offline", !isOnline);
}

async function syncFromSupabase() {
  if (!window.SME_DB || !window.SME_DB.client) return;
  try {
    const [expRes, setRes] = await Promise.all([
      window.SME_DB.client.from("sme_expenses").select("*").order("spent_at", { ascending: false }),
      window.SME_DB.client.from("sme_settings").select("*").eq("key", "app_state").maybeSingle()
    ]);

    if (!expRes.error && Array.isArray(expRes.data)) {
      state.expenses = expRes.data.map((row) => ({
        id: row.id,
        section: row.section,
        category_id: row.category_id,
        category_name: row.category_name,
        subcategory_name: row.subcategory_name,
        amount: Number(row.amount),
        note: row.note || "",
        spent_at: row.spent_at
      }));
    }

    if (!setRes.error && setRes.data && setRes.data.value) {
      const remote = setRes.data.value;
      if (Array.isArray(remote.categories) && remote.categories.length) {
        state.categories = remote.categories;
      }
      if (Array.isArray(remote.reminders)) state.reminders = remote.reminders;
      if (typeof remote.minPercent === "number") state.minPercent = remote.minPercent;
      if (typeof remote.soundEnabled === "boolean") state.soundEnabled = remote.soundEnabled;
      if (remote.cycleStart) state.cycleStart = remote.cycleStart;
    }

    setOnlineBadge(true);
    saveLocal();
    renderAll();
  } catch (e) {
    setOnlineBadge(false);
  }
}

async function pushSettingsToSupabase() {
  saveLocal();
  if (!window.SME_DB || !window.SME_DB.client) return;
  try {
    await window.SME_DB.client.from("sme_settings").upsert({
      key: "app_state",
      value: {
        categories: state.categories,
        reminders: state.reminders,
        minPercent: state.minPercent,
        soundEnabled: state.soundEnabled,
        cycleStart: state.cycleStart
      },
      updated_at: new Date().toISOString()
    });
    setOnlineBadge(true);
  } catch (e) {
    setOnlineBadge(false);
  }
}

function getCycleDates() {
  const start = new Date(state.cycleStart);
  const end = new Date(start);
  end.setMonth(end.getMonth() + 1);
  const fmt = (d) =>
    d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
  const monthLabel = start.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
  return {
    label: monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1),
    range: `${fmt(start)} → ${fmt(end)}`,
    periodText: `Période du ${fmt(start)} au ${fmt(end)}.`
  };
}

function sumBySection(section) {
  return state.expenses
    .filter((e) => e.section === section)
    .reduce((acc, e) => acc + Number(e.amount || 0), 0);
}

function sumByCategory(section, categoryName) {
  return state.expenses
    .filter((e) => e.section === section && e.category_name === categoryName)
    .reduce((acc, e) => acc + Number(e.amount || 0), 0);
}

function sumBySubpoint(section, categoryName, subName) {
  return state.expenses
    .filter(
      (e) =>
        e.section === section &&
        e.category_name === categoryName &&
        e.subcategory_name === subName
    )
    .reduce((acc, e) => acc + Number(e.amount || 0), 0);
}

function renderSection(section, containerId, historyTitleId, historyListId) {
  const container = document.getElementById(containerId);
  const cats = state.categories.filter((c) => c.section === section);

  container.innerHTML = cats
    .map((cat) => {
      const catTotal = sumByCategory(section, cat.name);
      const subsHtml = (cat.subpoints || [])
        .map((sub) => {
          const subTotal = sumBySubpoint(section, cat.name, sub);
          return `
            <div class="subpoint-row">
              <div class="subpoint-name"><span class="dot"></span><span>${sub}</span></div>
              <div class="subpoint-right">
                <span class="subpoint-amount">${formatFCFA(subTotal)}</span>
                <button class="btn-mini-add" onclick="openExpenseModal('${section}','${cat.id}','${sub.replace(/'/g, "\\'")}')">+</button>
                <button class="btn-mini-del" onclick="deleteSubpoint('${cat.id}','${sub.replace(/'/g, "\\'")}')">×</button>
              </div>
            </div>
          `;
        })
        .join("");

      return `
        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-kicker">Grand point</div>
              <h3 class="card-title">${cat.name}</h3>
            </div>
            <div class="total-block">
              <div class="total-label">Total grand point</div>
              <div class="total-value">${formatFCFA(catTotal)}</div>
            </div>
          </div>
          <div class="subpoint-list">${subsHtml || '<div class="empty-state">Aucun sous-point.</div>'}</div>
          <div class="card-footer-actions">
            <button class="btn-outline-yellow" onclick="openSubPointModal('${cat.id}')">+ Sous-point</button>
            <button class="btn-danger-soft" onclick="deleteGrandPoint('${cat.id}')">Supprimer</button>
          </div>
        </div>
      `;
    })
    .join("");

  const entries = state.expenses.filter((e) => e.section === section);
  document.getElementById(historyTitleId).textContent = `Historique du mois (${entries.length})`;
  const hList = document.getElementById(historyListId);

  if (!entries.length) {
    hList.innerHTML = `<div class="empty-state">Aucune dépense enregistrée sur ce cycle d'1 mois.</div>`;
  } else {
    hList.innerHTML = entries
      .map((e) => {
        const dt = new Date(e.spent_at).toLocaleString("fr-FR", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit"
        });
        return `
          <div class="history-item">
            <div>
              <div><strong>${e.subcategory_name}</strong></div>
              <div class="history-meta">${e.category_name} · ${dt}${e.note ? " · " + e.note : ""}</div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <span class="subpoint-amount">${formatFCFA(e.amount)}</span>
              <button class="btn-mini-del" onclick="deleteExpense('${e.id}')">×</button>
            </div>
          </div>
        `;
      })
      .join("");
  }
}

function renderSavings() {
  const totalAll = sumBySection("maison") + sumBySection("sylva");
  const pct = state.minPercent;
  const saved = (totalAll * pct) / 100;
  const optimized = totalAll - saved;

  document.getElementById("minSlider").value = pct;
  document.getElementById("minPercentBadge").textContent = `-${pct}%`;
  document.getElementById("minPercentText").textContent = `${pct}%`;
  document.getElementById("simLabel").textContent = `Épargne supplémentaire simulée (-${pct}%)`;
  document.getElementById("simSaving").textContent = `+${formatFCFA(saved)}`;
  document.getElementById("simCompare").textContent =
    `Dépenses actuelles : ${formatFCFA(totalAll)} → Dépenses optimisées : ${formatFCFA(optimized)}`;

  let totalGain = 0;
  const html = state.categories
    .map((cat) => {
      const spent = sumByCategory(cat.section, cat.name);
      const target = Number(cat.target_limit || 0);
      const gain = target > spent ? target - spent : 0;
      totalGain += gain;
      const sectionTag = cat.section === "maison" ? "Maison" : "Sylva";
      return `
        <div class="plafond-row">
          <div class="plafond-top">
            <div>
              <strong>${cat.name}</strong> <span class="card-sub">(${sectionTag})</span>
              <div class="card-sub">Dépensé : ${formatFCFA(spent)}</div>
            </div>
            <span class="gain-text">+${formatFCFA(gain)}</span>
          </div>
          <label>Plafond cible (FCFA) :</label>
          <input type="number" min="0" value="${target}" onchange="updateTargetLimit('${cat.id}', this.value)" />
        </div>
      `;
    })
    .join("");

  document.getElementById("plafondsContainer").innerHTML = html;
  document.getElementById("totalPlafondGain").textContent = `Gain plafonds : +${formatFCFA(totalGain)}`;
}

function renderCycleAndReminders() {
  const cycle = getCycleDates();
  const totalAll = sumBySection("maison") + sumBySection("sylva");

  document.getElementById("cycleSubtitle").textContent = `${cycle.label} · ${cycle.range}`;
  document.getElementById("cycleCardTitle").textContent = `Cycle : ${cycle.label}`;
  document.getElementById("cycleCardDesc").textContent =
    `${cycle.periodText} À chaque renouvellement, les anciennes dépenses sont supprimées sans archivage.`;
  document.getElementById("cycleCount").textContent = `${state.expenses.length} entrée(s)`;
  document.getElementById("cycleTotal").textContent = formatFCFA(totalAll);

  document.getElementById("reminderChips").innerHTML = state.reminders
    .map(
      (t) =>
        `<span class="time-chip">${t} <button onclick="removeReminder('${t}')" style="color:#facc15;font-weight:800;">×</button></span>`
    )
    .join("");

  document.getElementById("toggleSoundBtn").textContent = `Son : ${state.soundEnabled ? "Activé" : "Désactivé"}`;

  const logEl = document.getElementById("reminderLog");
  if (!state.reminderLogs.length) {
    logEl.textContent = "Aucun rappel déclenché pour le moment.";
  } else {
    logEl.innerHTML = state.reminderLogs.map((l) => `<div>• ${l}</div>`).join("");
  }
}

function renderAll() {
  const totalMaison = sumBySection("maison");
  const totalSylva = sumBySection("sylva");
  const totalAll = totalMaison + totalSylva;

  document.getElementById("totalMaisonHeader").textContent = formatFCFA(totalMaison);
  document.getElementById("totalSylvaHeader").textContent = formatFCFA(totalSylva);
  document.getElementById("barTotal").textContent = formatFCFA(totalAll);
  document.getElementById("barMaison").textContent = formatFCFA(totalMaison);
  document.getElementById("barSylva").textContent = formatFCFA(totalSylva);

  renderSection("maison", "maisonCategories", "historyMaisonTitle", "historyMaisonList");
  renderSection("sylva", "sylvaCategories", "historySylvaTitle", "historySylvaList");
  renderSavings();
  renderCycleAndReminders();
}

/* Modals */
function openModal(id) {
  document.getElementById(id).classList.add("open");
}

function closeModal(id) {
  document.getElementById(id).classList.remove("open");
}

function populateCategorySelect(section, selectedCatId = null, selectedSub = null) {
  const catSel = document.getElementById("expCategory");
  const cats = state.categories.filter((c) => c.section === section);
  catSel.innerHTML = cats.map((c) => `<option value="${c.id}">${c.name}</option>`).join("");
  if (selectedCatId && cats.some((c) => c.id === selectedCatId)) {
    catSel.value = selectedCatId;
  }
  populateSubcategorySelect(catSel.value, selectedSub);
}

function populateSubcategorySelect(catId, selectedSub = null) {
  const subSel = document.getElementById("expSubcategory");
  const cat = state.categories.find((c) => c.id === catId);
  const subs = cat ? cat.subpoints : [];
  subSel.innerHTML = subs.map((s) => `<option value="${s}">${s}</option>`).join("");
  if (selectedSub && subs.includes(selectedSub)) {
    subSel.value = selectedSub;
  }
}

function openExpenseModal(section = null, catId = null, subName = null) {
  const sec = section || (activeTab === "sylva" ? "sylva" : "maison");
  document.getElementById("expSection").value = sec;
  populateCategorySelect(sec, catId, subName);

  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  document.getElementById("expDate").value = now.toISOString().slice(0, 16);
  document.getElementById("expAmount").value = "";
  document.getElementById("expNote").value = "";
  openModal("expenseModal");
}

function openGrandPointModal(section) {
  pendingGrandSection = section;
  document.getElementById("gpSectionLabel").textContent =
    `Section : ${section === "maison" ? "Dépenses de la maison" : "Dépenses de Sylva"}`;
  document.getElementById("gpName").value = "";
  document.getElementById("gpFirstSub").value = "";
  openModal("grandPointModal");
}

function openSubPointModal(catId) {
  pendingSubCategoryId = catId;
  const cat = state.categories.find((c) => c.id === catId);
  document.getElementById("spGrandLabel").textContent = `Grand point : ${cat ? cat.name : ""}`;
  document.getElementById("spName").value = "";
  openModal("subPointModal");
}

/* Actions CRUD */
async function deleteExpense(id) {
  state.expenses = state.expenses.filter((e) => e.id !== id);
  saveLocal();
  renderAll();
  if (window.SME_DB && window.SME_DB.client) {
    await window.SME_DB.client.from("sme_expenses").delete().eq("id", id);
  }
}

function deleteGrandPoint(catId) {
  if (!confirm("Supprimer ce grand point ?")) return;
  state.categories = state.categories.filter((c) => c.id !== catId);
  pushSettingsToSupabase();
  renderAll();
}

function deleteSubpoint(catId, subName) {
  const cat = state.categories.find((c) => c.id === catId);
  if (!cat) return;
  cat.subpoints = cat.subpoints.filter((s) => s !== subName);
  pushSettingsToSupabase();
  renderAll();
}

function updateTargetLimit(catId, value) {
  const cat = state.categories.find((c) => c.id === catId);
  if (!cat) return;
  cat.target_limit = Number(value) || 0;
  pushSettingsToSupabase();
  renderAll();
}

function removeReminder(time) {
  state.reminders = state.reminders.filter((t) => t !== time);
  pushSettingsToSupabase();
  renderAll();
}

function playBeep() {
  if (!state.soundEnabled) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = 880;
    osc.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.22);
  } catch (e) {}
}

function triggerReminder(msg = "Pensez à enregistrer vos dépenses du jour dans Méthode SME.") {
  playBeep();
  const stamp = new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  state.reminderLogs.unshift(`${stamp} — ${msg}`);
  state.reminderLogs = state.reminderLogs.slice(0, 5);
  saveLocal();
  renderCycleAndReminders();
  if ("Notification" in window && Notification.permission === "granted") {
    new Notification("Méthode SME", { body: msg });
  } else {
    alert(msg);
  }
}

/* Dictée vocale */
function startVoiceDictation(sectionHint) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    alert("La dictée vocale n'est pas prise en charge sur ce navigateur.");
    return;
  }
  const btn = document.getElementById("micBtn");
  const rec = new SR();
  rec.lang = "fr-FR";
  rec.interimResults = false;
  btn.classList.add("listening");

  rec.onresult = (event) => {
    const text = event.results[0][0].transcript;
    const match = text.match(/\d[\d\s]*/);
    const amount = match ? match[0].replace(/\s+/g, "") : "";
    openExpenseModal(sectionHint || (activeTab === "sylva" ? "sylva" : "maison"));
    if (amount) document.getElementById("expAmount").value = amount;
    document.getElementById("expNote").value = text;
  };
  rec.onend = () => btn.classList.remove("listening");
  rec.onerror = () => btn.classList.remove("listening");
  rec.start();
}

/* Events */
document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    activeTab = btn.dataset.tab;
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(`tab-${activeTab}`).classList.add("active");
  });
});

document.getElementById("addTopBtn").addEventListener("click", () => openExpenseModal());
document.getElementById("bellBtn").addEventListener("click", () => {
  document.querySelector('.nav-btn[data-tab="mois"]').click();
});
document.getElementById("micBtn").addEventListener("click", () => startVoiceDictation());

document.getElementById("expSection").addEventListener("change", (e) => {
  populateCategorySelect(e.target.value);
});
document.getElementById("expCategory").addEventListener("change", (e) => {
  populateSubcategorySelect(e.target.value);
});

document.querySelectorAll(".quick-pill").forEach((pill) => {
  pill.addEventListener("click", () => {
    const input = document.getElementById("expAmount");
    input.value = (Number(input.value) || 0) + Number(pill.dataset.add);
  });
});

document.getElementById("expenseForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const amount = Number(document.getElementById("expAmount").value);
  const section = document.getElementById("expSection").value;
  const catId = document.getElementById("expCategory").value;
  const subName = document.getElementById("expSubcategory").value || "Autre";
  const note = document.getElementById("expNote").value.trim();
  const dateVal = document.getElementById("expDate").value;
  const cat = state.categories.find((c) => c.id === catId);

  const item = {
    id: crypto.randomUUID ? crypto.randomUUID() : "exp_" + Date.now(),
    section,
    category_id: null,
    category_name: cat ? cat.name : "Général",
    subcategory_name: subName,
    amount,
    note,
    spent_at: new Date(dateVal).toISOString()
  };

  state.expenses.unshift(item);
  saveLocal();
  renderAll();
  closeModal("expenseModal");

  if (window.SME_DB && window.SME_DB.client) {
    await window.SME_DB.client.from("sme_expenses").insert({
      section: item.section,
      category_name: item.category_name,
      subcategory_name: item.subcategory_name,
      amount: item.amount,
      note: item.note,
      spent_at: item.spent_at
    });
  }
});

document.getElementById("grandPointForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = document.getElementById("gpName").value.trim();
  const firstSub = document.getElementById("gpFirstSub").value.trim();
  if (!name) return;
  state.categories.push({
    id: "cat_" + Date.now(),
    section: pendingGrandSection,
    name,
    target_limit: 10000,
    subpoints: firstSub ? [firstSub] : []
  });
  pushSettingsToSupabase();
  renderAll();
  closeModal("grandPointModal");
});

document.getElementById("subPointForm").addEventListener(
