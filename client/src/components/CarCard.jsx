import { useMemo, useState } from 'react';

function CarCard({ model, details, onViewListings, onExplain }) {
  const basePrice = details?.price || 30000;
  const [down, setDown] = useState(5000);
  const [apr, setApr] = useState(4.9);
  const [term, setTerm] = useState(60);

  const monthly = useMemo(() => {
    const principal = Math.max(basePrice - Number(down || 0), 0);
    const r = Number(apr || 0) / 100 / 12;
    const n = Number(term || 1);
    if (r <= 0) return principal / n;
    return principal * r / (1 - Math.pow(1 + r, -n));
  }, [basePrice, down, apr, term]);

  return (
    <div className="bg-white border rounded-xl p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <h4 className="font-semibold text-lg">{model}</h4>
        <span className="text-sm text-gray-500">Toyota</span>
      </div>
      <div className="mt-2 text-sm text-gray-700">
        {details ? (
          <>
            <div>Type: {details.type}</div>
            <div>Fuel: {details.fuel}</div>
            <div>MPG: {details.mpg}</div>
            <div>Passengers: {details.passengers}</div>
            <div className="mt-1 font-semibold">Starting around ${details.price.toLocaleString()}</div>
          </>
        ) : (
          <div>Specs loading...</div>
        )}
      </div>
      {/* Finance Estimator */}
      <div className="mt-3 border-t pt-3">
        <div className="text-sm font-semibold">Finance Estimator</div>
        <div className="text-xs text-gray-600">Approximate monthly payment</div>
        <div className="mt-2 grid grid-cols-3 gap-2">
          <input
            type="number"
            value={down}
            onChange={(e) => setDown(Number(e.target.value))}
            placeholder="Down $"
            className="border rounded-lg p-2 text-sm"
          />
          <select value={term} onChange={(e) => setTerm(Number(e.target.value))} className="border rounded-lg p-2 text-sm">
            <option value={36}>36 mo</option>
            <option value={48}>48 mo</option>
            <option value={60}>60 mo</option>
          </select>
          <input
            type="number"
            step="0.1"
            value={apr}
            onChange={(e) => setApr(Number(e.target.value))}
            placeholder="APR %"
            className="border rounded-lg p-2 text-sm"
          />
        </div>
        <div className="mt-2 text-sm">
          Est. monthly: <span className="font-semibold">${monthly.toFixed(0)}</span>
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <button
          className="bg-toyotaDarkGray text-white px-3 py-2 rounded-lg hover:opacity-90"
          onClick={onViewListings}
        >
          View Local Listings
        </button>
        {onExplain && (
          <button
            className="bg-toyotaLightGray text-black px-3 py-2 rounded-lg hover:opacity-90 border"
            onClick={onExplain}
          >
            Why this car?
          </button>
        )}
      </div>
    </div>
  );
}

export default CarCard;
