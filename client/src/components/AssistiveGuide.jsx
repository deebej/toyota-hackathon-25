import { useState } from 'react';
import { motion } from 'framer-motion';
import { assistiveRecommend } from '../services/api.js';

function Toggle({ id, label, checked, onChange }) {
  return (
    <label htmlFor={id} className="flex items-center gap-2 cursor-pointer">
      <input id={id} type="checkbox" className="sr-only" checked={checked} onChange={e => onChange(e.target.checked)} />
      <span className={`inline-block w-10 h-6 rounded-full transition ${checked ? 'bg-toyotaRed' : 'bg-gray-300'}`}></span>
      <span className="text-sm">{label}</span>
    </label>
  );
}

function AssistiveGuide({ onViewListings, onExplain }) {
  const [step, setStep] = useState(1);
  const [budget, setBudget] = useState('');
  const [vehicleType, setVehicleType] = useState('');
  const [fuelType, setFuelType] = useState('');
  const [familySize, setFamilySize] = useState('');
  const [needs, setNeeds] = useState({ wheelchairRamp: false, wheelchairLift: false, highSeat: false, wideDoors: false, cargoWheelchair: false });
  const [results, setResults] = useState({ models: [], reasons: [] });
  const [loading, setLoading] = useState(false);

  const next = () => setStep(s => Math.min(s + 1, 3));
  const prev = () => setStep(s => Math.max(s - 1, 1));

  const submit = async () => {
    setLoading(true);
    try {
      const payload = {
        budget: budget ? Number(budget) : null,
        vehicleType: vehicleType || null,
        fuelType: fuelType || null,
        familySize: familySize ? Number(familySize) : null,
        needs
      };
      const data = await assistiveRecommend(payload);
      setResults(data);
      setStep(3);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div aria-label="Assistive Buying Guide" className="bg-white border rounded-xl p-4 shadow-sm">
      <h2 className="text-lg font-semibold">Assistive Buying Guide</h2>
      <p className="text-sm text-gray-600">Answer a few questions and we’ll tailor recommendations.</p>

      {step === 1 && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
          <Toggle id="ramp" label="Wheelchair ramp compatibility" checked={needs.wheelchairRamp} onChange={(v) => setNeeds({ ...needs, wheelchairRamp: v })} />
          <Toggle id="lift" label="Wheelchair lift compatibility" checked={needs.wheelchairLift} onChange={(v) => setNeeds({ ...needs, wheelchairLift: v })} />
          <Toggle id="seat" label="Higher seat height (easier entry)" checked={needs.highSeat} onChange={(v) => setNeeds({ ...needs, highSeat: v })} />
          <Toggle id="doors" label="Wide door openings" checked={needs.wideDoors} onChange={(v) => setNeeds({ ...needs, wideDoors: v })} />
          <Toggle id="cargo" label="Long cargo area for wheelchair" checked={needs.cargoWheelchair} onChange={(v) => setNeeds({ ...needs, cargoWheelchair: v })} />
          <div className="col-span-1 md:col-span-2 flex justify-end mt-2">
            <button onClick={next} className="bg-toyotaDarkGray text-white px-3 py-2 rounded-lg">Next</button>
          </div>
        </motion.div>
      )}

      {step === 2 && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-3" role="form">
          <div>
            <label className="text-sm" htmlFor="budget">Budget (USD)</label>
            <input id="budget" type="number" value={budget} onChange={(e) => setBudget(e.target.value)} className="border rounded-lg p-2 w-full" />
          </div>
          <div>
            <label className="text-sm" htmlFor="fuel">Fuel Type</label>
            <select id="fuel" value={fuelType} onChange={(e) => setFuelType(e.target.value)} className="border rounded-lg p-2 w-full">
              <option value="">No preference</option>
              <option value="Gas">Gas</option>
              <option value="Hybrid">Hybrid</option>
              <option value="EV">EV</option>
            </select>
          </div>
          <div>
            <label className="text-sm" htmlFor="type">Vehicle Type</label>
            <select id="type" value={vehicleType} onChange={(e) => setVehicleType(e.target.value)} className="border rounded-lg p-2 w-full">
              <option value="">No preference</option>
              <option value="SUV">SUV</option>
              <option value="Sedan">Sedan</option>
              <option value="Truck">Truck</option>
              <option value="Hatchback">Hatchback</option>
            </select>
          </div>
          <div>
            <label className="text-sm" htmlFor="family">Family Size</label>
            <input id="family" type="number" value={familySize} onChange={(e) => setFamilySize(e.target.value)} className="border rounded-lg p-2 w-full" />
          </div>
          <div className="col-span-1 md:col-span-3 flex justify-between mt-2">
            <button onClick={prev} className="bg-gray-200 px-3 py-2 rounded-lg">Back</button>
            <button onClick={submit} className="bg-toyotaRed text-white px-3 py-2 rounded-lg">Get Recommendations</button>
          </div>
          {loading && <div className="text-sm text-gray-600">Calculating best matches…</div>}
        </motion.div>
      )}

      {step === 3 && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-3">
          <div className="text-sm text-gray-600">Why these: {results.reasons?.join(', ') || 'best overall fit'}</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-2">
            {results.models?.map((m) => (
              <div key={m} className="bg-white border rounded-xl p-3">
                <div className="font-semibold">{m}</div>
                <div className="mt-2 flex gap-2">
                  <button className="bg-toyotaDarkGray text-white px-3 py-2 rounded-lg" onClick={() => onViewListings(m)}>View Listings</button>
                  {onExplain && <button className="bg-toyotaLightGray text-black px-3 py-2 rounded-lg border" onClick={() => onExplain(m)}>Why this car?</button>}
                </div>
              </div>
            ))}
          </div>
        </motion.div>
      )}
    </div>
  );
}

export default AssistiveGuide;
