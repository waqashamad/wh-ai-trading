
const $ = id => document.getElementById(id);

let candles = [];
let ticker = null;
let screenStream = null;
let balance = 10000;
let trades = [];
let marketPayload = null;
let refreshTimer = null;

const API = "/.netlify/functions";

const fmt = n => Number(n || 0).toLocaleString("en-US", {
  maximumFractionDigits: 8
});

function setStatus(text, ok = true) {
  $("connection").textContent = text;
  $("connection").style.color = ok ? "#39f59b" : "#ff6578";
}

async function checkServer() {
  try {
    const r = await fetch(`${API}/health`);
    const d = await r.json();

    $("serverStatus").textContent =
      d.ok ? "SERVER ONLINE" : "SERVER ERROR";

    $("serverStatus").style.color =
      d.ok ? "#39f59b" : "#ff6578";
  } catch {
    $("serverStatus").textContent = "SERVER OFFLINE";
  }
}

async function loadMarket() {
  const symbol = $("symbol").value;
  const interval = $("interval").value;
  const market = $("marketType").value;

  $("chartTitle").textContent =
    `${symbol} · ${interval} · ${market.toUpperCase()}`;

  $("chartMessage").classList.remove("hidden");
  $("chartMessage").textContent = "Loading CoinGecko market data…";

  try {
    const url =
      `${API}/market?symbol=${encodeURIComponent(symbol)}` +
      `&interval=${encodeURIComponent(interval)}` +
      `&market=${encodeURIComponent(market)}`;

    const r = await fetch(url);
    const d = await r.json();

    if (!r.ok || !d.ok) {
      throw Error(d.error || "Market unavailable");
    }

    marketPayload = d;

    const raw = d.ticker || {};

    ticker = {
      price: Number(raw.lastPrice),
      changePercent: Number(raw.priceChangePercent),
      high: Number(raw.highPrice),
      low: Number(raw.lowPrice),
      quoteVolume: Number(raw.quoteVolume || raw.volume || 0)
    };

    candles = (d.candles || []).map(c => ({
      time: Number(c[0]),
      open: Number(c[1]),
      high: Number(c[2]),
      low: Number(c[3]),
      close: Number(c[4]),
      volume: Number(c[5] || 0)
    }));

    if (!candles.length || !Number.isFinite(ticker.price)) {
      throw Error("CoinGecko returned incomplete market data.");
    }

    $("price").textContent = fmt(ticker.price);

    const ch = ticker.changePercent;

    $("change").textContent =
      `${ch >= 0 ? "+" : ""}${ch.toFixed(2)}%`;

    $("change").classList.toggle("negative", ch < 0);

    $("high").textContent = fmt(ticker.high);
    $("low").textContent = fmt(ticker.low);
    $("volume").textContent = fmt(ticker.quoteVolume);

    $("chartMessage").classList.add("hidden");

    drawChart();
    calcIndicators();

    if (market === "futures") {
      $("funding").textContent = "Not provided by CoinGecko";
      $("openInterest").textContent = "Not provided by CoinGecko";
      $("futuresChange").textContent = ch.toFixed(2) + "%";
    } else {
      $("funding").textContent = "Select Futures";
      $("openInterest").textContent = "Select Futures";
      $("futuresChange").textContent = "—";
    }

    setStatus("COINGECKO CONNECTED");

  } catch (e) {
    $("chartMessage").textContent = e.message;
    setStatus("MARKET ERROR", false);
  }
}

function drawChart() {
  const c = $("chart");
  const ctx = c.getContext("2d");

  const w = c.clientWidth;
  const h = c.clientHeight;
  const dpr = window.devicePixelRatio || 1;

  c.width = w * dpr;
  c.height = h * dpr;

  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  if (!candles.length) return;

  let max = Math.max(...candles.map(x => x.high));
  let min = Math.min(...candles.map(x => x.low));

  const pad = (max - min) * 0.08 || 1;

  max += pad;
  min -= pad;

  const y = v => h - 12 - (v - min) / (max - min) * (h - 24);

  const step = w / candles.length;
  const cw = Math.max(2, Math.min(8, step * 0.58));

  ctx.strokeStyle = "#173324";

  for (let i = 1; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(0, h * i / 4);
    ctx.lineTo(w, h * i / 4);
    ctx.stroke();
  }

  candles.forEach((d, i) => {
    const x = i * step + step / 2;

    ctx.strokeStyle = ctx.fillStyle =
      d.close >= d.open ? "#39f59b" : "#ff6578";

    ctx.beginPath();
    ctx.moveTo(x, y(d.high));
    ctx.lineTo(x, y(d.low));
    ctx.stroke();

    const a = y(d.open);
    const b = y(d.close);

    ctx.fillRect(
      x - cw / 2,
      Math.min(a, b),
      cw,
      Math.max(1, Math.abs(b - a))
    );
  });
}

function ema(a, p) {
  if (a.length < p) return null;

  const k = 2 / (p + 1);

  let v = a.slice(0, p).reduce((x, y) => x + y, 0) / p;

  for (let i = p; i < a.length; i++) {
    v = a[i] * k + v * (1 - k);
  }

  return v;
}

function calcIndicators() {
  const a = candles.map(x => x.close);
  const vol = candles.map(x => x.volume);

  if (a.length < 26) {
    $("trend").textContent = "Need more candles";
    return;
  }

  const e20 = ema(a, 20);
  const e50 = ema(a, 50);

  let gain = 0;
  let loss = 0;

  for (let i = a.length - 14; i < a.length; i++) {
    const d = a[i] - a[i - 1];

    if (d > 0) gain += d;
    else loss -= d;
  }

  const rsi = loss === 0
    ? 100
    : 100 - 100 / (1 + (gain / 14) / (loss / 14));

  const macd = (ema(a, 12) || 0) - (ema(a, 26) || 0);

  const score =
    (a.at(-1) > e20 ? 1 : 0) +
    (e20 > e50 ? 1 : 0) +
    (rsi > 50 ? 1 : 0) +
    (macd > 0 ? 1 : 0);

  const up = 30 + score * 10;

  $("trend").textContent =
    score >= 3 ? "Bullish bias" :
    score <= 1 ? "Bearish bias" :
    "Mixed / sideways";

  $("trend").style.color =
    score >= 3 ? "#39f59b" :
    score <= 1 ? "#ff6578" :
    "#f6c76b";

  $("rsi").textContent = rsi.toFixed(1);
  $("ema").textContent = `${fmt(e20)} / ${fmt(e50)}`;
  $("macd").textContent = macd >= 0 ? "Positive" : "Negative";

  const avg =
    vol.slice(-20).reduce((x, y) => x + y, 0) /
    Math.min(vol.length, 20);

  $("volSignal").textContent =
    vol.at(-1) > avg ? "Above average" : "Normal / low";

  $("upPct").textContent = up + "%";
  $("downPct").textContent = (100 - up) + "%";

  $("upBar").style.width = up + "%";
  $("downBar").style.width = (100 - up) + "%";
}

async function askAI(extra = {}) {
  const message = $("question").value.trim() ||
    `Analyze ${$("symbol").value} on ${$("interval").value}. Explain bullish and bearish reasons, risks and invalidation.`;

  if (!ticker && !extra.imageDataUrl) {
    $("aiAnswer").textContent = "Wait for market data to load first.";
    return;
  }

  $("askBtn").disabled = true;
  $("aiAnswer").textContent = "AI is analyzing…";

  try {
    const r = await fetch(`${API}/ai`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: $("provider").value,
        language: $("language").value,
        message,
        snapshot: marketPayload ? {
          ...marketPayload,
          indicators: {
            trend: $("trend").textContent,
            rsi: $("rsi").textContent,
            ema: $("ema").textContent,
            macd: $("macd").textContent,
            volume: $("volSignal").textContent
          }
        } : null,
        ...extra
      })
    });

    const d = await r.json();

    if (!r.ok || !d.ok) {
      throw Error(d.error || "AI request failed");
    }

    $("aiAnswer").textContent =
      d.answer +
      (d.screenAnalyzed ? "\n\n[Shared screen frame analyzed]" : "");

  } catch (e) {
    $("aiAnswer").textContent =
      "AI error: " + e.message +
      "\nCheck the selected provider API key in Netlify Environment variables.";
  } finally {
    $("askBtn").disabled = false;
  }
}

function voiceInput() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

  if (!SR) {
    $("aiAnswer").textContent =
      "Voice input is not supported in this browser. Type your question instead.";
    return;
  }

  const rec = new SR();

  rec.lang = $("language").value === "ur"
    ? "ur-PK"
    : $("language").value === "en"
      ? "en-US"
      : "ur-PK";

  rec.onresult = e => {
    $("question").value = e.results[0][0].transcript;
    askAI();
  };

  rec.onerror = () => {
    $("aiAnswer").textContent =
      "Microphone recognition failed. Check browser microphone permission.";
  };

  rec.start();
}

function speakAnswer() {
  const text = $("aiAnswer").textContent;

  if (!text || !("speechSynthesis" in window)) return;

  const u = new SpeechSynthesisUtterance(text);

  u.lang = $("language").value === "en" ? "en-US" : "ur-PK";

  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

async function startShare() {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    $("screenStatus").textContent =
      "Screen capture is not supported by this browser/device. Try a supported desktop browser or use an uploaded screenshot.";
    return;
  }

  try {
    screenStream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: false
    });

    $("screenPreview").srcObject = screenStream;
    $("analyzeScreenBtn").disabled = false;
    $("stopShareBtn").disabled = false;
    $("shareBtn").disabled = true;

    $("screenStatus").textContent =
      "Screen is being shared locally. Press Analyze Current Screen to send one still frame to your selected AI.";

    screenStream.getVideoTracks()[0].addEventListener("ended", stopShare);

  } catch (e) {
    $("screenStatus").textContent =
      "Screen sharing cancelled or unavailable: " + e.message;
  }
}

function stopShare() {
  if (screenStream) {
    screenStream.getTracks().forEach(t => t.stop());
  }

  screenStream = null;
  $("screenPreview").srcObject = null;
  $("analyzeScreenBtn").disabled = true;
  $("stopShareBtn").disabled = true;
  $("shareBtn").disabled = false;
  $("screenStatus").textContent = "Screen sharing stopped.";
}

async function analyzeScreen() {
  const v = $("screenPreview");

  if (!screenStream || !v.videoWidth) {
    $("screenStatus").textContent = "Start screen sharing first.";
    return;
  }

  const c = document.createElement("canvas");
  const scale = Math.min(1, 1280 / v.videoWidth);

  c.width = Math.round(v.videoWidth * scale);
  c.height = Math.round(v.videoHeight * scale);

  c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);

  const imageDataUrl = c.toDataURL("image/jpeg", 0.72);

  $("question").value =
    $("question").value.trim() ||
    "Analyze the shared screen. Describe only what is visible, explain the chart context and risks. Do not place trades.";

  await askAI({ imageDataUrl });
}

function demo(side) {
  const n = Number($("amount").value);

  if (!n || n <= 0 || n > balance) {
    $("demoStatus").textContent =
      "Enter a valid amount within virtual balance.";
    return;
  }

  balance -= n;

  $("balance").textContent =
    "$" + balance.toLocaleString("en-US", {
      minimumFractionDigits: 2
    });

  trades.unshift({
    side,
    n,
    price: ticker?.price || 0,
    symbol: $("symbol").value
  });

  $("tradeHistory").innerHTML = trades
    .slice(0, 6)
    .map(t => `
      <div class="trade-item">
        <span>${t.side} ${t.symbol}</span>
        <b>$${t.n} @ ${fmt(t.price)}</b>
      </div>
    `)
    .join("");

  $("demoStatus").textContent =
    "Demo entry recorded locally. No exchange order was sent.";
}

$("symbol").onchange = loadMarket;
$("interval").onchange = loadMarket;
$("marketType").onchange = loadMarket;

$("refreshBtn").onclick = loadMarket;
$("askBtn").onclick = () => askAI();
$("voiceBtn").onclick = voiceInput;
$("speakBtn").onclick = speakAnswer;

$("shareBtn").onclick = startShare;
$("stopShareBtn").onclick = stopShare;
$("analyzeScreenBtn").onclick = analyzeScreen;

$("demoBuy").onclick = () => demo("BUY / LONG");
$("demoSell").onclick = () => demo("SELL / SHORT");

window.addEventListener("resize", drawChart);

checkServer();
loadMarket();

// Refresh market data every 5 minutes to limit free API usage.
if (refreshTimer) clearInterval(refreshTimer);
refreshTimer = setInterval(loadMarket, 5 * 60 * 1000);
