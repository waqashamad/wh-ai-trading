
const headers = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

function reply(statusCode, data) {
  return {
    statusCode,
    headers,
    body: JSON.stringify(data)
  };
}

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") {
    return reply(200, { ok: true });
  }

  if (event.httpMethod !== "GET") {
    return reply(405, {
      ok: false,
      error: "Only GET requests are allowed"
    });
  }

  try {
    const params = event.queryStringParameters || {};

    const symbol = String(params.symbol || "BTCUSDT").toUpperCase();
    let interval = String(params.interval || "1m");
    const market = String(params.market || "spot").toLowerCase();

    if (!/^[A-Z0-9]{5,20}$/.test(symbol)) {
      return reply(400, { ok: false, error: "Invalid symbol" });
    }

    if (!["spot", "futures"].includes(market)) {
      return reply(400, { ok: false, error: "Invalid market type" });
    }

    const allowedIntervals = [
      "1m", "3m", "5m", "15m", "30m",
      "1h", "2h", "4h", "6h", "8h",
      "12h", "1d", "3d", "1w", "1M"
    ];

    let intervalNote = null;

    if (["5s", "15s", "30s"].includes(interval)) {
      intervalNote = "اس وقت 5، 15 اور 30 سیکنڈ کا ڈیٹا دستیاب نہیں؛ 1 منٹ کا ڈیٹا استعمال ہو رہا ہے۔";
      interval = "1m";
    }

    if (interval === "24h") {
      interval = "1d";
      intervalNote = "24h کے لیے 1 دن کا کینڈل ڈیٹا استعمال ہو رہا ہے۔";
    }

    if (!allowedIntervals.includes(interval)) {
      return reply(400, { ok: false, error: "Unsupported interval" });
    }

    const isFutures = market === "futures";

    const baseUrl = isFutures
      ? "https://fapi.binance.com"
      : "https://api.binance.com";

    const tickerPath = isFutures
      ? "/fapi/v1/ticker/24hr"
      : "/api/v3/ticker/24hr";

    const candlesPath = isFutures
      ? "/fapi/v1/klines"
      : "/api/v3/klines";

    async function getJson(url) {
      const response = await fetch(url, {
        headers: { "Accept": "application/json" }
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data && data.msg
            ? data.msg
            : `Market API error: ${response.status}`
        );
      }

      return data;
    }

    const tickerUrl =
      `${baseUrl}${tickerPath}?symbol=${encodeURIComponent(symbol)}`;

    const candlesUrl =
      `${baseUrl}${candlesPath}?symbol=${encodeURIComponent(symbol)}` +
      `&interval=${encodeURIComponent(interval)}&limit=100`;

    const [tickerRaw, candlesRaw] = await Promise.all([
      getJson(tickerUrl),
      (async () => {
        try {
          return await getJson(candlesUrl);
        } catch (error) {
          if (isFutures) throw error;

          const fallbackUrl =
            `https://data-api.binance.vision/api/v3/klines` +
            `?symbol=${encodeURIComponent(symbol)}` +
            `&interval=${encodeURIComponent(interval)}&limit=100`;

          return await getJson(fallbackUrl);
        }
      })()
    ]);

    const candles = candlesRaw.map((c) => ({
      time: Number(c[0]),
      open: Number(c[1]),
      high: Number(c[2]),
      low: Number(c[3]),
      close: Number(c[4]),
      volume: Number(c[5]),
      closeTime: Number(c[6])
    }));

    const ticker = {
      symbol: tickerRaw.symbol,
      price: Number(tickerRaw.lastPrice),
      lastPrice: Number(tickerRaw.lastPrice),
      change: Number(tickerRaw.priceChange),
      changePercent: Number(tickerRaw.priceChangePercent),
      high: Number(tickerRaw.highPrice),
      low: Number(tickerRaw.lowPrice),
      volume: Number(tickerRaw.volume),
      quoteVolume: Number(tickerRaw.quoteVolume)
    };

    let futures = null;

    if (isFutures) {
      try {
        const premiumUrl =
          `https://fapi.binance.com/fapi/v1/premiumIndex` +
          `?symbol=${encodeURIComponent(symbol)}`;

        const premium = await getJson(premiumUrl);

        futures = {
          markPrice: Number(premium.markPrice),
          indexPrice: Number(premium.indexPrice),
          fundingRate: Number(premium.lastFundingRate),
          nextFundingTime: Number(premium.nextFundingTime)
        };
      } catch (error) {
        futures = { error: error.message };
      }
    }

    return reply(200, {
      ok: true,
      source: "Binance",
      market,
      symbol,
      interval,
      intervalNote,
      ticker,
      candles,
      futures,
      updatedAt: new Date().toISOString()
    });

  } catch (error) {
    return reply(502, {
      ok: false,
      error: error.message || "Market data could not be loaded"
    });
  }
};
