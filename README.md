
# WH AI TRADING

A futuristic AI-assisted cryptocurrency market analysis dashboard.

## Features

- Dark cyber-style dashboard
- Cryptocurrency market overview
- Binance public spot and futures market data
- Live ticker updates
- Multiple chart timeframes
- RSI, EMA and MACD indicators
- AI analysis through configured providers
- Urdu and English language options
- Voice input and spoken responses
- Screen sharing where supported by the browser
- Local demo trading with virtual balance
- No real exchange orders are placed

## Project Structure

```text
wh-ai-trading/
├── index.html
├── style.css
├── app.js
├── README.md
├── .gitignore
└── functions/
    └── api/
        ├── market.js
        ├── ai.js
        └── health.js
```

## Deployment

This project is intended for Cloudflare Pages with Pages Functions.

1. Upload all project files to the GitHub repository.
2. Connect the repository to Cloudflare Pages.
3. Configure the project build settings as required.
4. Add AI provider API keys as encrypted Cloudflare environment secrets.
5. Deploy the project.

## AI API Secrets۔

Configure only the keys for providers you use:

- `GEMINI_API_KEY`
- `OPENAI_API_KEY`
- `ANTHROPIC_API_KEY`

Never put private API keys in frontend JavaScript or commit them to GitHub.

## Important Safety Note

Demo trading is for testing only. No real exchange orders should be sent by this application.

Market data and AI analysis are informational and are not guaranteed to be accurate or profitable.
