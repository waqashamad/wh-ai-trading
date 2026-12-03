
const HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
};

function reply(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: HEADERS
  });
}

const INTERVALS = new Set([
  "1m", "3m", "5m", "15m", "30m",
  "1h", "2h", "4h", "6h", "8h",
  "12h", "1d", "3d", "1w", "1M"
]);

async function getJSON(url) {
  const response = await fetch(url, {
    headers: { "Accept": "application/json" }
  });

  const text = await response.text();

  let data;

  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("Binance returned an invalid response.");
  }

  if (!response.ok) {
    throw new Error(
      data.msg || data.message ||
      `Exchange request failed: HTTP ${response.status}`
    );
  }

  return data;
}

async function getSpotJSON(path, params) {
  const query = new URLSearchParams(params).toString();

  const hosts = [
    "https://api.binance.com",
    "https://data-api.binance.vision"
  ];

  let lastError;

  for (const host of hosts) {
    try {
      return await getJSON(`${host}${path}?${query}`);
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError || new Error("Spot market data unavailable.");
}

function normalizeCandles(rows) {
  if (!Array.isArray(rows)) {
    throw new Error("Invalid candle data received.");
  }

  return rows.map(k => ({
    time: Number(k[0]),
    open: Number(k[1]),
    high: Number(k[2]),
    low: Number(k[3]),
    close: Number(k[4]),
    volume: Number(k[5])
  }));
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      ...HEADERS,
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    }
  });
}

export async function onRequestGet({ request }) {
  try {
    const url = new URL(request.url);

    const symbol = (
      url.searchParams.get("symbol") || "BTCUSDT"
    ).toUpperCase().trim();

    const requestedInterval =
      url.searchParams.get("interval") || "1m";

    const market = (
      url.searchParams.get("market") || "spot"
    ).toLowerCase();

    // Validate trading pair
    if (!/^[A-Z0-9]{5,20}$/.test(symbol)) {
      return reply({
        ok: false,
        error: "Invalid cryptocurrency symbol."
      }, 400);
    }

    // Binance does not provide native second-based candles.
    // Map these requests to the smallest available candle.
    const intervalAliases = {
      "5s": "1m",
      "15s": "1m",
      "30s": "1m",
      "24h": "1d"
    };

    const interval =
      intervalAliases[requestedInterval] || requestedInterval;

    if (!INTERVALS.has(interval)) {
      return reply({
        ok: false,
        error: "Unsupported interval. Use 1m, 3m, 5m, 15m, 30m, 1h, 2h, 4h, 6h, 8h, 12h, 1d, 3d, 1w or 1M."
      }, 400);
    }

    if (!["spot", "futures"].includes(market)) {
      return reply({
        ok: false,
        error: "Market must be spot or futures."
      }, 400);
    }

    const params = {
      symbol,
      interval,
      limit: "100"
    };

    let tickerData;
    let candleData;
    let futuresData = null;

    if (market === "spot") {
      const results = await Promise.all([
        getSpotJSON("/api/v3/ticker/24hr", {
          symbol
        }),
        getSpotJSON("/api/v3/klines", params)
      ]);

      tickerData = results[0];
      candleData = results[1];

    } else {
      const base = "https://fapi.binance.com";

      const results = await Promise.all([
        getJSON(
          `${base}/fapi/v1/ticker/24hr?symbol=${symbol}`
        ),
        getJSON(
          `${base}/fapi/v1/klines?${new URLSearchParams(params)}`
        ),
        getJSON(
          `${base}/fapi/v1/premiumIndex?symbol=${symbol}`
        ),
        getJSON(
          `${base}/fapi/v1/openInterest?symbol=${symbol}`
        )
      ]);

      tickerData = results[0];
      candleData = results[1];

      futuresData = {
        fundingRate: Number(results[2].lastFundingRate),
        markPrice: Number(results[2].markPrice),
        indexPrice: Number(results[2].indexPrice),
        nextFundingTime: Number(results[2].nextFundingTime),
        openInterest: Number(results[3].openInterest)
      };
    }

    const ticker = {
      price: Number(tickerData.lastPrice),
      changePercent: Number(tickerData.priceChangePercent),
      high: Number(tickerData.highPrice),
      low: Number(tickerData.lowPrice),
      quoteVolume: Number(tickerData.quoteVolume)
    };

    if (!Number.isFinite(ticker.price)) {
      throw new Error("Exchange returned an invalid price.");
    }

    const result = {
      ok: true,
      source: "Binance",
      symbol,
      market,
      interval: requestedInterval,
      actualInterval: interval,
      intervalNote: interval !== requestedInterval
        ? `Requested ${requestedInterval}; Binance data uses ${interval}.`
        : null,
      ticker,
      candles: normalizeCandles(candleData),
      futures: futuresData
    };

    return reply(result);

  } catch (error) {
    return reply({
      ok: false,
      error: error.message || "Unable to load market data."
    }, 502);
  }
  }
