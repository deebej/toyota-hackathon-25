import { useEffect, useRef, useState } from 'react';

const SpeechRecognition = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);

function VoiceAssistant({ messages, onSend, onExplain, onViewListings, setZip, toggleGuide }) {
  const [listening, setListening] = useState(false);
  const [voiceOutput, setVoiceOutput] = useState(true);
  const recogRef = useRef(null);
  const lastSpokenRef = useRef('');

  // Speak assistant responses
  useEffect(() => {
    if (!voiceOutput) return;
    const last = messages?.[messages.length - 1];
    if (last && last.role === 'assistant') {
      const text = String(last.content || '');
      if (text && text !== lastSpokenRef.current && 'speechSynthesis' in window) {
        const u = new SpeechSynthesisUtterance(text);
        u.rate = 1;
        u.pitch = 1;
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(u);
        lastSpokenRef.current = text;
      }
    }
  }, [messages, voiceOutput]);

  const startListening = () => {
    if (!SpeechRecognition) return alert('Voice recognition not supported in this browser.');
    const recog = new SpeechRecognition();
    recog.lang = 'en-US';
    recog.interimResults = false;
    recog.maxAlternatives = 1;
    recog.onresult = (e) => {
      const transcript = (e.results?.[0]?.[0]?.transcript || '').toLowerCase();
      handleCommand(transcript);
    };
    recog.onerror = () => setListening(false);
    recog.onend = () => setListening(false);
    recogRef.current = recog;
    setListening(true);
    recog.start();
  };

  const handleCommand = (t) => {
    // Commands: guide, listings for <model>, explain <model>, set zip <code>, search <query>
    if (/guide/.test(t)) {
      toggleGuide?.(true);
      return;
    }
    const zipMatch = t.match(/zip\s*(\d{5})/);
    if (zipMatch) {
      setZip?.(zipMatch[1]);
      return;
    }
    const listingsMatch = t.match(/listings\s*(?:for)?\s*([a-z0-9\s]+)/);
    if (listingsMatch) {
      const model = listingsMatch[1].trim();
      onViewListings?.(model);
      return;
    }
    const explainMatch = t.match(/explain\s*([a-z0-9\s]+)/);
    if (explainMatch) {
      const model = explainMatch[1].trim();
      onExplain?.(model);
      return;
    }
    // Default: treat as chat message
    onSend?.(t);
  };

  return (
    <div className="fixed bottom-[5.5rem] right-4 flex items-center gap-2">
      <button
        aria-label="Voice assistant"
        onClick={startListening}
        className={`w-12 h-12 rounded-full shadow-md ${listening ? 'bg-toyotaRed text-white' : 'bg-white border'}`}
        title={listening ? 'Listening…' : 'Tap to speak'}
      >
        🎤
      </button>
      <label className="flex items-center gap-1 text-xs bg-white border rounded-lg px-2 py-1">
        <input type="checkbox" checked={voiceOutput} onChange={e => setVoiceOutput(e.target.checked)} />
        Voice output
      </label>
    </div>
  );
}

export default VoiceAssistant;
