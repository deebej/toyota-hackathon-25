import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import axios from 'axios';
import OpenAI from 'openai';

import { SYSTEM_PROMPT } from './utils/prompt.js';
import { extractJsonFromText } from './utils/extractJson.js';
import dataset from './data/toyotaModels.json' with { type: 'json' };
import { recommendFromDataset } from './utils/recommend.js';
import { getCache, setCache } from './utils/cache.js';
import { scrapeAutotrader, scrapeCarsCom, directLinks, scrapeBingListings, scrapeDuckListings, scrapeAutotraderHeadless, scrapeCarsHeadless, scrapeToyotaHeadless, toyotaDirectLinks, scrapeToyotaDealerBing, scrapeToyotaDealerPatterns, scrapeToyotaDealerHeadless, toyotaSearchInventoryLinks } from './utils/scrapeListings.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 4000;
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// Simple in-memory conversation cache per sessionId
const sessions = new Map();

app.use(cors({
  origin: '*',
  methods: ['GET', 'POST'],
  allowedHeaders: ['Content-Type']
}));
app.use(express.json());

// Simple heuristic parser to keep demo working when OpenAI fails
function parseMessageHeuristics(text = '') {
  const t = String(text).toLowerCase();
  let budget = null;
  // Robust budget parsing: "under 40k", "$40k", "$40,000", "below $35,000"
  const underAny = t.match(/(?:under|below|less\s+than)\s*\$?\s*([\d,]+)\s*k?/);
  const dollarExact = t.match(/\$\s*([\d,]{2,6})/);
  const kExact = t.match(/\b(\d{2,3})\s*k\b/);
  if (underAny) {
    const val = underAny[1].replace(/[,]/g, '');
    budget = parseInt(val, 10) * (underAny[0].includes('k') ? 1000 : 1);
  } else if (kExact) {
    budget = parseInt(kExact[1], 10) * 1000;
  } else if (dollarExact) {
    const val = dollarExact[1].replace(/[,]/g, '');
    budget = parseInt(val, 10);
  }

  let vehicleType = null;
  if (t.includes('suv') || t.includes('crossover')) vehicleType = 'SUV';
  else if (t.includes('sedan')) vehicleType = 'Sedan';
  else if (t.includes('hatch')) vehicleType = 'Hatchback';
  else if (t.includes('truck')) vehicleType = 'Truck';

  let fuelType = null;
  if (t.includes('hybrid')) fuelType = 'Hybrid';
  else if (t.includes('ev') || t.includes('electric')) fuelType = 'EV';
  else if (t.includes('gas')) fuelType = 'Gas';

  let familySize = null;
  const fam = t.match(/family\s*of\s*(\d)/) || t.match(/(\d)\s*(?:people|person|adults|kids)/);
  if (fam) familySize = parseInt(fam[1], 10);

  const preferences = [];
  if (t.includes('cheaper') || t.includes('budget') || t.includes('afford')) preferences.push('cheaper');
  if (t.includes('sport') || t.includes('sportier')) preferences.push('sportier');
  if (t.includes('awd') || t.includes('4wd') || t.includes('all wheel')) preferences.push('awd');
  if (t.includes('commute')) preferences.push('commute');
  if (t.includes('cargo')) preferences.push('cargo');
  if (t.includes('tow')) preferences.push('towing');
  if (t.includes('third row') || t.includes('3rd row') || t.includes('seven seats') || t.includes('7 seats')) preferences.push('third_row');

  return { budget, vehicleType, fuelType, familySize, preferences };
}

// Aggregate user preferences from prior messages in the session
function aggregatePrefsFromHistory(history = []) {
  const agg = { budget: null, vehicleType: null, fuelType: null, familySize: null, preferences: [] };
  const prefSet = new Set();
  for (const m of history) {
    if (m.role !== 'user') continue;
    const p = parseMessageHeuristics(m.content || '');
    if (p.budget) agg.budget = p.budget;
    if (p.vehicleType) agg.vehicleType = p.vehicleType;
    if (p.fuelType) agg.fuelType = p.fuelType;
    if (p.familySize) agg.familySize = p.familySize;
    for (const pref of p.preferences || []) prefSet.add(pref);
  }
  agg.preferences = Array.from(prefSet);
  return agg;
}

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
    const mem = aggregatePrefsFromHistory(prior);
    const merged = {
      budget: parsed.budget ?? mem.budget ?? null,
      vehicleType: parsed.vehicleType ?? mem.vehicleType ?? null,
      fuelType: parsed.fuelType ?? mem.fuelType ?? null,
      familySize: parsed.familySize ?? mem.familySize ?? null,
      preferences: Array.from(new Set([...(mem.preferences || []), ...((parsed.preferences || []))]))
    };
    const recommended = recommendFromDataset(dataset, merged);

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
    // Graceful fallback for demo: parse heuristics and recommend from dataset
    const { message, sessionId, history } = req.body || {};
    const id = sessionId || Math.random().toString(36).slice(2);
    const prior = Array.isArray(history) ? history : sessions.get(id)?.history || [];

    const current = parseMessageHeuristics(message || '');
    const mem = aggregatePrefsFromHistory(prior);
    const merged = {
      budget: current.budget ?? mem.budget ?? null,
      vehicleType: current.vehicleType ?? mem.vehicleType ?? null,
      fuelType: current.fuelType ?? mem.fuelType ?? null,
      familySize: current.familySize ?? mem.familySize ?? null,
      preferences: Array.from(new Set([...(mem.preferences || []), ...((current.preferences || []))]))
    };
    const models = recommendFromDataset(dataset, merged);
    // Build a helpful explanation without "demo mode" phrasing
    const reasons = [];
    if (merged.budget) reasons.push(`budget up to $${merged.budget.toLocaleString()}`);
    if (merged.vehicleType) reasons.push(`${merged.vehicleType}`);
    if (merged.fuelType) reasons.push(`${merged.fuelType}`);
    if (merged.familySize) reasons.push(`${merged.familySize}+ passengers`);
    const why = reasons.length ? `Based on your ${reasons.join(', ')}` : 'Based on your preferences';
    const assistantText = `${why}, good matches are: ${models.join(', ')}. Tell me trims or priorities (price, mpg, features) to refine, and enter a ZIP to fetch listings.`;

    const updatedHistory = [
      ...prior,
      { role: 'user', content: message },
      { role: 'assistant', content: assistantText }
    ];
    sessions.set(id, { history: updatedHistory });

    return res.json({
      response: assistantText,
      models,
      preferences: merged,
      sessionId: id
    });
  }
});

// Assistive recommendations without OpenAI: accept structured needs and respond
app.post('/api/assistive', (req, res) => {
  try {
    const { budget, vehicleType, fuelType, familySize, needs = {} } = req.body || {};
    const prefs = { budget, vehicleType, fuelType, familySize, preferences: [], needs };
    const models = recommendFromDataset(dataset, prefs);

    // Build reasons based on needs
    const reasons = [];
    if (needs.wheelchairRamp) reasons.push('ramp compatibility');
    if (needs.wheelchairLift) reasons.push('lift compatibility');
    if (needs.highSeat) reasons.push('higher seat height');
    if (needs.wideDoors) reasons.push('wide door openings');
    if (needs.cargoWheelchair) reasons.push('long cargo area');
    if (familySize && Number.isFinite(familySize)) reasons.push(`${familySize}+ passenger seating`);
    if (fuelType) reasons.push(`${fuelType} powertrain`);

    return res.json({ models, reasons });
  } catch (err) {
    console.error('assistive error', err?.message);
    return res.status(500).json({ error: 'assistive_failed' });
  }
});

// Listings endpoint: SerpAPI Google Search scrape
app.get('/api/listings', async (req, res) => {
  const { model, zip, forceDirect, toyotaOnly: toyotaOnlyParam, newOnly: newOnlyParam, year: yearParam, trimCode: trimCodeParam, availability: availabilityParam } = req.query || {};
  if (!model || !zip) {
    return res.status(400).json({ error: 'model and zip are required' });
  }
  const q = `Toyota ${model} for sale ${zip}`;
  const serpKey = process.env.SERPAPI_KEY;
  const force = String(forceDirect || '').toLowerCase() === 'true';
  const toyotaOnly = String(toyotaOnlyParam ?? 'true').toLowerCase() === 'true';
  const newOnly = String(newOnlyParam ?? 'true').toLowerCase() === 'true';
  const year = yearParam ? parseInt(String(yearParam), 10) : null;
  const trimCode = trimCodeParam ? String(trimCodeParam) : null;
  let availability = null;
  if (availabilityParam) {
    if (Array.isArray(availabilityParam)) availability = availabilityParam.map(String);
    else if (typeof availabilityParam === 'string') availability = String(availabilityParam).split(',').map(s => s.trim()).filter(Boolean);
  }
  const availabilityKey = Array.isArray(availability) ? availability.join('|') : (availability || 'any');
  const cacheKey = `listings:${model}:${zip}:${force ? 'direct' : 'any'}:${toyotaOnly ? 'toyota' : 'all'}:${newOnly ? 'new' : 'any'}:${year ?? 'any'}:${trimCode ?? 'any'}:${availabilityKey}`;
  const modelLc = String(model || '').toLowerCase();

  // Serve from cache if fresh
  const cached = getCache(cacheKey);
  if (cached) {
    return res.json(cached);
  }

  try {
    // If SerpAPI key missing, jump directly to scrapers and direct links
    if (!serpKey) {
      let listings = [];
      if (toyotaOnly) {
        try {
          const dealer = await scrapeToyotaDealerBing(model, zip, { newOnly });
          if (Array.isArray(dealer) && dealer.length) listings = listings.concat(dealer);
        } catch {}
        // Probe common dealer pages directly when search engines don't surface details
        try {
          const dealerPat = await scrapeToyotaDealerPatterns(model, zip, { newOnly });
          if (Array.isArray(dealerPat) && dealerPat.length) listings = listings.concat(dealerPat);
        } catch {}
        // JS-rendered dealer pages
        try {
          const dealerHead = await scrapeToyotaDealerHeadless(model, zip, { newOnly });
          if (Array.isArray(dealerHead) && dealerHead.length) listings = listings.concat(dealerHead);
        } catch {}
        try {
          const inv = await scrapeToyotaHeadless(model, zip, { newOnly, year, trimCode, availability });
          if (Array.isArray(inv) && inv.length) listings = listings.concat(inv);
        } catch {}
      } else {
        const [auto, cars] = await Promise.allSettled([
          scrapeAutotrader(model, zip),
          scrapeCarsCom(model, zip)
        ]);
        if (auto.status === 'fulfilled') listings = listings.concat(auto.value);
        if (cars.status === 'fulfilled') listings = listings.concat(cars.value);
      }
      // If we only have generic marketplace links (no direct detail pages), try deeper fallbacks
      const isDirect = (u) => {
        if (typeof u !== 'string') return false;
        // Marketplace or Toyota corporate inventory
        if (/autotrader\.com.*vehicledetails/i.test(u) || /cars\.com\/vehicledetail\//i.test(u) || /toyota\.com\/(inventory|search-inventory)/i.test(u)) return true;
        // Toyota dealership direct pages
        try {
          const url = new URL(u);
          const host = url.hostname.toLowerCase();
          const path = url.pathname.toLowerCase();
          const qs = url.search.toLowerCase();
          const full = u.toLowerCase();
          const isToyotaDealer = /toyota/i.test(host) && !/(^|\.)toyota\.com$/i.test(host);
          if (!isToyotaDealer) return false;
          const hasDetailHints = /\/new\//.test(path) || /inventory|vehicle|details|model/.test(path) || /\.htm$/i.test(path) || /vin=|vehicleid=/.test(qs);
          const mentionsModel = modelLc ? full.includes(modelLc) : true;
          return hasDetailHints && mentionsModel;
        } catch { return false; }
      };
      const hasDirect = listings.some(l => isDirect(l?.link));
      if (listings.length === 0 || !hasDirect) {
        // Try Bing organic to get direct listing detail pages
        try {
          const bing = await scrapeBingListings(`Toyota ${model}`, zip);
          if (bing.length > 0) listings = listings.concat(bing);
        } catch {}
        // Try DuckDuckGo HTML
        if (!listings.some(l => isDirect(l?.link))) {
          try {
            const ddg = await scrapeDuckListings(`Toyota ${model}`, zip);
            if (ddg.length > 0) listings = listings.concat(ddg);
          } catch {}
        }
        // Toyota-only: probe common dealer pages directly
        if (toyotaOnly && !listings.some(l => isDirect(l?.link))) {
          try {
            const dealerPat = await scrapeToyotaDealerPatterns(model, zip, { newOnly });
            if (Array.isArray(dealerPat) && dealerPat.length) listings = listings.concat(dealerPat);
          } catch {}
          try {
            const dealerHead = await scrapeToyotaDealerHeadless(model, zip, { newOnly });
            if (Array.isArray(dealerHead) && dealerHead.length) listings = listings.concat(dealerHead);
          } catch {}
        }
        // Finally, use headless rendering to capture direct anchors
        if (!listings.some(l => isDirect(l?.link))) {
          try {
            if (toyotaOnly) {
              const dealerHead = await scrapeToyotaDealerHeadless(model, zip, { newOnly });
              if (Array.isArray(dealerHead) && dealerHead.length) listings = listings.concat(dealerHead);
              const inv = await scrapeToyotaHeadless(model, zip, { newOnly, year, trimCode, availability });
              if (Array.isArray(inv) && inv.length) listings = listings.concat(inv);
            } else {
              const [aHead, cHead] = await Promise.allSettled([
                scrapeAutotraderHeadless(model, zip),
                scrapeCarsHeadless(model, zip)
              ]);
              if (aHead.status === 'fulfilled') listings = listings.concat(aHead.value);
              if (cHead.status === 'fulfilled') listings = listings.concat(cHead.value);
            }
          } catch {}
        }
      }
      if (listings.length === 0) {
        listings = toyotaOnly ? toyotaSearchInventoryLinks(model, zip, { year, trimCode, availability }) : directLinks(model, zip);
      }
      // Prioritize direct detail pages first
      const direct = listings.filter(l => isDirect(l?.link));
      const generic = listings.filter(l => !isDirect(l?.link));
      listings = direct.length ? direct.concat(generic) : generic;
      if (toyotaOnly) {
        listings = listings.filter(l => {
          const u = l?.link;
          if (typeof u !== 'string') return false;
          try {
            const url = new URL(u);
            const host = url.hostname.toLowerCase();
            const path = url.pathname.toLowerCase();
            return /toyota/.test(host) || /toyota/.test(path);
          } catch { return /toyota/i.test(u); }
        });
      }
      if (force) {
        // If forcing direct, ensure we return only direct anchors
        if (direct.length === 0) {
          try {
            let extras = [];
            if (toyotaOnly) {
              const dealer = await scrapeToyotaDealerBing(model, zip, { newOnly });
              if (Array.isArray(dealer) && dealer.length) extras = extras.concat(dealer);
              const dealerPat = await scrapeToyotaDealerPatterns(model, zip, { newOnly });
              if (Array.isArray(dealerPat) && dealerPat.length) extras = extras.concat(dealerPat);
              const dealerHead = await scrapeToyotaDealerHeadless(model, zip, { newOnly });
              if (Array.isArray(dealerHead) && dealerHead.length) extras = extras.concat(dealerHead);
              const inv = await scrapeToyotaHeadless(model, zip, { newOnly, year, trimCode, availability });
              if (Array.isArray(inv) && inv.length) extras = extras.concat(inv);
            } else {
              const [aHead, cHead] = await Promise.allSettled([
                scrapeAutotraderHeadless(model, zip),
                scrapeCarsHeadless(model, zip)
              ]);
              if (aHead.status === 'fulfilled') extras = extras.concat(aHead.value);
              if (cHead.status === 'fulfilled') extras = extras.concat(cHead.value);
            }
            const moreDirect = extras.filter(e => isDirect(e?.link));
            listings = moreDirect.length ? moreDirect : listings;
          } catch {}
        }
        listings = listings.filter(l => isDirect(l?.link));
      }
      // Deduplicate by link
      const seenNoKey = new Set();
      listings = listings.filter(l => {
        const link = l?.link;
        if (!link) return false;
        if (seenNoKey.has(link)) return false;
        seenNoKey.add(link);
        return true;
      });
      setCache(cacheKey, listings, 3 * 60 * 1000);
      return res.json(listings);
    }
    // Prefer Google Shopping results for concrete product pages with prices
    const listings = [];

    const shoppingResp = await axios.get('https://serpapi.com/search.json', {
      params: {
        engine: 'google_shopping',
        q,
        api_key: serpKey,
        gl: 'us',
        hl: 'en',
        num: 10,
        location: zip
      },
      timeout: 8000
    });

    if (Array.isArray(shoppingResp.data?.shopping_results)) {
      for (const r of shoppingResp.data.shopping_results.slice(0, 8)) {
        listings.push({
          dealer: r.source || r.store || 'Dealer',
          price: r.price || (r.extracted_price ? `$${r.extracted_price}` : null),
          link: r.link || r.product_link,
          location: String(zip)
        });
      }
    }

    // Fallback to Google Shopping via tbm=shop
    if (listings.length === 0) {
      const tbmResp = await axios.get('https://serpapi.com/search.json', {
        params: {
          engine: 'google',
          q,
          tbm: 'shop',
          api_key: serpKey,
          gl: 'us',
          hl: 'en',
          num: 10,
          location: zip
        },
        timeout: 8000
      });
      if (Array.isArray(tbmResp.data?.shopping_results)) {
        for (const r of tbmResp.data.shopping_results.slice(0, 8)) {
          listings.push({
            dealer: r.source || r.store || 'Dealer',
            price: r.price || null,
            link: r.link,
            location: String(zip)
          });
        }
      }
    }

    // Fallback to targeted organic results (Autotrader/Cars/Toyota inventory)
    if (listings.length === 0) {
      const siteQuery = `site:autotrader.com OR site:cars.com OR site:toyota.com Toyota ${model} ${zip}`;
      const orgResp = await axios.get('https://serpapi.com/search.json', {
        params: {
          engine: 'google',
          q: siteQuery,
          api_key: serpKey,
          gl: 'us',
          hl: 'en',
          num: 10,
          location: zip
        },
        timeout: 8000
      });
      if (Array.isArray(orgResp.data?.organic_results)) {
        for (const r of orgResp.data.organic_results.slice(0, 8)) {
          // Try to extract price from snippet if present
          let price = null;
          const snip = r.snippet || r.snippet_highlighted_words?.join(' ') || '';
          const m = snip.match(/\$\s?\d{2,3}[,\d]{0,3}/);
          if (m) price = m[0];
          listings.push({
            dealer: r.source || r.displayed_link || 'Listing',
            price,
            link: r.link,
            location: String(zip)
          });
        }
      }
    }

    if (listings.length === 0) {
      // Prefer direct listing URLs via Bing organic
      try {
        const bing = await scrapeBingListings(`Toyota ${model}`, zip);
        if (bing.length > 0) listings = listings.concat(bing);
      } catch {}
      // Try DuckDuckGo HTML for direct detail pages
      if (listings.length === 0) {
        try {
          const ddg = await scrapeDuckListings(`Toyota ${model}`, zip);
          if (ddg.length > 0) listings = listings.concat(ddg);
        } catch {}
      }
      // Headless fallback if still no direct links
      if (listings.length === 0) {
        try {
          if (toyotaOnly) {
            const dealer = await scrapeToyotaDealerBing(model, zip, { newOnly });
            if (Array.isArray(dealer) && dealer.length) listings = listings.concat(dealer);
            const inv = await scrapeToyotaHeadless(model, zip, { newOnly, year, trimCode, availability });
            if (Array.isArray(inv) && inv.length) listings = listings.concat(inv);
          } else {
            const [aHead, cHead] = await Promise.allSettled([
              scrapeAutotraderHeadless(model, zip),
              scrapeCarsHeadless(model, zip)
            ]);
            if (aHead.status === 'fulfilled') listings = listings.concat(aHead.value);
            if (cHead.status === 'fulfilled') listings = listings.concat(cHead.value);
          }
        } catch {}
      }
      if (listings.length === 0) {
        listings = toyotaOnly ? toyotaSearchInventoryLinks(model, zip, { year, trimCode, availability }) : directLinks(model, zip);
      }
    }

    // Augment with scrapers for more coverage
    if (toyotaOnly) {
      try {
        const inv = await scrapeToyotaHeadless(model, zip, { newOnly, year, trimCode, availability });
        if (Array.isArray(inv) && inv.length) listings = listings.concat(inv);
      } catch {}
    } else {
      const [auto, cars] = await Promise.allSettled([
        scrapeAutotrader(model, zip),
        scrapeCarsCom(model, zip)
      ]);
      if (auto.status === 'fulfilled') listings = listings.concat(auto.value);
      if (cars.status === 'fulfilled') listings = listings.concat(cars.value);
    }

    if (listings.length === 0) {
      listings = toyotaOnly ? toyotaSearchInventoryLinks(model, zip, { year, trimCode, availability }) : directLinks(model, zip);
    }
    // Prioritize direct detail pages first
    const isDirect = (u) => {
      if (typeof u !== 'string') return false;
      if (/autotrader\.com.*vehicledetails/i.test(u)) return true;
      if (/cars\.com\/vehicledetail\//i.test(u)) return true;
      if (/toyota\.com\/(inventory|search-inventory)/i.test(u)) return true;
      try {
        const url = new URL(u);
        const host = url.hostname.toLowerCase();
        const path = url.pathname.toLowerCase();
        const qs = url.search.toLowerCase();
        if (/toyota/.test(host) && !/(^|\.)toyota\.com$/.test(host)) {
          // Dealer site: look for new/inventory paths or VIN params
          if (/\/new\//.test(path) || /inventory/.test(path) || /vin=|vehicleid=/.test(qs)) {
            return true;
          }
        }
      } catch {}
      return false;
    };
    const direct = listings.filter(l => isDirect(l?.link));
    const generic = listings.filter(l => !isDirect(l?.link));
    listings = direct.length ? direct.concat(generic) : generic;
    if (toyotaOnly) {
      listings = listings.filter(l => typeof l?.link === 'string' && /toyota\.com/i.test(l.link));
    }
    if (force) {
      if (direct.length === 0) {
        try {
          let extras = [];
          if (toyotaOnly) {
            const inv = await scrapeToyotaHeadless(model, zip, { newOnly, year, trimCode, availability });
            if (Array.isArray(inv) && inv.length) extras = extras.concat(inv);
          } else {
            const [aHead, cHead] = await Promise.allSettled([
              scrapeAutotraderHeadless(model, zip),
              scrapeCarsHeadless(model, zip)
            ]);
            if (aHead.status === 'fulfilled') extras = extras.concat(aHead.value);
            if (cHead.status === 'fulfilled') extras = extras.concat(cHead.value);
          }
          
          const moreDirect = extras.filter(e => isDirect(e?.link));
          listings = moreDirect.length ? moreDirect : listings;
        } catch {}
      }
      listings = listings.filter(l => isDirect(l?.link));
    }
    // Deduplicate by link for cleaner results
    const seenHasKey = new Set();
    listings = listings.filter(l => {
      const link = l?.link;
      if (!link) return false;
      if (seenHasKey.has(link)) return false;
      seenHasKey.add(link);
      return true;
    });
    setCache(cacheKey, listings, 3 * 60 * 1000);
    return res.json(listings);
  } catch (err) {
    console.error('listings error', err?.response?.data || err.message);
    // Resilient fallback on failure: try Bing direct links then generic marketplace links
    let listings = [];
    try {
      const bing = await scrapeBingListings(`Toyota ${model}`, zip);
      if (bing.length > 0) listings = listings.concat(bing);
    } catch {}
    if (listings.length === 0) {
      try {
        const ddg = await scrapeDuckListings(`Toyota ${model}`, zip);
        if (ddg.length > 0) listings = listings.concat(ddg);
      } catch {}
    }
    if (listings.length === 0) {
      try {
        if (toyotaOnly) {
          const dealer = await scrapeToyotaDealerBing(model, zip, { newOnly });
          if (Array.isArray(dealer) && dealer.length) listings = listings.concat(dealer);
          const inv = await scrapeToyotaHeadless(model, zip, { newOnly, year, trimCode, availability });
          if (Array.isArray(inv) && inv.length) listings = listings.concat(inv);
        } else {
          const [aHead, cHead] = await Promise.allSettled([
            scrapeAutotraderHeadless(model, zip),
            scrapeCarsHeadless(model, zip)
          ]);
          if (aHead.status === 'fulfilled') listings = listings.concat(aHead.value);
          if (cHead.status === 'fulfilled') listings = listings.concat(cHead.value);
        }
      } catch {}
    }
    // If forceDirect was requested, filter to direct links if any were found
    const isDirect = (u) => {
      if (typeof u !== 'string') return false;
      if (/autotrader\.com.*vehicledetails/i.test(u)) return true;
      if (/cars\.com\/vehicledetail\//i.test(u)) return true;
      if (/toyota\.com\/(inventory|search-inventory)/i.test(u)) return true;
      try {
        const url = new URL(u);
        const host = url.hostname.toLowerCase();
        const path = url.pathname.toLowerCase();
        const qs = url.search.toLowerCase();
        if (/toyota/.test(host) && !/(^|\.)toyota\.com$/.test(host)) {
          if (/\/new\//.test(path) || /inventory/.test(path) || /vin=|vehicleid=/.test(qs)) {
            return true;
          }
        }
      } catch {}
      return false;
    };
    let direct = listings.filter(l => isDirect(l?.link));
    if (direct.length > 0) {
      setCache(cacheKey, direct, 60 * 1000);
      return res.json(direct);
    }
    const fallback = toyotaOnly ? toyotaSearchInventoryLinks(model, zip, { year, trimCode, availability }) : directLinks(model, zip);
    setCache(cacheKey, fallback, 60 * 1000);
    return res.json(fallback);
  }
});

// Optional: expose dataset
app.get('/api/models', (req, res) => {
  res.json(dataset);
});

app.listen(PORT, () => {
  console.log(`Toyota AI Concierge backend running on http://localhost:${PORT}`);
});
