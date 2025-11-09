import axios from 'axios';
import dataset from '../data/toyotaModels.json';
import { recommendFromDataset } from '../utils/recommend.js';

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:4000';

export async function createSession(sessionId) {
  const { data } = await axios.post(`${API_BASE}/api/session`, { sessionId });
  return data.sessionId;
}

export async function chat(message, sessionId, history) {
  const { data } = await axios.post(`${API_BASE}/api/chat`, { message, sessionId, history });
  return data;
}

export async function getListings(model, zip) {
  try {
    const { data } = await axios.get(`${API_BASE}/api/listings`, { params: { model, zip } });
    return data;
  } catch (err) {
    // Client-side graceful fallback: provide targeted links when backend is unreachable
    const modelParam = encodeURIComponent(model);
    const zipParam = encodeURIComponent(zip);
    const autotrader = `https://www.autotrader.com/cars-for-sale?makeCodeList=TOYOTA&modelCodeList=${modelParam}&zip=${zipParam}&searchRadius=50`;
    const cars = `https://www.cars.com/shopping/results/?page_size=20&q=Toyota%20${modelParam}&zip=${zipParam}`;
    const toyotaInv = `https://www.toyota.com/inventory?zip=${zipParam}&keyword=${modelParam}`;
    return [
      { dealer: 'Autotrader', price: null, link: autotrader, location: String(zip) },
      { dealer: 'Cars.com', price: null, link: cars, location: String(zip) },
      { dealer: 'Toyota.com Inventory', price: null, link: toyotaInv, location: String(zip) }
    ];
  }
}

export async function getModels() {
  const { data } = await axios.get(`${API_BASE}/api/models`);
  return data;
}

export async function assistiveRecommend(payload) {
  try {
    const { data } = await axios.post(`${API_BASE}/api/assistive`, payload);
    return data;
  } catch (err) {
    // Local fallback: compute recommendations client-side
    const models = recommendFromDataset(dataset, payload || {});
    const reasons = [];
    const needs = (payload && payload.needs) || {};
    if (needs.wheelchairRamp) reasons.push('ramp compatibility');
    if (needs.wheelchairLift) reasons.push('lift compatibility');
    if (needs.highSeat) reasons.push('higher seat height');
    if (needs.wideDoors) reasons.push('wide door openings');
    if (needs.cargoWheelchair) reasons.push('long cargo area');
    if (payload?.familySize && Number.isFinite(payload.familySize)) reasons.push(`${payload.familySize}+ passenger seating`);
    if (payload?.fuelType) reasons.push(`${payload.fuelType} powertrain`);
    return { models, reasons };
  }
}
