import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import axios from 'axios';
import OpenAI from 'openai';

import { SYSTEM_PROMPT } from './utils/prompt.js';
import { extractJsonFromText } from './utils/extractJson.js';
// Remove the previous JSON import and add:
import fs from 'fs';

const dataset = JSON.parse(
  fs.readFileSync(new URL('./data/toyotaModels.json', import.meta.url))
);
import { recommendFromDataset } from './utils/recommend.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 4000;
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// Simple in-memory conversation cache per sessionId
const sessions = new Map();

app.use(cors({
  origin: '*', // for hackathon; in prod, set your frontend origin
  methods: ['GET', 'POST'],
  allowedHeaders: ['Content-Type']
}));
app.use(express.json());

// Create or retrieve session
app.post('/api/session', (req, res) => {
  const { sessionId } = req.body || {};
  let id = sessionId;
  if (!id) {
    id = Math.random().toString(36).slice(2);
  }
  if (!sessions.has(id)) {
    sessions.set(id, { history: [] });
  }
  return res.json({ sessionId: id });
});

// Chat endpoint: uses OpenAI, parses structured JSON, recommends models
app.post('/api/chat', async (req, res) => {
  try {
    const { message, sessionId, history } = req.body || {};
    if (!message) {
      return res.status(400).json({ error: 'message required' });
    }
    const id = sessionId || Math.random().toString(36).slice(2);
    if (!sessions.has(id)) sessions.set(id, { history: [] });

    // Build OpenAI messages: system + full history + current message
    const prior = Array.isArray(history) ? history : sessions.get(id).history;
    const messages = [
      { role: 'system', content: SYSTEM_PROMPT },
      ...prior.map(m => ({ role: m.role, content: m.content })),
      { role: 'user', content: message }
    ];

    const completion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages,
      temperature: 0.5
    });

    const assistantText = completion.choices[0]?.message?.content ?? 'Let’s continue.';
    const parsed = extractJsonFromText(assistantText) || {};
    let recommended = Array.isArray(parsed.recommendedModels) ? parsed.recommendedModels : [];

    // Restrict to our dataset; fallback using heuristic if empty
    const validSet = new Set(dataset.map(d => d.model.toLowerCase()));
    recommended = recommended
      .map(m => String(m).trim())
      .filter(m => validSet.has(m.toLowerCase()));

    if (recommended.length === 0) {
      recommended = recommendFromDataset(dataset, parsed);
    }

    // Update session memory
    const updatedHistory = [
      ...prior,
      { role: 'user', content: message },
      { role: 'assistant', content: assistantText }
    ];
    sessions.set(id, { history: updatedHistory });

    return res.json({
      response: assistantText,
      models: recommended,
      preferences: parsed,
      sessionId: id
    });
  } catch (err) {
    console.error('chat error', err?.response?.data || err.message);
    return res.status(500).json({ error: 'chat_failed', details: err.message });
  }
});

// Listings endpoint: SerpAPI Google Search scrape
app.get('/api/listings', async (req, res) => {
  const { model, zip } = req.query || {};
  if (!model || !zip) {
    return res.status(400).json({ error: 'model and zip are required' });
  }

  const q = `Toyota ${model} for sale ${zip}`;
  const serpKey = process.env.SERPAPI_KEY;

  try {
    if (!serpKey) {
      // Graceful fallback
      return res.json([
        { dealer: 'Toyota of Dallas', price: '$37,995', link: 'https://www.toyotaofdallas.com/' },
        { dealer: 'Lone Star Toyota', price: '$35,450', link: 'https://www.lonestartoyota.com/' }
      ]);
    }

    const { data } = await axios.get('https://serpapi.com/search.json', {
      params: { q, api_key: serpKey }
    });

    const listings = [];

    // Try local results (dealers)
    if (Array.isArray(data.local_results)) {
      for (const r of data.local_results.slice(0, 6)) {
        listings.push({
          dealer: r.title || r.name || 'Toyota Dealer',
          price: null,
          link: r.link || r.website || r.direction
        });
      }
    }

    // Try shopping results
    if (Array.isArray(data.shopping_results)) {
      for (const r of data.shopping_results.slice(0, 6)) {
        listings.push({
          dealer: r.source || r.store || 'Dealer',
          price: r.price || null,
          link: r.link
        });
      }
    }

    // Fallback to organic results
    if (listings.length === 0 && Array.isArray(data.organic_results)) {
      for (const r of data.organic_results.slice(0, 6)) {
        listings.push({
          dealer: r.displayed_link || r.source || 'Listing',
          price: null,
          link: r.link
        });
      }
    }

    if (listings.length === 0) {
      // Final fallback sample
      return res.json([
        { dealer: 'Toyota of Dallas', price: '$37,995', link: 'https://www.toyotaofdallas.com/' },
        { dealer: 'Lone Star Toyota', price: '$35,450', link: 'https://www.lonestartoyota.com/' }
      ]);
    }

    return res.json(listings);
  } catch (err) {
    console.error('listings error', err?.response?.data || err.message);
    // Fallback sample on failure
    return res.json([
      { dealer: 'Toyota of Dallas', price: '$37,995', link: 'https://www.toyotaofdallas.com/' },
      { dealer: 'Lone Star Toyota', price: '$35,450', link: 'https://www.lonestartoyota.com/' }
    ]);
  }
});

// Optional: expose dataset
app.get('/api/models', (req, res) => {
  res.json(dataset);
});

app.listen(PORT, () => {
  console.log(`Toyota AI Concierge backend running on http://localhost:${PORT}`);
});