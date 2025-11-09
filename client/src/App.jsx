import { useEffect, useMemo, useState } from 'react';
import { v4 as uuidv4 } from 'uuid'; // we will inline a simple UUID if not installed
import { motion } from 'framer-motion';
import { createSession, chat, getListings, getModels, assistiveRecommend } from './services/api.js';
import Header from './components/Header.jsx';
import ChatWindow from './components/ChatWindow.jsx';
import ChatInput from './components/ChatInput.jsx';
import CarCard from './components/CarCard.jsx';
import ListingCard from './components/ListingCard.jsx';
import Loader from './components/Loader.jsx';
import AssistiveGuide from './components/AssistiveGuide.jsx';
import VoiceAssistant from './components/VoiceAssistant.jsx';

function App() {
  const [sessionId, setSessionId] = useState('');
  const [messages, setMessages] = useState([
    { role: 'assistant', content: "Hi, I’m your Toyota Car Advisor! Let’s find your perfect car." }
  ]);
  const [loading, setLoading] = useState(false);
  const [recommendedModels, setRecommendedModels] = useState([]);
  const [listings, setListings] = useState([]);
  const [zip, setZip] = useState('');
  const [modelsData, setModelsData] = useState([]);
  const [showAssistiveGuide, setShowAssistiveGuide] = useState(false);

  // UUID fallback if uuid package not available
  const genId = useMemo(() => {
    try {
      return uuidv4;
    } catch {
      return () => Math.random().toString(36).slice(2);
    }
  }, []);

  useEffect(() => {
    const init = async () => {
      const sid = await createSession(genId());
      setSessionId(sid);
      const data = await getModels();
      setModelsData(data);
    };
    init();
  }, [genId]);

  const onSend = async (text) => {
    if (!text.trim()) return;

    const newMessages = [...messages, { role: 'user', content: text }];
    setMessages(newMessages);
    setLoading(true);
    setListings([]); // clear listings when new query comes

    try {
      const data = await chat(text, sessionId, newMessages);
      setMessages([...newMessages, { role: 'assistant', content: data.response }]);
      setRecommendedModels(data.models || []);
    } catch (e) {
      // Client-side graceful fallback: parse simple preferences and ask assistive endpoint
      const t = String(text).toLowerCase();
      const parseBudget = () => {
        const underAny = t.match(/(?:under|below|less\s+than)\s*\$?\s*([\d,]+)\s*k?/);
        const dollarExact = t.match(/\$\s*([\d,]{2,6})/);
        const kExact = t.match(/\b(\d{2,3})\s*k\b/);
        if (underAny) {
          const val = underAny[1].replace(/[,]/g, '');
          return parseInt(val, 10) * (underAny[0].includes('k') ? 1000 : 1);
        } else if (kExact) {
          return parseInt(kExact[1], 10) * 1000;
        } else if (dollarExact) {
          const val = dollarExact[1].replace(/[,]/g, '');
          return parseInt(val, 10);
        }
        return null;
      };
      const budget = parseBudget();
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

      try {
        // Aggregate session memory from prior user messages
        const mem = (() => {
          const agg = { budget: null, vehicleType: null, fuelType: null, familySize: null, preferences: [] };
          const prefSet = new Set();
          for (const m of messages) {
            if (m.role !== 'user') continue;
            const t2 = String(m.content || '').toLowerCase();
            // budget
            let b2 = null;
            const bMatch2 = t2.match(/\$?(\d{2,3})k/) || t2.match(/under\s*\$?(\d{2,3})[, ]?000/);
            if (bMatch2) b2 = parseInt(bMatch2[1], 10) * 1000;
            else {
              const num2 = t2.match(/\$?(\d{2,3})[, ]?000/);
              if (num2) b2 = parseInt(num2[1], 10) * 1000;
            }
            if (b2) agg.budget = b2;
            // vehicle type
            let vt2 = null;
            if (t2.includes('suv')) vt2 = 'SUV';
            else if (t2.includes('minivan')) vt2 = 'Minivan';
            else if (t2.includes('truck')) vt2 = 'Truck';
            if (vt2) agg.vehicleType = vt2;
            // fuel type
            let ft2 = null;
            if (t2.includes('hybrid')) ft2 = 'Hybrid';
            else if (t2.includes('ev') || t2.includes('electric')) ft2 = 'EV';
            else if (t2.includes('gas')) ft2 = 'Gas';
            if (ft2) agg.fuelType = ft2;
            // family size
            const fam2 = t2.match(/family\s*of\s*(\d)/) || t2.match(/(\d)\s*(?:people|person|adults|kids)/);
            if (fam2) agg.familySize = parseInt(fam2[1], 10);
            // preferences keywords
            const pw = ['awd','blind spot','lane','adaptive cruise','ramp','wheelchair','cargo'];
            for (const w of pw) if (t2.includes(w)) prefSet.add(w);
          }
          agg.preferences = Array.from(prefSet);
          return agg;
        })();

        const mergedPrefs = {
          budget: budget ?? mem.budget ?? null,
          vehicleType: vehicleType ?? mem.vehicleType ?? null,
          fuelType: fuelType ?? mem.fuelType ?? null,
          familySize: familySize ?? mem.familySize ?? null,
          needs: {},
          preferences: mem.preferences
        };

        const result = await assistiveRecommend(mergedPrefs);
        const reasons = result.reasons?.length ? `Based on your ${result.reasons.join(', ')}` : 'Based on your preferences';
        const msg = `${reasons}, good matches are: ${(result.models || []).join(', ')}.`;
        setMessages([...newMessages, { role: 'assistant', content: msg }]);
        setRecommendedModels(result.models || []);
      } catch {
        setMessages([...newMessages, { role: 'assistant', content: 'I hit a network issue. Please check the backend (http://localhost:4000) and try again.' }]);
      }
    } finally {
      setLoading(false);
    }
  };

  const viewListings = async (model) => {
    if (!zip || zip.length < 5) {
      setMessages([...messages, { role: 'assistant', content: 'Please enter a valid ZIP (e.g., 75001).' }]);
      return;
    }
    setLoading(true);
    try {
      const data = await getListings(model, zip);
      setListings(data);
    } catch (err) {
      console.error('Listings error', err);
      setListings([]);
      setMessages([...messages, { role: 'assistant', content: `I couldn’t reach the listings service for ${model} near ${zip}. Please ensure the server at http://localhost:4000 is running, then try again.` }]);
    } finally {
      setLoading(false);
    }
  };

  const modelDetails = (name) => modelsData.find(m => m.model.toLowerCase() === String(name).toLowerCase());

  const explainModel = async (model) => {
    const text = `Why is the Toyota ${model} a good match for me?`;
    const newMessages = [...messages, { role: 'user', content: text }];
    setMessages(newMessages);
    setLoading(true);
    try {
      const data = await chat(text, sessionId, newMessages);
      setMessages([...newMessages, { role: 'assistant', content: data.response }]);
      if (Array.isArray(data.models)) {
        setRecommendedModels(data.models);
      }
    } catch (e) {
      setMessages([...newMessages, { role: 'assistant', content: 'Here’s why: great reliability, strong value, and fit for your preferences.' }]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <Header onToggleGuide={() => setShowAssistiveGuide(v => !v)} />
      <main id="main" className="flex-1 container mx-auto p-4 max-w-4xl" role="main">
        <div className="bg-toyotaWhite rounded-xl shadow-sm p-4">
          {showAssistiveGuide && (
            <div className="mb-4">
              <AssistiveGuide onViewListings={viewListings} onExplain={explainModel} />
            </div>
          )}
          <ChatWindow messages={messages} isTyping={loading} />
          {loading && <Loader />}
          <div className="mt-4 flex items-center gap-2">
            <input
              type="text"
              placeholder="Enter ZIP (e.g., 75001)"
              value={zip}
              onChange={(e) => setZip(e.target.value)}
              className="border rounded-lg p-2 w-40"
            />
            <span className="text-xs text-gray-500">Use this ZIP for local listings</span>
          </div>

          {/* Car Recommendations */}
          {recommendedModels.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25 }}
              className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4"
            >
              {recommendedModels.map((m) => (
                <CarCard
                  key={m}
                  model={m}
                  details={modelDetails(m)}
                  onViewListings={() => viewListings(m)}
                  onExplain={() => explainModel(m)}
                />
              ))}
            </motion.div>
          )}

          {/* Listings */}
          {listings.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25 }}
              className="mt-6"
            >
              <h3 className="text-lg font-semibold mb-2">Local Listings</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {listings.map((l, idx) => (
                  <ListingCard key={idx} listing={l} />
                ))}
              </div>
            </motion.div>
          )}
        </div>

        <ChatInput onSend={onSend} />
      </main>
      <footer className="text-center text-xs text-gray-500 py-4">
        Toyota AI Concierge · Hackathon Demo
      </footer>
      <VoiceAssistant
        messages={messages}
        onSend={onSend}
        onExplain={explainModel}
        onViewListings={viewListings}
        setZip={setZip}
        toggleGuide={() => setShowAssistiveGuide(true)}
      />
    </div>
  );
}

export default App;
