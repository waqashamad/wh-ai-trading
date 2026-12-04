exports.handler = async (event) => {
  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*"
  };

  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 200, headers };
  }

  if (event.httpMethod !== "GET") {
    return {
      statusCode: 405,
      headers,
      body: JSON.stringify({ ok: false, error: "Method not allowed" })
    };
  }

  try {
    const apiKey = process.env.COINGECKO_API_KEY;

    if (!apiKey) {
      throw new Error("COINGECKO_API_KEY is missing in Netlify");
    }

    const params = event.queryStringParameters || {};
    let symbol = (params.symbol || "BTCUSDT").toUpperCase();

    symbol = symbol.replace(/USDT$|USDC$|USD$/, "");

    const knownCoins = {
      BTC: "bitcoin",
      ETH: "ethereum",
      BNB: "binancecoin",
      SOL: "solana",
      XRP: "ripple",
      ADA: "cardano",
      DOGE: "dogecoin",
      TRX: "tron",
      TON: "the-open-network",
      DOT: "polkadot",
      LTC: "litecoin",
      BCH: "bitcoin-cash",
      LINK: "chainlink",
      AVAX: "avalanche-2",
      SHIB: "shiba-inu",
      PEPE: "pepe",
      SUI: "sui",
      XLM: "stellar",
      HBAR: "hedera-hashgraph",
      UNI: "uniswap",
      AAVE: "aave",
      NEAR: "near",
      ETC: "ethereum-classic",
      FIL: "filecoin",
      APT: "aptos",
      ICP: "internet-computer",
      ATOM: "cosmos",
      XMR: "monero",
      USDT: "tether",
      USDC: "usd-coin"
    };

    const apiHeaders = {
      "accept": "application/json",
      "x-cg-demo-api-key": apiKey
    };

    async function cgRequest(path) {
      const response = await fetch(
        "https://api.coingecko.com/api/v3" + path,
        { headers: apiHeaders }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || data.status?.error_message ||
          `CoinGecko error: ${response.status}`
        );
      }

      return data;
    }

    let coinId = knownCoins[symbol];

    // Unknown coins: search CoinGecko by symbol
    if (!coinId) {
      const search = await cgRequest(
        "/search?query=" + encodeURIComponent(symbol)
      );

      const matches = (search.coins || []).filter(
        coin => coin.symbol?.toUpperCase() === symbol
      );

      if (!matches.length) {
        throw new Error("Coin not found: " + symbol);
      }

      coinId = matches[0].id;
    }

    const [markets, ohlc] = await Promise.all([
      cgRequest(
        "/coins/markets?vs_currency=usd&ids=" +
        encodeURIComponent(coinId) +
        "&price_change_percentage=24h"
      ),
      cgRequest(
        "/coins/" + encodeURIComponent(coinId) +
        "/ohlc?vs_currency=usd&days=1"
      )
    ]);

    const coin = markets[0];

    if (!coin) {
      throw new Error("Market data not available for " + symbol);
    }

    const candles = (ohlc || []).map(candle => [
      candle[0],
      candle[1],
      candle[2],
      candle[3],
      candle[4],
      0,
      candle[0] + 1800000,
      0,
      0,
      0,
      0,
      0
    ]);

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        ok: true,
        source: "CoinGecko",
        market: "spot",
        requestedMarket: params.market || "spot",
        symbol: symbol + "USDT",
        interval: "30m",
        ticker: {
          symbol: symbol + "USDT",
          lastPrice: String(coin.current_price),
          priceChangePercent: String(
            coin.price_change_percentage_24h || 0
          ),
          highPrice: String(coin.high_24h || 0),
          lowPrice: String(coin.low_24h || 0),
          volume: String(coin.total_volume || 0),
          quoteVolume: String(coin.total_volume || 0)
        },
        candles,
        coin: {
          id: coin.id,
          name: coin.name,
          image: coin.image,
          marketCap: coin.market_cap,
          rank: coin.market_cap_rank
        },
        note: "CoinGecko spot market data. Free Demo OHLC granularity is automatic."
      })
    };

  } catch (error) {
    return {
      statusCode: 502,
      headers,
      body: JSON.stringify({
        ok: false,
        source: "CoinGecko",
        error: error.message
      })
    };
  }
};
