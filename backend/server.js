const express = require("express");
const cors = require("cors");
require("dotenv").config();

const { GoogleGenAI } = require("@google/genai");

const app = express();
const PORT = process.env.PORT || 5000;
const allowedOrigins = (process.env.FRONTEND_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use((req, res, next) => {
  const origin = req.get("Origin");

  if (origin && !allowedOrigins.includes(origin)) {
    return res.status(403).json({ message: "Origin not allowed." });
  }

  next();
});
app.use(cors({ origin: allowedOrigins }));
app.use(express.json());

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

// List of available Gemini models
const models = (process.env.GEMINI_MODELS)
  .split(",")
  .map((m) => m.trim())
  .filter(Boolean);

const exhaustedModels = new Set();

app.post("/api/chat", async (req, res) => {
  const { message, mode } = req.body;

  // Debugging
  console.log("User:", message);
  console.log("Mode:", mode);

  let prompt;
  let interaction = null;
  let lastError = null;

  if (mode === "in-to-en") {
    prompt = `
      Translate the Indonesian input into English.

      Return ONLY the following Markdown structure:

      ## Translation

      [English translation]

      ## Word-per-word usage explanation

      - **word**: explanation
      - **word**: explanation
      - **word**: explanation

      ## Overall explanation

      [Explanation of the complete sentence]

      Rules:
      - Use actual line breaks between sections.
      - Use - for every word-per-word item.
      - Use **word** to bold Indonesian words.
      - Do not put a backslash before Markdown characters.
      - Do not put all sections on one line.
      - Do not add any other sections.

      Indonesian input:
      ${message}
      `;
  } 
  else if (mode === "en-to-in") {
    prompt = `
      Translate the English input into Indonesian.

      Return ONLY the following Markdown structure:

      ## Translation

      [Indonesian translation]

      ## Formal

      [Formal Indonesian version]

      ## Informal

      [Informal Indonesian version]

      Rules:
      - Use actual line breaks between sections.
      - Keep each version concise.
      - Do not provide extensive explanations.
      - Do not add any other sections.

      English input:
      ${message}
      `;
  } 
  else {
    return res.status(400).json({
      message: "Invalid chat mode.",
    });
  }

  try {
    if (exhaustedModels.size === models.length){
      return res.status(429).json({
        message: "All available models are currently unavailable. Please try again later.",
      });

    }

    for (const model of models) {
      // Skip models that have already reached their quota
      if (exhaustedModels.has(model)) {
        console.log(`Skipping exhausted model: ${model}`);
        continue;
      }

      try {
        console.log(`Trying model: ${model}`);

        interaction = await ai.interactions.create({
          model,
          input: prompt,
        });

        console.log(`Successful model: ${model}`);
        break;
      } catch (error) {
        const status = error.status || error.statusCode;
        lastError = error;

        if (status === 429) {
          console.log(`Quota limit (429) reached for ${model}. Marking as exhausted.`);
          exhaustedModels.add(model);
          continue;
        }

        if (status === 503) {
          console.log(`Service unavailable (503) for ${model}. Trying next fallback model...`);
          continue;
        }

        throw error;
      }
    }

    if (!interaction) {
      throw lastError;
    }

    console.log("Gemini response:", interaction.output_text);

    res.json({
      message: interaction.output_text,
    });
  } catch (error) {
    console.error("Gemini error:", error);

    const status = error.status || error.statusCode;
    if (status === 429 || status === 503) {
      return res.status(status).json({
        message: "All available models are currently unavailable. Please try again later.",
      });
    }

    res.status(500).json({
      message: "Sorry, something went wrong.",
    });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Backend running on port ${PORT}`);
});