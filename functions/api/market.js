
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Content-Type": "application/json",
  "Cache-Control": "no-store"
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: corsHeaders
  });

const allowedIntervals = [
  "1s", "1m", "3m", "5m", "15m", "30m",
  "1h", "2h", "4h", "6h", "8h", "12h", "1d"
];

function normalizeCandles(rows) {
  return rows.map(k => ({
    time: k[0],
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
    headers: corsHeaders
  });
}

export async function onRequestGet({ request }) {
  try {
    const url = new URL(request.url);

    const symbol = (url.searchParams.get("symbol") || "BTCUSDT")
      .toUpperCase();

    const requestedInterval =
      url.searchParams.get("interval") || "1m";

    const market =
      (url.searchParams.get("market") || "spot").toLowerCase();

    if (!/^[A-Z0-9]{5,20}$/.test(symbol)) {
      return json({ error: "Invalid trading symbol" }, 400);
    }

    if (!allowedIntervals.includes(requestedInterval)) {
      return json({
        error: "Unsupported interval. Use 1s, 1m, 3m, 5m, 15m, 30m, 1h, 2h, 4h, 6h, 8h, 12h or 1d."
      }, 400);
    }

    if (!["spot", "futures"].includes(market)) {
      return json({ error: "Market must be spot or futures" }, 400);
    }

    const base = market === "futures"
      ? "https://fapi.binance.com"
      : "https://api.binance.com";

    const interval = requestedInterval === "1s" && market === "futures"
      ? "1m"
      : requestedInterval;

    const tickerUrl =
      `${base}/fapi/v1/ticker/24hr?symbol=${symbol}`;

    const candlesUrl =
      `${base}/${market === "futures" ? "fapi" : "api"}/v1/klines` +
      `?symbol=${symbol}&interval=${interval}&limit=100`;

    const requests = [
      fetch(tickerUrl),
      fetch(candlesUrl)
    ];

    if (market === "futures") {
      requests.push(
        fetch(`${base}/fapi/v1/premiumIndex?symbol=${symbol}`)
      );

      requests.push(
        fetch(`${base}/fapi/v1/openInterest?symbol=${symbol}`)
      );
    }

    const responses = await Promise.all(requests);

    for (const response of responses) {
      if (!response.ok) {
        const detail = await response.text();
        throw new Error(
          `Binance API error (${response.status}): ${detail.slice(0, 180)}`
        );
      }
    }

    const tickerData = await responses[0].json();
    const candleData = await responses[1].json();

    const ticker = {
      price: Number(tickerData.lastPrice),
      changePercent: Number(tickerData.priceChangePercent),
      high: Number(tickerData.highPrice),
      low: Number(tickerData.lowPrice),
      quoteVolume: Number(tickerData.quoteVolume)
    };

    const result = {
      ok: true,
      source: "Binance",
      symbol,
      market,
      interval: requestedInterval,
      actualInterval: interval,
      ticker,
      candles: normalizeCandles(candleData)
    };

    if (market === "futures") {
      const premium = await responses[2].json();
      const interest = await responses[3].json();

      result.futures = {
        fundingRate: Number(premium.lastFundingRate),
        markPrice: Number(premium.markPrice),
        indexPrice: Number(premium.indexPrice),
        openInterest: Number(interest.openInterest)
      };
    }

    return json(result);

  } catch (error) {
    return json({
      ok: false,
      error: error.message || "Unable to load market data"
    }, 502);
  }
}
