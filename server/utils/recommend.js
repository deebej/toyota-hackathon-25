export function recommendFromDataset(dataset, prefs) {
  const {
    budget = null,
    vehicleType = null,
    fuelType = null,
    familySize = null,
    preferences = [],
    needs = {}
  } = prefs || {};

  const prefSet = new Set((preferences || []).map(p => String(p).toLowerCase()));
  const vt = vehicleType ? String(vehicleType).toLowerCase() : null;
  const ft = fuelType ? String(fuelType).toLowerCase() : null;

  // Allow slight budget tolerance so near‑budget options aren’t excluded
  const budgetMax = budget && Number.isFinite(budget) ? budget + 2000 : null;

  const scored = dataset
    .filter(m => {
      if (budgetMax && m.price > budgetMax) return false;
      if (vt && m.type.toLowerCase() !== vt) return false;
      if (ft && m.fuel.toLowerCase() !== ft) return false;
      if (familySize && Number.isFinite(familySize) && m.passengers < familySize) return false;
      return true;
    })
    .map(m => {
      let score = 0;

      // Base desirability: balance mpg and price
      const mpgNorm = Math.min(Math.max(m.mpg / 60, 0), 1); // cap at 60 mpg
      const priceNorm = Math.min(Math.max(m.price / 60000, 0), 1); // normalize up to 60k
      score += mpgNorm * 12; // prefer efficiency
      score += (1 - priceNorm) * 8; // prefer affordability

      // Strong matches
      if (vt && m.type.toLowerCase() === vt) score += 20;
      if (ft && m.fuel.toLowerCase() === ft) score += 15;

      // Family/seating
      if (familySize && Number.isFinite(familySize)) {
        if (m.passengers >= familySize) score += 10;
        else score -= 20;
        // Prefer roomier body styles for larger families
        if (familySize >= 5) {
          if (m.type.toLowerCase() === 'suv' || m.type.toLowerCase() === 'minivan') score += 6;
          if (m.type.toLowerCase() === 'sedan' || m.type.toLowerCase() === 'hatchback') score -= 4;
        }
      }

      // Preferences
      if (prefSet.has('awd')) {
        if (m.type.toLowerCase() === 'suv' || m.type.toLowerCase() === 'truck') score += 6;
      }
      if (prefSet.has('sportier') || prefSet.has('sport')) {
        if (m.model.toLowerCase().includes('camry')) score += 8;
      }
      if (prefSet.has('cheap') || prefSet.has('cheaper') || prefSet.has('budget')) {
        score += (1 - priceNorm) * 10; // extra weight for affordability
      }
      if (prefSet.has('commute')) {
        score += mpgNorm * 10; // commuting benefits from mpg
      }
      if (prefSet.has('cargo')) {
        if (m.type.toLowerCase() === 'suv') score += 8;
        if (m.model.toLowerCase().includes('highlander')) score += 4; // larger cargo/3rd row
      }
      if (prefSet.has('towing')) {
        if (m.model.toLowerCase().includes('tacoma')) score += 12;
      }
      if (prefSet.has('third_row')) {
        if (m.passengers >= 7) score += 10; // Highlander
      }

      // Gentle bias: Hybrids rank up when budget allows
      if (!ft && m.fuel.toLowerCase() === 'hybrid') score += 4;

      // Accessibility needs
      const a = m.access || {};
      if (needs.wheelchairRamp && a.ramp) score += 20;
      if (needs.wheelchairLift && a.lift) score += 20;
      if (needs.highSeat) {
        if (a.seatHeight === 'high') score += 12; else if (a.seatHeight === 'medium') score += 6; else score -= 6;
      }
      if (needs.wideDoors && a.doors === 'wide') score += 10;
      if (needs.cargoWheelchair) {
        if (a.cargo === 'long') score += 12; else if (a.cargo === 'medium') score += 6; else score -= 6;
      }

      return { model: m.model, score };
    })
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, 3).map(s => s.model);
}
