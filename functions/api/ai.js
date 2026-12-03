
const headers = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store"
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers });

function getImage(dataUrl) {
  if (!dataUrl) return null;

  if (typeof dataUrl !== "string" ||
      dataUrl.length > 5_000_000) {
    throw new Error("Image is too large or invalid.");
  }

  const match = dataUrl.match(
    /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/
  );

  if (!match) {
    throw new Error("Unsupported image format.");
  }

  return {
    mimeType: match[1],
    data: match[2]
  };
}

function makePrompt(message, snapshot, language) {
  const marketInfo = snapshot
    ? JSON.stringify(snapshot).slice(0, 12000)
    : "No market snapshot provided.";

  return `
You are WH AI TRADING, a careful cryptocurrency market analysis assistant.

User language: ${language || "Urdu"}.
Answer in Urdu when language is ur, English when language is en.
For both, use the language most suitable to the user's question.

User question:
${message}

Available market data:
${marketInfo}

Instructions:
- Explain market conditions using the supplied data.
- Discuss bullish and bearish possibilities.
- Explain RSI, EMA, MACD and volume when available.
- If giving a possible entry, explain the invalidation level,
  possible stop-loss area and risk.
- Never invent live prices, indicators or news.
- Never promise profits or guaranteed win probabilities.
- Clearly say when data is missing or uncertain.
- This is analysis only. Never place real trades.
- Do not claim to see anything that is not in the supplied data or image.
`;
}

async function askGemini(env, prompt, image) {
  if (!env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is missing in Cloudflare Secrets.");
  }

  const model = env.GEMINI_MODEL || "gemini-2.5-flash";

  const parts = [{ text: prompt }];

  if (image) {
    parts.push({
      inlineData: {
        mimeType: image.mimeType,
        data: image.data
      }
    });
  }

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": env.GEMINI_API_KEY
      },
      body: JSON.stringify({
        contents: [{
          role: "user",
          parts
        }]
      })
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data.error?.message || "Gemini API request failed."
    );
  }

  return data.candidates?.[0]?.content?.parts
    ?.map(p => p.text || "")
    .join("\n")
    .trim() || "Gemini returned an empty response.";
}

async function askOpenAI(env, prompt, image) {
  if (!env.OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY is missing in Cloudflare Secrets.");
  }

  const content = [
    { type: "input_text", text: prompt }
  ];

  if (image) {
    content.push({
      type: "input_image",
      image_url: `data:${image.mimeType};base64,${image.data}`,
      detail: "high"
    });
  }

  const response = await fetch(
    "https://api.openai.com/v1/responses",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${env.OPENAI_API_KEY}`
      },
      body: JSON.stringify({
        model: env.OPENAI_MODEL || "gpt-4.1-mini",
        input: [{
          role: "user",
          content
        }]
      })
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data.error?.message || "OpenAI API request failed."
    );
  }

  const answer = (data.output || [])
    .filter(item => item.type === "message")
    .flatMap(item => item.content || [])
    .filter(item => item.type === "output_text")
    .map(item => item.text)
    .join("\n");

  return answer || "OpenAI returned an empty response.";
}

async function askClaude(env, prompt, image) {
  if (!env.ANTHROPIC_API_KEY) {
    throw new Error("ANTHROPIC_API_KEY is missing in Cloudflare Secrets.");
  }

  const content = [];

  if (image) {
    content.push({
      type: "image",
      source: {
        type: "base64",
        media_type: image.mimeType,
        data: image.data
      }
    });
  }

  content.push({
    type: "text",
    text: prompt
  });

  const response = await fetch(
    "https://api.anthropic.com/v1/messages",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model: env.ANTHROPIC_MODEL || "claude-sonnet-4-5",
        max_tokens: 1800,
        messages: [{
          role: "user",
          content
        }]
      })
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data.error?.message || "Claude API request failed."
    );
  }

  return (data.content || [])
    .filter(item => item.type === "text")
    .map(item => item.text)
    .join("\n")
    .trim() || "Claude returned an empty response.";
}

export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json();

    const provider = String(body.provider || "gemini")
      .toLowerCase();

    const language = String(body.language || "ur");

    const message = String(body.message || "").trim();

    if (!message && !body.imageDataUrl) {
      return json({ error: "Please enter a question." }, 400);
    }

    if (message.length > 8000) {
      return json({ error: "Question is too long." }, 400);
    }

    if (!["gemini", "openai", "claude"].includes(provider)) {
      return json({ error: "Unsupported AI provider." }, 400);
    }

    if (!["ur", "en", "both"].includes(language)) {
      return json({ error: "Unsupported language." }, 400);
    }

    const image = getImage(body.imageDataUrl);

    const prompt = makePrompt(
      message || "Analyze this image.",
      body.snapshot,
      language
    );

    let answer;

    if (provider === "gemini") {
      answer = await askGemini(env, prompt, image);
    } else if (provider === "openai") {
      answer = await askOpenAI(env, prompt, image);
    } else {
      answer = await askClaude(env, prompt, image);
    }

    return json({
      ok: true,
      provider,
      answer,
      screenAnalyzed: Boolean(image)
    });

  } catch (error) {
    return json({
      ok: false,
      error: error.message || "AI service failed."
    }, 500);
  }
      }
