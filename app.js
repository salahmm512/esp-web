(() => {
  "use strict";

  const REQUEST_TIMEOUT_MS = 4000;

  const state = {
    connected: false,
    demoMode: false,
    a: 0,
    b: 0,
    s0: 0,
    s1: 0,
    s2: 0,
    s3: 0,
    cin: 0,
  };

  // DOM elements
  const espIpInput = document.getElementById("espIpInput");
  const connectBtn = document.getElementById("connectBtn");
  const demoModeToggle = document.getElementById("demoModeToggle");
  const connectionBadge = document.getElementById("connectionBadge");
  const connectionText = document.getElementById("connectionText");
  const connectionHint = document.getElementById("connectionHint");

  const inputA = document.getElementById("inputA");
  const rangeA = document.getElementById("rangeA");
  const binA = document.getElementById("binA");
  const bitsA = document.getElementById("bitsA");

  const inputB = document.getElementById("inputB");
  const rangeB = document.getElementById("rangeB");
  const binB = document.getElementById("binB");
  const bitsB = document.getElementById("bitsB");

  const opPreset = document.getElementById("opPreset");
  const bitToggles = document.querySelectorAll(".bit-toggle");
  const sSummary = document.getElementById("sSummary");
  const cinSummary = document.getElementById("cinSummary");

  const resetBtn = document.getElementById("resetBtn");
  const sendBtn = document.getElementById("sendBtn");

  const outputDecimal = document.getElementById("outputDecimal");
  const outputBinary = document.getElementById("outputBinary");
  const outputHex = document.getElementById("outputHex");
  const lastReadTime = document.getElementById("lastReadTime");

  const ledMap = {
    f0: document.getElementById("ledF0"),
    f1: document.getElementById("ledF1"),
    f2: document.getElementById("ledF2"),
    f3: document.getElementById("ledF3"),
    cout: document.getElementById("ledCout"),
  };

  const logList = document.getElementById("logList");
  const clearLogBtn = document.getElementById("clearLogBtn");

  // Restore saved IP if available
  try {
    const savedIp = localStorage.getItem("esp32_alu_ip");
    if (savedIp) espIpInput.value = savedIp;
  } catch {
    // Ignore storage errors
  }

  function clamp4Bit(val) {
    const n = Number.parseInt(val, 10);
    if (Number.isNaN(n)) return 0;
    return Math.min(15, Math.max(0, n));
  }

  function to4BitBin(n) {
    return (n & 0x0f).toString(2).padStart(4, "0");
  }

  function getSelectValue() {
    return (state.s3 << 3) | (state.s2 << 2) | (state.s1 << 1) | state.s0;
  }

  function normalizeBaseUrl(raw) {
    let text = raw.trim();
    if (!text) return "";
    if (!/^https?:\/\//i.test(text)) {
      text = `http://${text}`;
    }
    return text.replace(/\/+$/, "");
  }

  function setConnectionStatus(status, label, hintText) {
    connectionBadge.dataset.state = status;
    connectionText.textContent = label;
    if (hintText) {
      connectionHint.innerHTML = hintText;
    }
  }

  function addLog(message, type = "info") {
    const li = document.createElement("li");
    if (type === "error") li.classList.add("error");
    if (type === "ok") li.classList.add("ok");
    const time = new Date().toLocaleTimeString("en-GB", { hour12: false });
    li.textContent = `[${time}] ${message}`;
    logList.prepend(li);
    while (logList.children.length > 30) {
      logList.removeChild(logList.lastChild);
    }
  }

  function renderOperand(which, val) {
    const bin = to4BitBin(val);
    if (which === "a") {
      state.a = val;
      inputA.value = val;
      rangeA.value = val;
      binA.textContent = bin;
      updateBitChips(bitsA, val);
    } else {
      state.b = val;
      inputB.value = val;
      rangeB.value = val;
      binB.textContent = bin;
      updateBitChips(bitsB, val);
    }
  }

  function updateBitChips(container, val) {
    const chips = container.querySelectorAll(".bit-chip");
    // Chips are ordered MSB (bit 3) -> LSB (bit 0)
    chips.forEach((chip, idx) => {
      const bitPos = 3 - idx;
      const bitVal = (val >> bitPos) & 1;
      chip.querySelector("b").textContent = String(bitVal);
      chip.classList.toggle("active", bitVal === 1);
    });
  }

  function renderControlLines() {
    bitToggles.forEach((btn) => {
      const key = btn.dataset.bit;
      const active = state[key] === 1;
      btn.setAttribute("aria-pressed", String(active));
      btn.querySelector(".bit-val").textContent = active ? "1" : "0";
    });

    const sVal = getSelectValue();
    const sBin = to4BitBin(sVal);
    sSummary.textContent = `${sBin} (${sVal})`;
    cinSummary.textContent = String(state.cin);

    const matchingOption = Array.from(opPreset.options).find(
      (opt) => opt.value === sBin
    );
    opPreset.value = matchingOption ? sBin : "";
  }

  function setLed(el, bitVal) {
    const isOn = Number(bitVal) === 1;
    el.dataset.on = String(isOn);
    el.querySelector(".led-state").textContent = isOn ? "1" : "0";
  }

  function renderOutputs(data) {
    const f0 = (data.f0 ?? (data.f & 1)) ? 1 : 0;
    const f1 = (data.f1 ?? ((data.f >> 1) & 1)) ? 1 : 0;
    const f2 = (data.f2 ?? ((data.f >> 2) & 1)) ? 1 : 0;
    const f3 = (data.f3 ?? ((data.f >> 3) & 1)) ? 1 : 0;
    const cout = Number(data.cout) ? 1 : 0;

    const fVal = (f3 << 3) | (f2 << 2) | (f1 << 1) | f0;

    setLed(ledMap.f0, f0);
    setLed(ledMap.f1, f1);
    setLed(ledMap.f2, f2);
    setLed(ledMap.f3, f3);
    setLed(ledMap.cout, cout);

    outputDecimal.textContent = String(fVal);
    outputBinary.textContent = `${f3}${f2}${f1}${f0}`;
    outputHex.textContent = `0x${fVal.toString(16).toUpperCase()}`;
    lastReadTime.textContent = `آخر قراءة: ${new Date().toLocaleTimeString("ar-EG")}`;
  }

  async function fetchWithTimeout(url, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  // Local 4-bit ALU simulator for Demo Mode (matches common 74181-style arithmetic/logic ops)
  function simulateLocalAlu({ a, b, s, cin }) {
    let f = 0;
    let cout = 0;
    switch (s) {
      case 0: // A + Cin
        f = (a + cin) & 0x0f;
        cout = a + cin > 15 ? 1 : 0;
        break;
      case 1: // (A | B) + Cin
        f = ((a | b) + cin) & 0x0f;
        cout = (a | b) + cin > 15 ? 1 : 0;
        break;
      case 6: // A - B - !Cin
      case 2: {
        const res = a + (b ^ 0x0f) + cin;
        f = res & 0x0f;
        cout = res > 15 ? 1 : 0;
        break;
      }
      case 9: // A + B + Cin
        f = (a + b + cin) & 0x0f;
        cout = a + b + cin > 15 ? 1 : 0;
        break;
      case 10: // B
        f = b & 0x0f;
        break;
      case 11: // A & B
        f = a & b;
        break;
      case 14: // A | B
        f = a | b;
        break;
      case 15: // A ^ B
        f = a ^ b;
        break;
      default:
        f = (a + b + cin) & 0x0f;
        cout = a + b + cin > 15 ? 1 : 0;
        break;
    }
    return {
      ok: true,
      a,
      b,
      s,
      cin,
      f,
      f0: f & 1,
      f1: (f >> 1) & 1,
      f2: (f >> 2) & 1,
      f3: (f >> 3) & 1,
      cout,
    };
  }

  async function handleConnect() {
    if (state.demoMode) {
      state.connected = true;
      setConnectionStatus("demo", "وضع المحاكاة نشط", "تعمل الواجهة الآن في وضع المحاكاة المحلية بدون ESP32.");
      addLog("Connected in local Demo Mode.", "ok");
      return;
    }

    const baseUrl = normalizeBaseUrl(espIpInput.value);
    if (!baseUrl) {
      addLog("Please enter a valid ESP32 IP address.", "error");
      return;
    }

    try {
      localStorage.setItem("esp32_alu_ip", espIpInput.value.trim());
    } catch {
      // Ignore storage errors
    }

    connectBtn.disabled = true;
    setConnectionStatus("connecting", "جاري الاتصال...", `جاري فحص الاتصال مع <code>${baseUrl}</code>...`);

    try {
      const res = await fetchWithTimeout(`${baseUrl}/ping`, { method: "GET" });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      state.connected = true;
      setConnectionStatus(
        "connected",
        "متصل بالـ ESP32",
        `متصل بنجاح مع <code>${data.ip || baseUrl}</code> (${data.device || "ESP32-ALU"}).`
      );
      addLog(`Connected to ${baseUrl} (${data.device || "ESP32"})`, "ok");

      if (typeof data.f === "number") {
        renderOutputs(data);
      }
    } catch (err) {
      state.connected = false;
      setConnectionStatus(
        "disconnected",
        "فشل الاتصال",
        `تعذر الوصول إلى <code>${baseUrl}</code>. تأكد من اتصالك بنفس شبكة Wi-Fi وأن كود الـ ESP32 يعمل.`
      );
      addLog(`Connect failed (${baseUrl}): ${err.message}`, "error");
    } finally {
      connectBtn.disabled = false;
    }
  }

  async function handleSend() {
    const s = getSelectValue();
    const payload = {
      a: state.a,
      b: state.b,
      s,
      s0: state.s0,
      s1: state.s1,
      s2: state.s2,
      s3: state.s3,
      cin: state.cin,
    };

    if (state.demoMode) {
      const sim = simulateLocalAlu(payload);
      renderOutputs(sim);
      addLog(
        `[DEMO] Sent A=${payload.a} B=${payload.b} S=${to4BitBin(s)} Cin=${payload.cin} -> F=${to4BitBin(sim.f)} (${sim.f}) Cout=${sim.cout}`,
        "ok"
      );
      return;
    }

    const baseUrl = normalizeBaseUrl(espIpInput.value);
    if (!baseUrl) {
      addLog("Enter ESP32 IP before sending.", "error");
      return;
    }

    sendBtn.disabled = true;
    sendBtn.textContent = "جاري الإرسال والقراءة...";

    try {
      const params = new URLSearchParams({
        a: String(payload.a),
        b: String(payload.b),
        s: String(payload.s),
        cin: String(payload.cin),
      });

      const res = await fetchWithTimeout(`${baseUrl}/alu?${params.toString()}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = await res.json();
      if (!state.connected) {
        state.connected = true;
        setConnectionStatus("connected", "متصل بالـ ESP32", `متصل مع <code>${baseUrl}</code>.`);
      }

      renderOutputs(data);
      const fDec =
        ((data.f3 ?? ((data.f >> 3) & 1)) << 3) |
        ((data.f2 ?? ((data.f >> 2) & 1)) << 2) |
        ((data.f1 ?? ((data.f >> 1) & 1)) << 1) |
        (data.f0 ?? (data.f & 1));
      addLog(
        `Sent A=${payload.a} B=${payload.b} S=${to4BitBin(s)} Cin=${payload.cin} -> F=${to4BitBin(fDec)} (${fDec}) Cout=${data.cout}`,
        "ok"
      );
    } catch (err) {
      addLog(`Send failed: ${err.message}`, "error");
      setConnectionStatus(
        "disconnected",
        "انقطع الاتصال",
        `تعذر إرسال القيم إلى <code>${baseUrl}</code>. تأكد من الاتصال بالشبكة واضغط Connect.`
      );
      state.connected = false;
    } finally {
      sendBtn.disabled = false;
      sendBtn.textContent = "Send — إرسال القيم للدائرة";
    }
  }

  // Event listeners
  connectBtn.addEventListener("click", handleConnect);
  espIpInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") handleConnect();
  });

  demoModeToggle.addEventListener("change", () => {
    state.demoMode = demoModeToggle.checked;
    if (state.demoMode) {
      state.connected = true;
      setConnectionStatus("demo", "وضع المحاكاة نشط", "تعمل الواجهة الآن في وضع المحاكاة المحلية بدون ESP32.");
      addLog("Switched to Demo Mode.", "info");
    } else {
      state.connected = false;
      setConnectionStatus("disconnected", "غير متصل", "اضغط <strong>Connect</strong> للاتصال بالـ ESP32 عبر Wi-Fi.");
      addLog("Demo Mode disabled.", "info");
    }
  });

  inputA.addEventListener("input", () => renderOperand("a", clamp4Bit(inputA.value)));
  rangeA.addEventListener("input", () => renderOperand("a", clamp4Bit(rangeA.value)));
  inputB.addEventListener("input", () => renderOperand("b", clamp4Bit(inputB.value)));
  rangeB.addEventListener("input", () => renderOperand("b", clamp4Bit(rangeB.value)));

  document.querySelectorAll(".step-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.target;
      const delta = Number.parseInt(btn.dataset.delta, 10);
      if (target === "inputA") {
        renderOperand("a", clamp4Bit(state.a + delta));
      } else {
        renderOperand("b", clamp4Bit(state.b + delta));
      }
    });
  });

  bitToggles.forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.bit;
      state[key] = state[key] === 1 ? 0 : 1;
      renderControlLines();
    });
  });

  opPreset.addEventListener("change", () => {
    const val = opPreset.value;
    if (!val || val.length !== 4) return;
    state.s3 = Number(val[0]);
    state.s2 = Number(val[1]);
    state.s1 = Number(val[2]);
    state.s0 = Number(val[3]);
    renderControlLines();
  });

  resetBtn.addEventListener("click", () => {
    renderOperand("a", 0);
    renderOperand("b", 0);
    state.s0 = 0;
    state.s1 = 0;
    state.s2 = 0;
    state.s3 = 0;
    state.cin = 0;
    renderControlLines();
  });

  sendBtn.addEventListener("click", handleSend);

  clearLogBtn.addEventListener("click", () => {
    logList.innerHTML = "";
  });

  // Initial render
  renderOperand("a", 0);
  renderOperand("b", 0);
  renderControlLines();
})();
