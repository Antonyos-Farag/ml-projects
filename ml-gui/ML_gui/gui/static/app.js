const form = document.getElementById("form");
const valueEl = document.getElementById("value");
const fillEl = document.getElementById("fill");
const detailEl = document.getElementById("detail");
const noticeEl = document.getElementById("notice");
const compareEl = document.getElementById("compare");
const themeBtn = document.getElementById("theme-toggle");

const SCALE_MIN = 1.0;
const SCALE_MAX = 1.8; // training data tops out around 1.76

let timer = null;
let requestId = 0;
let last = null; // last successful response from the server

/* ---------- Dark / light mode ---------- */
const root = document.documentElement;

function applyTheme(theme) {
  root.dataset.theme = theme;
  themeBtn.setAttribute("aria-pressed", String(theme === "dark"));
  themeBtn.setAttribute("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
}

let savedTheme = null;
try { savedTheme = localStorage.getItem("theme"); } catch (e) {}
applyTheme(savedTheme === "dark" ? "dark" : "light");

themeBtn.addEventListener("click", () => {
  const next = root.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(next);
  try { localStorage.setItem("theme", next); } catch (e) {}
});

/* ---------- "View code" dialog ---------- */
const codeDialog = document.getElementById("code-dialog");
const codeOpenBtn = document.getElementById("code-open");
const codeCloseBtn = document.getElementById("code-close");
const codeCopyBtn = document.getElementById("code-copy");
const codeFileEl = document.getElementById("code-file");
const codeTextEl = document.getElementById("code-text");
const codeTabs = codeDialog.querySelectorAll(".tab");

const PY_KEYWORDS = new Set([
  "import", "from", "as", "def", "return", "for", "in", "if", "else", "elif",
  "while", "not", "and", "or", "is", "assert", "with", "class", "try", "except",
  "finally", "lambda", "pass", "raise", "True", "False", "None",
]);
const PY_BUILTINS = new Set([
  "print", "len", "range", "float", "int", "str", "list", "dict", "sorted",
  "zip", "enumerate", "min", "max", "sum", "abs", "round", "open",
]);
// comment | string | number | word
const PY_TOKEN = /(#[^\n]*)|("""[\s\S]*?"""|\'\'\'[\s\S]*?\'\'\'|"(?:\\.|[^"\\\n])*"|\'(?:\\.|[^\'\\\n])*\')|(\b\d+(?:\.\d+)?(?:[eE][-+]?\d+)?\b)|([A-Za-z_]\w*)/g;

// Colours the code using DOM nodes (never innerHTML), so the code can't inject markup.
function showHighlighted(code) {
  const frag = document.createDocumentFragment();
  let pos = 0;
  let prevWord = "";
  for (const m of code.matchAll(PY_TOKEN)) {
    if (m.index > pos) frag.append(code.slice(pos, m.index));
    const [text, comment, string, number, word] = m;
    let cls = "";
    if (comment) cls = "tok-comment";
    else if (string) cls = "tok-string";
    else if (number) cls = "tok-number";
    else if (word) {
      if (PY_KEYWORDS.has(word)) cls = "tok-keyword";
      else if (prevWord === "def") cls = "tok-func";
      else if (PY_BUILTINS.has(word)) cls = "tok-builtin";
      prevWord = word;
    }
    if (cls) {
      const span = document.createElement("span");
      span.className = cls;
      span.textContent = text;
      frag.append(span);
    } else {
      frag.append(text);
    }
    pos = m.index + text.length;
  }
  if (pos < code.length) frag.append(code.slice(pos));
  codeTextEl.replaceChildren(frag);
}

let currentCode = "";
let codeRequestId = 0;

async function showCode(key) {
  const myId = ++codeRequestId;
  codeTabs.forEach((t) => t.setAttribute("aria-pressed", String(t.dataset.key === key)));
  codeFileEl.textContent = "Loading…";
  try {
    const res = await fetch("/code/" + encodeURIComponent(key));
    const data = await res.json();
    if (myId !== codeRequestId) return;
    if (!res.ok) throw new Error(data.error || "Couldn't load the code.");
    currentCode = data.code;
    codeFileEl.textContent = `${data.filename}  ·  ${data.code.trimEnd().split("\n").length} lines`;
    showHighlighted(data.code);
    codeTextEl.parentElement.scrollTop = 0;
  } catch (err) {
    if (myId !== codeRequestId) return;
    currentCode = "";
    codeFileEl.textContent = "";
    codeTextEl.textContent = err.message;
  }
}

codeOpenBtn.addEventListener("click", () => {
  codeDialog.showModal();
  showCode(selectedModel() || (codeTabs[0] && codeTabs[0].dataset.key));
});

codeTabs.forEach((tab) => tab.addEventListener("click", () => showCode(tab.dataset.key)));
codeCloseBtn.addEventListener("click", () => codeDialog.close());

// click on the dark area around the dialog closes it
codeDialog.addEventListener("click", (e) => {
  const r = codeDialog.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
    codeDialog.close();
  }
});

let copyTimer = null;
codeCopyBtn.addEventListener("click", async () => {
  if (!currentCode) return;
  try {
    await navigator.clipboard.writeText(currentCode);
    codeCopyBtn.textContent = "Copied";
  } catch (err) {
    codeCopyBtn.textContent = "Select the code and press Ctrl+C";
  }
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => { codeCopyBtn.textContent = "Copy"; }, 1800);
});

/* ---------- Sliders: show the number above the line, fill the track ---------- */
const sliders = form.querySelectorAll('input[type="range"]');

function syncSlider(input) {
  const out = document.getElementById(input.id + "-out");
  if (out) out.textContent = input.value + (input.dataset.unit || "");
  const pct = ((input.value - input.min) / (input.max - input.min)) * 100;
  input.style.setProperty("--pct", pct + "%");
}

sliders.forEach((input) => {
  syncSlider(input);
  input.addEventListener("input", () => syncSlider(input));
});

/* ---------- Talking to the server ---------- */
function readForm() {
  const data = new FormData(form);
  return {
    demand: data.get("demand"),
    supply: data.get("supply"),
    temp_c: data.get("temp_c"),
    rain: data.get("rain"),
    day_of_week: data.get("day_of_week"),
  };
}

function selectedModel() {
  const checked = form.querySelector('input[name="model"]:checked');
  return checked ? checked.value : null;
}

function showNotice(text) {
  noticeEl.textContent = text || "";
  noticeEl.hidden = !text;
}

function render() {
  if (!last) return;
  const key = selectedModel();
  const chosen = last.predictions[key] || Object.values(last.predictions)[0];

  valueEl.textContent = chosen.multiplier.toFixed(2);
  const pct = ((chosen.multiplier - SCALE_MIN) / (SCALE_MAX - SCALE_MIN)) * 100;
  fillEl.style.width = Math.min(Math.max(pct, 0), 100) + "%";
  detailEl.textContent = `Demand is ${last.ratio.toFixed(2)}× supply.`;

  compareEl.replaceChildren();
  for (const [k, p] of Object.entries(last.predictions)) {
    const li = document.createElement("li");
    if (k === key) li.className = "current";
    const name = document.createElement("span");
    name.textContent = p.label;
    const val = document.createElement("span");
    val.textContent = "×" + p.multiplier.toFixed(2);
    li.append(name, val);
    compareEl.append(li);
  }

  showNotice(last.warning);
}

async function predict() {
  const myId = ++requestId;
  try {
    const res = await fetch("/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(readForm()),
    });
    const data = await res.json();
    if (myId !== requestId) return; // a newer request already started

    if (!res.ok) {
      showNotice(data.error);
      return;
    }
    last = data;
    render();
  } catch (err) {
    showNotice("Can't reach the server. Is app.py running?");
  }
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(predict, 150);
}

form.addEventListener("input", schedule);
form.addEventListener("change", (e) => {
  if (e.target.name === "model") render(); // no need to ask the server again
  else schedule();
});
form.addEventListener("submit", (e) => e.preventDefault());

predict();
