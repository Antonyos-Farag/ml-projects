(() => {
  const root = document.documentElement;
  const themeButton = document.getElementById("theme-toggle");

  function applyTheme(theme) {
    root.dataset.theme = theme;
    themeButton.setAttribute("aria-pressed", String(theme === "dark"));
    themeButton.setAttribute("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
  }

  let savedTheme = "light";
  try { savedTheme = localStorage.getItem("surge-theme") || "light"; } catch (error) {}
  applyTheme(savedTheme === "dark" ? "dark" : "light");
  themeButton.addEventListener("click", () => {
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(next);
    try { localStorage.setItem("surge-theme", next); } catch (error) {}
  });

  const progressFill = document.getElementById("scroll-progress-fill");
  function updateScrollProgress() {
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    const percent = maxScroll > 0 ? (window.scrollY / maxScroll) * 100 : 0;
    progressFill.style.width = `${Math.min(100, Math.max(0, percent))}%`;
  }
  window.addEventListener("scroll", updateScrollProgress, { passive: true });
  window.addEventListener("resize", updateScrollProgress);
  updateScrollProgress();

  const revealItems = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window) {
    const revealObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12 });
    revealItems.forEach((item) => revealObserver.observe(item));
  } else {
    revealItems.forEach((item) => item.classList.add("is-visible"));
  }

  /* ------------------ Source-code dialog ------------------ */
  const codeDialog = document.getElementById("code-dialog");
  const codeTabs = Array.from(document.querySelectorAll(".code-tab"));
  const codeFile = document.getElementById("code-file");
  const codeText = document.getElementById("code-text");
  const codeClose = document.getElementById("code-close");
  const codeCopy = document.getElementById("code-copy");
  let currentCode = "";
  let codeRequest = 0;
  let copyTimer = null;

  async function loadCode(key) {
    const request = ++codeRequest;
    codeTabs.forEach((tab) => tab.setAttribute("aria-pressed", String(tab.dataset.key === key)));
    codeFile.textContent = "Loading source…";
    codeText.textContent = "";
    currentCode = "";
    try {
      const response = await fetch(`/code/${encodeURIComponent(key)}`);
      const data = await response.json();
      if (request !== codeRequest) return;
      if (!response.ok) throw new Error(data.error || "Unable to load this source file.");
      currentCode = data.code;
      codeFile.textContent = `${data.filename} · ${data.code.trimEnd().split("\n").length} lines`;
      codeText.textContent = data.code;
      codeText.parentElement.scrollTop = 0;
    } catch (error) {
      if (request !== codeRequest) return;
      codeFile.textContent = "Source unavailable";
      codeText.textContent = error.message;
    }
  }

  function openCode(key) {
    const fallback = document.getElementById("model-select").value;
    if (!codeDialog.open) codeDialog.showModal();
    loadCode(key || fallback || (codeTabs[0] && codeTabs[0].dataset.key));
  }

  document.querySelectorAll("[data-open-code]").forEach((button) => {
    button.addEventListener("click", () => openCode(button.dataset.openCode));
  });
  document.getElementById("lab-code-open").addEventListener("click", () => openCode());
  codeTabs.forEach((tab) => tab.addEventListener("click", () => loadCode(tab.dataset.key)));
  codeClose.addEventListener("click", () => codeDialog.close());
  codeDialog.addEventListener("click", (event) => {
    const bounds = codeDialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) {
      codeDialog.close();
    }
  });
  codeCopy.addEventListener("click", async () => {
    if (!currentCode) return;
    try {
      await navigator.clipboard.writeText(currentCode);
      codeCopy.textContent = "Copied";
    } catch (error) {
      codeCopy.textContent = "Select code to copy";
    }
    window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => { codeCopy.textContent = "Copy"; }, 1700);
  });

  /* ------------------ Prediction sandbox ------------------ */
  const form = document.getElementById("predict-form");
  const predictionValue = document.getElementById("prediction-value");
  const predictionFill = document.getElementById("prediction-fill");
  const predictionDetail = document.getElementById("prediction-detail");
  const predictionWarning = document.getElementById("prediction-warning");
  const compareList = document.getElementById("prediction-compare");
  const modelSelect = document.getElementById("model-select");
  let predictionTimer = null;
  let predictionRequest = 0;
  let lastPrediction = null;

  function syncRange(input) {
    const output = document.getElementById(`${input.id}-out`);
    if (output) output.textContent = `${input.value}${input.dataset.unit || ""}`;
    const min = Number(input.min);
    const max = Number(input.max);
    const value = Number(input.value);
    input.style.setProperty("--value", `${((value - min) / (max - min)) * 100}%`);
  }

  document.querySelectorAll('input[type="range"]').forEach((input) => {
    syncRange(input);
    input.addEventListener("input", () => syncRange(input));
  });

  function readPredictionForm() {
    const data = new FormData(form);
    return {
      demand: data.get("demand"),
      supply: data.get("supply"),
      temp_c: data.get("temp_c"),
      rain: data.get("rain"),
      day_of_week: data.get("day_of_week"),
    };
  }

  function showPredictionWarning(message) {
    predictionWarning.textContent = message || "";
    predictionWarning.hidden = !message;
  }

  function renderPrediction() {
    if (!lastPrediction) return;
    const selected = modelSelect.value;
    const chosen = lastPrediction.predictions[selected] || Object.values(lastPrediction.predictions)[0];
    if (!chosen) return;

    predictionValue.textContent = Number(chosen.multiplier).toFixed(2);
    const position = ((Number(chosen.multiplier) - 1) / (1.8 - 1)) * 100;
    predictionFill.style.width = `${Math.min(100, Math.max(0, position))}%`;
    predictionDetail.textContent = `Demand is ${Number(lastPrediction.ratio).toFixed(2)}× the available supply.`;
    compareList.replaceChildren();

    Object.entries(lastPrediction.predictions).forEach(([key, result]) => {
      const item = document.createElement("li");
      if (key === selected) item.classList.add("current");
      const label = document.createElement("span");
      label.textContent = result.label;
      const value = document.createElement("span");
      value.textContent = `×${Number(result.multiplier).toFixed(2)}`;
      item.append(label, value);
      compareList.append(item);
    });
    showPredictionWarning(lastPrediction.warning);
  }

  async function predict() {
    const request = ++predictionRequest;
    try {
      const response = await fetch("/predict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(readPredictionForm()),
      });
      const data = await response.json();
      if (request !== predictionRequest) return;
      if (!response.ok) throw new Error(data.error || "Could not estimate this scenario.");
      lastPrediction = data;
      renderPrediction();
    } catch (error) {
      if (request !== predictionRequest) return;
      predictionValue.textContent = "—";
      predictionDetail.textContent = error.message;
      showPredictionWarning("The saved models could not be reached. Check that the Flask app is running and the model files are present.");
    }
  }

  function schedulePrediction() {
    window.clearTimeout(predictionTimer);
    predictionTimer = window.setTimeout(predict, 130);
  }

  form.addEventListener("input", schedulePrediction);
  form.addEventListener("change", (event) => {
    if (event.target.name === "model") renderPrediction();
    else schedulePrediction();
  });
  form.addEventListener("submit", (event) => event.preventDefault());

  document.querySelectorAll("[data-use-model]").forEach((button) => {
    button.addEventListener("click", () => {
      modelSelect.value = button.dataset.useModel;
      renderPrediction();
      document.getElementById("lab").scrollIntoView({ behavior: "smooth" });
      modelSelect.focus({ preventScroll: true });
    });
  });

  /* ------------------ Live model response graph ------------------ */
  const svg = document.getElementById("curve-chart");
  const chartWrap = svg.parentElement;
  const chartTooltip = document.getElementById("curve-tooltip");
  const chartLegend = document.getElementById("curve-legend");
  const chartMessage = document.getElementById("curve-message");
  const importanceContainer = document.getElementById("importance-chart");
  const SVG_NS = "http://www.w3.org/2000/svg";
  const VIEW = { width: 900, height: 420, left: 72, right: 22, top: 20, bottom: 55 };
  const COLORS = { linear: "#ef8964", svr: "#789b37", tree: "#83a7dc" };
  let chartTimer = null;
  let chartRequest = 0;
  let activeChart = null;

  function svgElement(name, attributes = {}, text = "") {
    const node = document.createElementNS(SVG_NS, name);
    Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, String(value)));
    if (text) node.textContent = text;
    return node;
  }

  function renderLegend(curves) {
    chartLegend.replaceChildren();
    curves.forEach((series) => {
      const item = document.createElement("span");
      item.className = "legend-item";
      const swatch = document.createElement("i");
      swatch.className = "legend-swatch";
      swatch.style.background = COLORS[series.key] || "#aaaaaa";
      const label = document.createElement("span");
      label.textContent = series.label;
      item.append(swatch, label);
      chartLegend.append(item);
    });
  }

  function drawChart(data) {
    const curves = data.curves || [];
    if (!curves.length) throw new Error("No saved model curves are available.");
    const allValues = curves.flatMap((series) => series.values.map((point) => Number(point.multiplier)));
    const minRatio = Number(data.context.ratio_min);
    const maxRatio = Number(data.context.ratio_max);
    const plotWidth = VIEW.width - VIEW.left - VIEW.right;
    const plotHeight = VIEW.height - VIEW.top - VIEW.bottom;
    const yMin = 1;
    const observedMax = Math.max(yMin, ...allValues);
    const yMax = observedMax <= yMin + 0.01 ? 1.2 : Math.ceil((observedMax + 0.08) * 5) / 5;
    const x = (ratio) => VIEW.left + ((ratio - minRatio) / (maxRatio - minRatio)) * plotWidth;
    const y = (multiplier) => VIEW.top + ((yMax - multiplier) / (yMax - yMin)) * plotHeight;

    svg.replaceChildren();
    svg.setAttribute("viewBox", `0 0 ${VIEW.width} ${VIEW.height}`);
    svg.append(svgElement("title", {}, "Predicted surge multiplier across demand-to-supply ratios"));
    svg.append(svgElement("desc", {}, "Live predictions from every saved model. Temperature, rain, day type and driver supply are held at the selected scenario values."));

    const ySteps = 4;
    for (let step = 0; step <= ySteps; step += 1) {
      const value = yMin + ((yMax - yMin) * step) / ySteps;
      const py = y(value);
      svg.append(svgElement("line", { x1: VIEW.left, y1: py, x2: VIEW.width - VIEW.right, y2: py, class: "chart-gridline" }));
      svg.append(svgElement("text", { x: VIEW.left - 12, y: py + 4, "text-anchor": "end", class: "chart-axis-label" }, `${value.toFixed(1)}×`));
    }

    [0.2, 0.6, 1.0, 1.4, 1.8].forEach((ratio) => {
      const px = x(ratio);
      svg.append(svgElement("line", { x1: px, y1: VIEW.top, x2: px, y2: VIEW.height - VIEW.bottom, class: "chart-gridline" }));
      svg.append(svgElement("text", { x: px, y: VIEW.height - VIEW.bottom + 23, "text-anchor": "middle", class: "chart-axis-label" }, `${ratio.toFixed(1)}×`));
    });

    svg.append(svgElement("line", { x1: VIEW.left, y1: VIEW.top, x2: VIEW.left, y2: VIEW.height - VIEW.bottom, class: "chart-axis" }));
    svg.append(svgElement("line", { x1: VIEW.left, y1: VIEW.height - VIEW.bottom, x2: VIEW.width - VIEW.right, y2: VIEW.height - VIEW.bottom, class: "chart-axis" }));
    svg.append(svgElement("text", { x: 17, y: VIEW.top + plotHeight / 2, transform: `rotate(-90 17 ${VIEW.top + plotHeight / 2})`, "text-anchor": "middle", class: "chart-axis-caption" }, "MULTIPLIER"));
    svg.append(svgElement("text", { x: VIEW.left + plotWidth / 2, y: VIEW.height - 8, "text-anchor": "middle", class: "chart-axis-caption" }, "DEMAND / SUPPLY"));

    const lineGroup = svgElement("g");
    curves.forEach((series) => {
      const points = series.values;
      const pathData = points.map((point, index) => `${index === 0 ? "M" : "L"}${x(Number(point.ratio)).toFixed(2)},${y(Number(point.multiplier)).toFixed(2)}`).join(" ");
      lineGroup.append(svgElement("path", { d: pathData, class: "chart-line", stroke: COLORS[series.key] || "#888888" }));
      const sampleStep = Math.max(1, Math.floor(points.length / 7));
      points.forEach((point, index) => {
        if (index % sampleStep === 0 || index === points.length - 1) {
          lineGroup.append(svgElement("circle", { cx: x(Number(point.ratio)), cy: y(Number(point.multiplier)), r: 3.2, fill: COLORS[series.key] || "#888888", class: "chart-dot" }));
        }
      });
    });
    svg.append(lineGroup);

    const hoverLine = svgElement("line", { x1: VIEW.left, y1: VIEW.top, x2: VIEW.left, y2: VIEW.height - VIEW.bottom, class: "chart-hover-line", visibility: "hidden" });
    const hoverDots = svgElement("g");
    svg.append(hoverLine, hoverDots);
    activeChart = { curves, x, y, minRatio, maxRatio, hoverLine, hoverDots, plotWidth };
    renderLegend(curves);

    const context = data.context;
    const weather = Number(context.rain) ? "rain" : "dry weather";
    const day = Number(context.weekend) ? "weekend" : "weekday";
    chartMessage.classList.remove("error");
    chartMessage.textContent = `40 model-generated points · supply held at ${Number(context.supply).toFixed(0)} · ${Number(context.temp_c).toFixed(0)} °C · ${weather} · ${day}. This is inference, not a test-set score.`;
    updateImportance(data.importance || []);
  }

  function updateImportance(rows) {
    importanceContainer.replaceChildren();
    if (!rows.length) {
      const note = document.createElement("p");
      note.className = "chart-message";
      note.textContent = "No saved decision-tree feature-importance vector is available.";
      importanceContainer.append(note);
      return;
    }
    const max = Math.max(...rows.map((row) => Number(row.value)), 0.0001);
    rows.forEach((row) => {
      const line = document.createElement("div");
      line.className = "importance-row";
      const name = document.createElement("span");
      name.className = "importance-name";
      name.textContent = row.feature;
      const track = document.createElement("span");
      track.className = "importance-track";
      const fill = document.createElement("span");
      fill.className = "importance-fill";
      fill.style.width = `${(Number(row.value) / max) * 100}%`;
      track.append(fill);
      const value = document.createElement("span");
      value.className = "importance-value";
      value.textContent = `${(Number(row.value) * 100).toFixed(1)}%`;
      line.append(name, track, value);
      importanceContainer.append(line);
    });
  }

  function showChartTooltip(index, clientX, clientY) {
    if (!activeChart) return;
    const { curves, x, y, hoverLine, hoverDots } = activeChart;
    const first = curves[0].values[index];
    if (!first) return;
    const px = x(Number(first.ratio));
    hoverLine.setAttribute("x1", String(px));
    hoverLine.setAttribute("x2", String(px));
    hoverLine.setAttribute("visibility", "visible");
    hoverDots.replaceChildren();
    const rows = [`${Number(first.ratio).toFixed(2)}× demand / supply`];
    curves.forEach((series) => {
      const point = series.values[index];
      if (!point) return;
      hoverDots.append(svgElement("circle", { cx: px, cy: y(Number(point.multiplier)), r: 5, fill: COLORS[series.key] || "#888888", class: "chart-dot" }));
      rows.push(`${series.label}: ×${Number(point.multiplier).toFixed(2)}`);
    });
    chartTooltip.textContent = rows.join("\n");
    chartTooltip.hidden = false;
    chartTooltip.style.whiteSpace = "pre-line";
    const wrapRect = chartWrap.getBoundingClientRect();
    const left = Math.max(7, Math.min(wrapRect.width - 220, clientX - wrapRect.left + 12));
    const top = Math.max(5, Math.min(wrapRect.height - 100, clientY - wrapRect.top - 35));
    chartTooltip.style.left = `${left}px`;
    chartTooltip.style.top = `${top}px`;
  }

  function hideChartTooltip() {
    chartTooltip.hidden = true;
    if (activeChart) {
      activeChart.hoverLine.setAttribute("visibility", "hidden");
      activeChart.hoverDots.replaceChildren();
    }
  }

  svg.addEventListener("pointermove", (event) => {
    if (!activeChart || !activeChart.curves.length) return;
    const rect = svg.getBoundingClientRect();
    const viewX = ((event.clientX - rect.left) / rect.width) * VIEW.width;
    const fraction = (viewX - VIEW.left) / activeChart.plotWidth;
    const count = activeChart.curves[0].values.length;
    const index = Math.max(0, Math.min(count - 1, Math.round(fraction * (count - 1))));
    showChartTooltip(index, event.clientX, event.clientY);
  });
  svg.addEventListener("pointerleave", hideChartTooltip);

  function chartInputs() {
    return {
      supply: document.getElementById("curve-supply").value,
      temp_c: document.getElementById("curve-temp").value,
      rain: document.querySelector('[data-rain].selected')?.dataset.rain || "0",
      weekend: document.querySelector('[data-weekend].selected')?.dataset.weekend || "0",
    };
  }

  async function loadCurve() {
    const request = ++chartRequest;
    const params = new URLSearchParams(chartInputs());
    chartMessage.classList.remove("error");
    chartMessage.textContent = "Recomputing the saved-model response curves…";
    try {
      const response = await fetch(`/curve?${params.toString()}`);
      const data = await response.json();
      if (request !== chartRequest) return;
      if (!response.ok) throw new Error(data.error || "Unable to calculate the model response curve.");
      drawChart(data);
    } catch (error) {
      if (request !== chartRequest) return;
      chartMessage.classList.add("error");
      chartMessage.textContent = error.message;
    }
  }

  function scheduleCurve() {
    window.clearTimeout(chartTimer);
    chartTimer = window.setTimeout(loadCurve, 180);
  }

  ["curve-supply", "curve-temp"].forEach((id) => {
    document.getElementById(id).addEventListener("input", (event) => {
      syncRange(event.currentTarget);
      scheduleCurve();
    });
  });
  document.querySelectorAll("[data-rain], [data-weekend]").forEach((button) => {
    button.addEventListener("click", () => {
      const group = button.hasAttribute("data-rain") ? "data-rain" : "data-weekend";
      document.querySelectorAll(`[${group}]`).forEach((option) => {
        const selected = option === button;
        option.classList.toggle("selected", selected);
        option.setAttribute("aria-pressed", String(selected));
      });
      scheduleCurve();
    });
  });

  loadCurve();
  predict();
})();
