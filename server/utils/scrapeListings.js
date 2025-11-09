import axios from 'axios';
import * as cheerio from 'cheerio';
import puppeteer from 'puppeteer';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0 Safari/537.36';

async function fetchHtml(url, timeout = 8000) {
  const resp = await axios.get(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' },
    timeout
  });
  return resp.data;
}

export async function scrapeAutotrader(model, zip) {
  const modelParam = encodeURIComponent(model);
  const zipParam = encodeURIComponent(zip);
  const url = `https://www.autotrader.com/cars-for-sale?makeCodeList=TOYOTA&modelCodeList=${modelParam}&zip=${zipParam}&searchRadius=50`;
  try {
    const html = await fetchHtml(url);
    const $ = cheerio.load(html);
    const items = [];
    // Heuristic selectors—Autotrader markup can vary; be permissive.
    $('a[href*="vehicledetails"]').each((_, el) => {
      const link = $(el).attr('href');
      if (!link) return;
      // Try nearby price nodes
      let price = null;
      const text = $(el).text();
      const sibTxt = $(el).parent().text();
      const m = (text + ' ' + sibTxt).match(/\$\s?\d{2,3}[,\d]{0,3}/);
      if (m) price = m[0];
      items.push({ dealer: 'Autotrader', price, link: link.startsWith('http') ? link : `https://www.autotrader.com${link}`, location: String(zip) });
    });
    return items.slice(0, 8);
  } catch {
    return [
      { dealer: 'Autotrader', price: null, link: url, location: String(zip) }
    ];
  }
}

export async function scrapeCarsCom(model, zip) {
  const modelParam = encodeURIComponent(model);
  const zipParam = encodeURIComponent(zip);
  const url = `https://www.cars.com/shopping/results/?page_size=20&q=Toyota%20${modelParam}&zip=${zipParam}`;
  try {
    const html = await fetchHtml(url);
    const $ = cheerio.load(html);
    const items = [];
    // Cars.com commonly uses vehicle-card selectors; extract anchors and nearby price
    $('a[href*="/vehicledetail/"]').each((_, el) => {
      const link = $(el).attr('href');
      if (!link) return;
      let price = null;
      const container = $(el).closest('div');
      const text = container.text();
      const m = text.match(/\$\s?\d{2,3}[,\d]{0,3}/);
      if (m) price = m[0];
      items.push({ dealer: 'Cars.com', price, link: link.startsWith('http') ? link : `https://www.cars.com${link}`, location: String(zip) });
    });
    // If heuristic failed, fallback to site link
    if (items.length === 0) {
      return [ { dealer: 'Cars.com', price: null, link: url, location: String(zip) } ];
    }
    return items.slice(0, 8);
  } catch {
    return [
      { dealer: 'Cars.com', price: null, link: url, location: String(zip) }
    ];
  }
}

export function directLinks(model, zip) {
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

// Bing organic fallback: extract direct vehicle detail pages from Autotrader and Cars.com
export async function scrapeBingListings(model, zip) {
  const queries = [
    `site:autotrader.com vehicledetails Toyota ${model} ${zip}`,
    `site:cars.com vehicledetail Toyota ${model} ${zip}`,
    `site:autotrader.com vehicledetails Toyota ${model}`,
    `site:cars.com vehicledetail Toyota ${model}`
  ];
  const items = [];
  for (const q of queries) {
    const url = `https://www.bing.com/search?q=${encodeURIComponent(q)}&count=20`;
    try {
      const html = await fetchHtml(url, 8000);
      const $ = cheerio.load(html);
      $('li.b_algo h2 a, h2 a').each((_, el) => {
        const href = $(el).attr('href') || '';
        if (!href) return;
        const host = (() => {
          try { return new URL(href).hostname; } catch { return ''; }
        })();
        if (/autotrader\.com$/i.test(host) && /vehicledetails/i.test(href)) {
          items.push({ dealer: 'Autotrader', price: null, link: href, location: String(zip) });
        } else if (/cars\.com$/i.test(host) && /\/vehicledetail\//i.test(href)) {
          items.push({ dealer: 'Cars.com', price: null, link: href, location: String(zip) });
        }
      });
    } catch {
      // ignore and continue
    }
  }
  // Deduplicate by link
  const seen = new Set();
  const dedup = [];
  for (const it of items) {
    if (seen.has(it.link)) continue;
    seen.add(it.link);
    dedup.push(it);
  }
  return dedup.slice(0, 12);
}

// DuckDuckGo HTML fallback: simple result page easy to parse
export async function scrapeDuckListings(model, zip) {
  const queries = [
    `site:autotrader.com vehicledetails Toyota ${model} ${zip}`,
    `site:cars.com vehicledetail Toyota ${model} ${zip}`,
    `site:autotrader.com vehicledetails Toyota ${model}`,
    `site:cars.com vehicledetail Toyota ${model}`
  ];
  const items = [];
  for (const q of queries) {
    const url = `https://duckduckgo.com/html/?q=${encodeURIComponent(q)}`;
    try {
      const html = await fetchHtml(url, 8000);
      const $ = cheerio.load(html);
      $('a.result__a').each((_, el) => {
        let href = $(el).attr('href') || '';
        if (!href) return;
        // DDG wraps URLs like /l/?uddg=<encoded>; unwrap to direct link
        if (href.startsWith('/l/?')) {
          try {
            const u = new URL(`https://duckduckgo.com${href}`);
            const wrapped = u.searchParams.get('uddg');
            if (wrapped) href = decodeURIComponent(wrapped);
          } catch {}
        }
        const host = (() => { try { return new URL(href).hostname; } catch { return ''; } })();
        if (/autotrader\.com$/i.test(host) && /vehicledetails/i.test(href)) {
          items.push({ dealer: 'Autotrader', price: null, link: href, location: String(zip) });
        } else if (/cars\.com$/i.test(host) && /\/vehicledetail\//i.test(href)) {
          items.push({ dealer: 'Cars.com', price: null, link: href, location: String(zip) });
        }
      });
    } catch {
      // continue
    }
  }
  const seen = new Set();
  const dedup = [];
  for (const it of items) {
    if (seen.has(it.link)) continue;
    seen.add(it.link);
    dedup.push(it);
  }
  return dedup.slice(0, 12);
}

// Discover nearby Toyota dealership domains via Bing
async function discoverToyotaDealers(zip) {
  const q = `Toyota dealership ${zip}`;
  const url = `https://www.bing.com/search?q=${encodeURIComponent(q)}&count=20`;
  const hosts = new Set();
  try {
    const html = await fetchHtml(url, 8000);
    const $ = cheerio.load(html);
    $('li.b_algo h2 a, h2 a').each((_, el) => {
      const href = $(el).attr('href') || '';
      if (!href) return;
      let host = '';
      try { host = new URL(href).hostname; } catch {}
      if (!host) return;
      // Prefer dealer domains that include 'toyota' and are not toyota.com corporate
      if (/toyota/i.test(host) && !/(^|\.)toyota\.com$/i.test(host)) {
        hosts.add(host.toLowerCase().replace(/^www\./, ''));
      }
    });
  } catch {}
  const discovered = Array.from(hosts).slice(0, 8);
  if (discovered.length > 0) return discovered;
  // Pragmatic fallback: seeded dealers for Dallas–Fort Worth area when discovery is empty
  const z = String(zip || '').trim();
  const pref = z.slice(0, 3);
  if (["750","752","753","760"].includes(pref)) {
    return [
      'toyotaofrichardson.com',
      'toyotaofplano.com',
      'toyotaofdallas.com',
      'toyotairving.com',
      'cowboytoyota.com',
      'toyotaofprosper.com',
      'lonestartoyota.com'
    ];
  }
  return discovered;
}

// Bing: extract direct dealer listing pages from local Toyota dealership sites
export async function scrapeToyotaDealerBing(model, zip, { newOnly = true } = {}) {
  const dealers = await discoverToyotaDealers(zip);
  if (dealers.length === 0) return [];
  const items = [];
  const modelLc = String(model || '').toLowerCase();
  for (const host of dealers) {
    const queries = [
      `site:${host} Toyota ${model}` + (newOnly ? ' new' : ''),
      `site:${host} ${model} ${zip}` + (newOnly ? ' new' : ''),
      `site:${host} ${model} "New Toyota"`,
      `site:${host} ${model} /new/`
    ];
    for (const q of queries) {
      const url = `https://www.bing.com/search?q=${encodeURIComponent(q)}&count=20`;
      try {
        const html = await fetchHtml(url, 8000);
        const $ = cheerio.load(html);
        $('li.b_algo h2 a, h2 a').each((_, el) => {
          const href = $(el).attr('href') || '';
          if (!href) return;
          let h;
          try { h = new URL(href); } catch { return; }
          if (!h || !h.hostname || h.hostname.toLowerCase() !== host) return;
          const path = h.pathname.toLowerCase();
          const full = href.toLowerCase();
          const qs = h.search.toLowerCase();
          // Heuristics: direct vehicle detail pages often include '/new/Toyota/' and model name, or specific inventory detail patterns
          const isDetail = (
            /\/new\//.test(path) && /toyota/i.test(full) && modelLc && full.includes(modelLc)
          ) || (/inventory/.test(path) && modelLc && full.includes(modelLc)) || (/vin=|vehicleid=/.test(qs)) || (/\.htm$/i.test(path) && modelLc && full.includes(modelLc));
          if (isDetail) {
            items.push({ dealer: host.replace(/^www\./, ''), price: null, link: href, location: String(zip) });
          }
        });
      } catch {}
    }
  }
  // Deduplicate
  const seen = new Set();
  const dedup = [];
  for (const it of items) {
    if (seen.has(it.link)) continue;
    seen.add(it.link);
    dedup.push(it);
  }
  return dedup.slice(0, 12);
}

// Fallback: probe common dealer paths for direct model pages and detail listings
export async function scrapeToyotaDealerPatterns(model, zip, { newOnly = true } = {}) {
  const dealers = await discoverToyotaDealers(zip);
  if (dealers.length === 0) return [];
  const modelLc = String(model || '').toLowerCase();
  const paths = [
    '/new/Toyota/',
    '/new-inventory/',
    '/new-inventory/index.htm',
    '/new-vehicles/',
  ];
  const results = [];
  for (const host of dealers) {
    for (const path of paths) {
      const base = `https://${host}${path}`;
      try {
        const html = await fetchHtml(base, 8000);
        const $ = cheerio.load(html);
        $('a').each((_, el) => {
          const href = $(el).attr('href') || '';
          if (!href) return;
          let u;
          try { u = new URL(href, `https://${host}`); } catch { return; }
          const full = u.href.toLowerCase();
          if (newOnly && /used|pre[-\s]?owned/i.test(full)) return;
          const isDetail = (/\/new\//.test(full) || /inventory|vehicle|details|model/i.test(full))
            && /toyota/i.test(full) && modelLc && full.includes(modelLc);
          if (isDetail) {
            results.push({ dealer: host.replace(/^www\./, ''), price: null, link: u.href, location: String(zip) });
          }
        });
      } catch {
        // ignore network errors
      }
    }
  }
  const seen = new Set();
  const dedup = [];
  for (const r of results) {
    if (seen.has(r.link)) continue;
    seen.add(r.link);
    dedup.push(r);
  }
  return dedup.slice(0, 12);
}

// Headless: load dealer new-inventory pages and extract direct Camry detail anchors
export async function scrapeToyotaDealerHeadless(model, zip, { newOnly = true } = {}) {
  const dealers = (await discoverToyotaDealers(zip)).slice(0, 3);
  if (dealers.length === 0) return [];
  const modelLc = String(model || '').toLowerCase();
  const pages = [
    '/new-inventory/index.htm'
  ];
  const items = [];
  let browser;
  try {
    browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    const page = await browser.newPage();
    await page.setUserAgent(UA);
    for (const host of dealers) {
      for (const path of pages) {
        const url = `https://${host}${path}`;
        try {
          await page.goto(url, { waitUntil: 'networkidle0', timeout: 30000 });
          try { await page.waitForSelector('a', { timeout: 8000 }); } catch {}
          const hrefs = await page.evaluate(() => {
            const anchors = Array.from(document.querySelectorAll('a'));
            const links = anchors.map(a => (a && a.href) || '').filter(h => typeof h === 'string');
            return Array.from(new Set(links));
          });
          for (const h of hrefs) {
            try {
              const u = new URL(h);
              const hostLc = u.hostname.toLowerCase().replace(/^www\./, '');
              const dealerLc = host.toLowerCase().replace(/^www\./, '');
              if (hostLc !== dealerLc) continue;
              const pathLc = u.pathname.toLowerCase();
              const qsLc = u.search.toLowerCase();
              const fullLc = h.toLowerCase();
              if (newOnly && /used|pre[-\s]?owned/.test(fullLc)) continue;
              const isDetail = (/\/new\//.test(pathLc) || /inventory|vehicle|details|model/.test(pathLc) || /\.htm$/i.test(pathLc) || /vin=|vehicleid=/.test(qsLc)) && /toyota/.test(fullLc) && (modelLc ? fullLc.includes(modelLc) : true);
              if (isDetail) items.push({ dealer: host.replace(/^www\./, ''), price: null, link: h, location: String(zip) });
            } catch { /* ignore bad hrefs */ }
          }
        } catch { /* ignore navigation errors */ }
      }
    }
  } catch { /* fall through */ }
  finally {
    if (browser) { try { await browser.close(); } catch {} }
  }
  const seen = new Set();
  const dedup = [];
  for (const it of items) {
    if (seen.has(it.link)) continue;
    seen.add(it.link);
    dedup.push(it);
  }
  return dedup.slice(0, 12);
}

// Headless fallback using Puppeteer to capture JS-rendered anchors
export async function scrapeAutotraderHeadless(model, zip) {
  const modelParam = encodeURIComponent(model);
  const zipParam = encodeURIComponent(zip);
  const url = `https://www.autotrader.com/cars-for-sale?makeCodeList=TOYOTA&modelCodeList=${modelParam}&zip=${zipParam}&searchRadius=50`;
  let browser;
  try {
    browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    const page = await browser.newPage();
    await page.setUserAgent(UA);
    await page.goto(url, { waitUntil: 'networkidle0', timeout: 30000 });
    // Wait explicitly for detail anchors to appear
    try { await page.waitForSelector('a[href*="vehicledetails"]', { timeout: 10000 }); } catch {}
    // Try multiple selectors commonly used on Autotrader SRP
    const hrefs = await page.evaluate(() => {
      const anchors = Array.from(document.querySelectorAll('a'));
      const links = anchors
        .map(a => (a && a.href) || '')
        .filter(h => /autotrader\.com\/cars-for-sale\/vehicledetails/i.test(h));
      return Array.from(new Set(links));
    });
    const items = hrefs.slice(0, 10).map(h => ({ dealer: 'Autotrader', price: null, link: h, location: String(zip) }));
    return items;
  } catch {
    return [ { dealer: 'Autotrader', price: null, link: url, location: String(zip) } ];
  } finally {
    if (browser) {
      try { await browser.close(); } catch {}
    }
  }
}

export async function scrapeCarsHeadless(model, zip) {
  const modelParam = encodeURIComponent(model);
  const zipParam = encodeURIComponent(zip);
  const url = `https://www.cars.com/shopping/results/?page_size=20&q=Toyota%20${modelParam}&zip=${zipParam}`;
  let browser;
  try {
    browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    const page = await browser.newPage();
    await page.setUserAgent(UA);
    await page.goto(url, { waitUntil: 'networkidle0', timeout: 30000 });
    try { await page.waitForSelector('a[href*="/vehicledetail/"]', { timeout: 10000 }); } catch {}
    const hrefs = await page.evaluate(() => {
      const anchors = Array.from(document.querySelectorAll('a'));
      const links = anchors
        .map(a => (a && a.href) || '')
        .filter(h => /cars\.com\/vehicledetail\//i.test(h));
      return Array.from(new Set(links));
    });
    const items = hrefs.slice(0, 10).map(h => ({ dealer: 'Cars.com', price: null, link: h, location: String(zip) }));
    return items;
  } catch {
    return [ { dealer: 'Cars.com', price: null, link: url, location: String(zip) } ];
  } finally {
    if (browser) {
      try { await browser.close(); } catch {}
    }
  }
}

// Toyota.com Inventory: headless scrape to extract direct listing anchors
export async function scrapeToyotaHeadless(model, zip, { newOnly = true, year = null, trimCode = null, availability = null } = {}) {
  const modelParam = encodeURIComponent(model);
  const zipParam = encodeURIComponent(zip);
  // Prefer the model-specific Search Inventory route for direct user navigation
  const slug = String(model || '').toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
  const params = [];
  if (year) params.push(`year=${encodeURIComponent(year)}`);
  if (trimCode) params.push(`trimCode=${encodeURIComponent(trimCode)}`);
  if (Array.isArray(availability) && availability.length) params.push(`availability[]=${encodeURIComponent(availability.join(','))}`);
  const qs = params.length ? `?${params.join('&')}` : '';
  const url = `https://www.toyota.com/search-inventory/model/${slug}/${qs}`;
  let browser;
  try {
    browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    const page = await browser.newPage();
    await page.setUserAgent(UA);
    await page.goto(url, { waitUntil: 'networkidle0', timeout: 30000 });
    try { await page.waitForSelector('a[href*="/inventory"], a[href*="vin="]', { timeout: 12000 }); } catch {}
    const hrefs = await page.evaluate(() => {
      const anchors = Array.from(document.querySelectorAll('a'));
      const links = anchors
        .map(a => (a && a.href) || '')
        .filter(h => /toyota\.com\/inventory/i.test(h) && (/\bvin=/i.test(h) || /\bvehicleId=/i.test(h)));
      return Array.from(new Set(links));
    });
    const items = hrefs.slice(0, 12).map(h => ({ dealer: 'Toyota.com Inventory', price: null, link: h, location: String(zip) }));
    return items.length ? items : [ { dealer: 'Toyota.com Inventory', price: null, link: url, location: String(zip) } ];
  } catch {
    return [ { dealer: 'Toyota.com Inventory', price: null, link: url, location: String(zip) } ];
  } finally {
    if (browser) { try { await browser.close(); } catch {} }
  }
}

// Direct Toyota inventory search link (no scraping)
export function toyotaDirectLinks(model, zip, { newOnly = true } = {}) {
  const modelParam = encodeURIComponent(model);
  const zipParam = encodeURIComponent(zip);
  const condParam = newOnly ? '&condition=New' : '';
  const toyotaInv = `https://www.toyota.com/inventory?zip=${zipParam}&keyword=${modelParam}${condParam}`;
  return [ { dealer: 'Toyota.com Inventory', price: null, link: toyotaInv, location: String(zip) } ];
}

// Direct Toyota Search Inventory link builder (model path variant)
export function toyotaSearchInventoryLinks(model, zip, { year = null, trimCode = null, availability = null } = {}) {
  const slug = String(model || '').toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
  const params = [];
  if (year) params.push(`year=${encodeURIComponent(year)}`);
  if (trimCode) params.push(`trimCode=${encodeURIComponent(trimCode)}`);
  if (Array.isArray(availability) && availability.length) {
    params.push(`availability[]=${encodeURIComponent(availability.join(','))}`);
  }
  const qs = params.length ? `?${params.join('&')}` : '';
  const url = `https://www.toyota.com/search-inventory/model/${slug}/${qs}`;
  return [ { dealer: 'Toyota.com Inventory', price: null, link: url, location: String(zip) } ];
}
