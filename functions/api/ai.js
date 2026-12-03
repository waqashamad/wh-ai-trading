
const headers = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

function response(statusCode, data) {
  return {
    statusCode,
    headers,
    body: JSON.stringify(data)
  };
}

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") {
    return response(200, { ok: true });
  }

  if (event.httpMethod !== "POST") {
    return response(405, {
      ok: false,
      error: "Only POST requests are allowed"
    });
  }

  try {
    const body = JSON.parse(event.body || "{}");

    const provider = String(body.provider || "gemini").toLowerCase();
    const language = String(body.language || "both").toLowerCase();
    const message = String(body.message || "").trim();
    const snapshot = body.snapshot || null;
    const imageDataUrl = body.imageDataUrl || null;

    if (!message && !snapshot && !imageDataUrl) {
      return response(400, {
        ok: false,
        error: "Please enter a question or provide market data."
      });
    }

    const prompt = `
You are WH AI TRADING, a cryptocurrency market analysis assistant.

Analyze the available market information carefully.
Explain trends, support, resistance, bullish and bearish scenarios.
Discuss possible entry, stop loss and take profit as educational examples.
Never guarantee profits or invent live prices.
This application is for demo trading only. Never claim to place real trades.
Always explain uncertainty and trading risks.

Language: ${language}
Answer in Urdu, English, or both according to the user's preference.

Market data:
${JSON.stringify(snapshot || {}, null, 2)}

User question:
${message || "Analyze the supplied market information or image."}
`;

    let answer = "";

    if (provider === "gemini") {
      const key = process.env.GEMINI_API_KEY;

      if (!key) {
        return response(503, {
          ok: false,
          error: "Gemini API key is not configured in Netlify."
        });
      }

      const parts = [{ text: prompt }];

      if (imageDataUrl) {
        const match = imageDataUrl.match(
          /^data:(image\/(?:png|jpeg|webp));base64,([\s\S]+)$/
        );

        if (!match) {
          return response(400, {
            ok: false,
            error: "Unsupported image format."
          });
        }

        parts.push({
          inline_data: {
            mime_type: match[1],
            data: match[2]
          }
        });
      }

      const res = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" +
        encodeURIComponent(key),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts }],
            generationConfig: {
              temperature: 0.4,
              maxOutputTokens: 1800
            }
          })
        }
      );

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data?.error?.message || "Gemini request failed.");
      }

      answer = (data.candidates?.[0]?.content?.parts || [])
        .map(part => part.text || "")
        .join("\n");
    }

    else if (provider === "openai") {
      const key = process.env.OPENAI_API_KEY;

      if (!key) {
        return response(503, {
          ok: false,
          error: "OpenAI API key is not configured in Netlify."
        });
      }

      const content = [
        { type: "input_text", text: prompt }
      ];

      if (imageDataUrl) {
        content.push({
          type: "input_image",
          image_url: imageDataUrl
        });
      }

      const res = await fetch(
        "https://api.openai.com/v1/responses",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${key}`
          },
          body: JSON.stringify({
            model: "gpt-4.1-mini",
            input: [{ role: "user", content }],
            max_output_tokens: 1800
          })
        }
      );

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data?.error?.message || "OpenAI request failed.");
      }

      answer = (data.output || [])
        .flatMap(item => item.content || [])
        .filter(item => item.type === "output_text")
        .map(item => item.text)
        .join("\n");
    }

    else if (provider === "claude" || provider === "anthropic") {
      const key = process.env.ANTHROPIC_API_KEY;

      if (!key) {
        return response(503, {
          ok: false,
          error: "Anthropic API key is not configured in Netlify."
        });
      }

      const content = [{ type: "text", text: prompt }];

      if (imageDataUrl) {
        const match = imageDataUrl.match(
          /^data:(image\/(?:png|jpeg|webp|gif));base64,([\s\S]+)$/
        );

        if (!match) {
          return response(400, {
            ok: false,
            error: "Unsupported image format."
          });
        }

        content.push({
          type: "image",
          source: {
            type: "base64",
            media_type: match[1],
            data: match[2]
          }
        });
      }

      const res = await fetch(
        "https://api.anthropic.com/v1/messages",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": key,
            "anthropic-version": "2023-06-01"
          },
          body: JSON.stringify({
            model: "claude-haiku-4-5-20251001",
            max_tokens: 1800,
            messages: [{ role: "user", content }]
          })
        }
      );

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data?.error?.message || "Claude request failed.");
      }

      answer = (data.content || [])
        .filter(item => item.type === "text")
        .map(item => item.text)
        .join("\n");
    }

    else {
      return response(400, {
        ok: false,
        error: "Unknown AI provider."
      });
    }

    if (!answer) {
      throw new Error("AI returned an empty answer.");
    }

    return response(200, {
      ok: true,
      provider,
      answer,
      screenAnalyzed: Boolean(imageDataUrl)
    });

  } catch (error) {
    return response(500, {
      ok: false,
      error: error.message || "AI request failed."
    });
  }
};
              
