/* CardPulse — sources publiques sans clé API ni crédits.
   Pokémon : TCGdex (catalogue, images, Cardmarket EUR).
   Riftbound : RiftHunt (catalogue, images, Cardmarket EUR et historique).
*/
const SOURCES = {
  pokemon: "https://api.tcgdex.net/v2/fr",
  riftbound: "https://api.rifthunt.com"
};
const MARKET_CACHE = "cardpulse_market_cache_v3";
const BOOSTER_CACHE = "cardpulse_booster_cache_v3";
const COLLECTION_STORAGE = "cardpulse_collection_v3";
const WATCH_STORAGE = "cardpulse_watch_v3";
const AUTO_REFRESH_MS = 24 * 60 * 60 * 1000;

let game = "pokemon";
let marketItems = [];
let sealedItems = [];
let selectedProduct = null;
let collection = readStore(COLLECTION_STORAGE, []);
let watchlist = new Set(readStore(WATCH_STORAGE, []));
let toastTimer;
const $ = (selector) => document.querySelector(selector);
const money = (value) => Number(value).toLocaleString("fr-BE", {style:"currency",currency:"EUR"});
const safeText = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function readStore(key, fallback) { try { return JSON.parse(localStorage.getItem(key) || "null") ?? fallback; } catch { return fallback; } }
function saveStore(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }
function notify(message) {
  const toast = $("#toast"); if (!toast) return;
  toast.textContent = message; toast.style.display = "block";
  clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.style.display = "none", 2600);
}
function showPage(name) {
  document.querySelectorAll(".nav-link").forEach((button) => button.classList.toggle("active", button.dataset.page === name));
  document.querySelectorAll(".page").forEach((page) => page.classList.toggle("hidden", page.id !== `page-${name}`));
}
function formatDate(date) {
  if (!date) return "date indisponible";
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime()) ? "date indisponible" : parsed.toLocaleDateString("fr-BE", {day:"2-digit",month:"2-digit",year:"numeric"});
}
async function getJson(url) {
  const response = await fetch(url, {headers:{"Accept":"application/json"}});
  if (!response.ok) throw new Error(`Source indisponible (${response.status})`);
  return response.json();
}
async function mapLimit(items, limit, mapper) {
  const out = new Array(items.length); let cursor = 0;
  const workers = Array.from({length:Math.min(limit, items.length)}, async () => {
    while (cursor < items.length) { const index = cursor++; try { out[index] = await mapper(items[index], index); } catch { out[index] = null; } }
  });
  await Promise.all(workers); return out.filter(Boolean);
}
function imageUrl(base, size = "high") {
  if (!base) return "";
  if (/\.(png|jpe?g|webp)(\?|$)/i.test(base)) return base;
  return `${base}/${size}.webp`;
}
function cardmarketSearch(name, gameName) {
  const category = gameName === "riftbound" ? "Riftbound" : "Pokemon";
  return `https://www.cardmarket.com/en/${category}/Products/Search?searchString=${encodeURIComponent(name || "")}`;
}
function normalizePokemon(card) {
  const cm = card.pricing?.cardmarket;
  if (!cm) return null;
  const recent = Number(cm.avg7);
  const baseline = Number(cm.avg30);
  const price = Number(cm.trend ?? cm.avg7 ?? cm.avg ?? cm.low);
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(recent) || !Number.isFinite(baseline) || baseline <= 0) return null;
  const change = ((recent - baseline) / baseline) * 100;
  return {
    id:`pokemon:${card.id}`, game:"pokemon",
    card:{name:card.name, edition:card.set?.name || "Extension Pokémon", number:card.localId || "", rarity:card.rarity || "", image_url:imageUrl(card.image), url:cm.idProduct ? `https://www.cardmarket.com/en/Pokemon/Products?idProduct=${cm.idProduct}` : cardmarketSearch(card.name,"pokemon")},
    price, change_pct:change, observed_at:cm.updated || card.updated || null,
    comparison:"moyenne 7 j. vs 30 j."
  };
}
async function loadPokemonMarket() {
  const sets = await getJson(`${SOURCES.pokemon}/sets`);
  const latestSets = (sets || []).filter(s => s.id).sort((a,b) => String(b.releaseDate || "").localeCompare(String(a.releaseDate || ""))).slice(0,7);
  const details = await mapLimit(latestSets, 5, s => getJson(`${SOURCES.pokemon}/sets/${encodeURIComponent(s.id)}`));
  const candidates = [];
  details.forEach(set => (set.cards || []).forEach(card => { if (card.id) candidates.push({...card, _setName:set.name}); }));
  // Un échantillon régulier des extensions récentes évite de télécharger des centaines de fiches.
  const selected = [];
  const stride = Math.max(1, Math.floor(candidates.length / 70));
  candidates.filter((_, i) => i % stride === 0).slice(0,70).forEach(card => selected.push(card));
  const fullCards = await mapLimit(selected, 8, card => getJson(`${SOURCES.pokemon}/cards/${encodeURIComponent(card.id)}`));
  return fullCards.map(normalizePokemon).filter(item => item && item.change_pct < -0.1).sort((a,b) => a.change_pct - b.change_pct).slice(0,35);
}
function getRiftmarketPrice(row) {
  const sources = [row?.cardmarket, row?.finishes, row];
  for (const source of sources) {
    if (!source) continue;
    for (const finish of ["normal","foil"]) {
      const p = source[finish];
      const amount = Number(p?.trend ?? p?.market ?? p?.price ?? p?.low ?? p?.avg);
      if (Number.isFinite(amount) && amount > 0) return {amount, finish};
    }
    const amount = Number(source.trend ?? source.price ?? source.low ?? source.avg);
    if (Number.isFinite(amount) && amount > 0) return {amount, finish:"normal"};
  }
  return null;
}
function getRiftHistoryValues(history) {
  const cm = history?.series?.cardmarket;
  if (!cm) return [];
  const normal = cm.normal || [];
  const foil = cm.foil || [];
  const finish = normal.some(value => Number.isFinite(Number(value)) && Number(value) > 0) ? normal : foil;
  return (history.dates || []).map((date, index) => ({date, value:finish[index]})).filter(point => Number.isFinite(Number(point.value)) && Number(point.value) > 0);
}
async function loadRiftboundMarket() {
  const [cardsPayload, pricesPayload] = await Promise.all([
    getJson(`${SOURCES.riftbound}/bulk/cards`),
    getJson(`${SOURCES.riftbound}/bulk/prices`)
  ]);
  const cards = cardsPayload.cards || cardsPayload.data || [];
  const priceRows = pricesPayload.cardmarket?.prices || pricesPayload.cardmarket_prices || pricesPayload.prices || [];
  const pricesById = new Map(priceRows.map(row => [row.printing_id || row.printingId, row]));
  const candidates = cards.map(card => {
    const id = card.printing_id || card.printingId;
    const priceRow = pricesById.get(id);
    const quote = getRiftmarketPrice(priceRow) || getRiftmarketPrice(card.cardmarket_prices || card.cardmarketPrices);
    return {card, priceRow, quote};
  }).filter(item => item.quote && (item.card.riftboundId || item.card.riftbound_id));
  candidates.sort((a,b) => b.quote.amount - a.quote.amount);
  const selected = candidates.slice(0,28);
  const withHistory = await mapLimit(selected, 5, async item => {
    const card = item.card;
    const riftId = card.riftboundId || card.riftbound_id;
    const params = new URLSearchParams({range:"1m",source:"cardmarket",finish:item.quote.finish});
    if (card.collector) params.set("collector", card.collector);
    else if (card.collector_number) params.set("collector", card.collector_number);
    if (card.slug) params.set("slug", card.slug);
    const history = await getJson(`${SOURCES.riftbound}/prices/${encodeURIComponent(riftId)}/history?${params}`);
    const points = getRiftHistoryValues(history);
    if (points.length < 2) return null;
    const latest = points[points.length - 1];
    const targetTime = new Date(latest.date).getTime() - 7 * 86400000;
    let previous = points[0];
    for (const point of points) if (new Date(point.date).getTime() <= targetTime) previous = point;
    if (!previous || previous.value <= 0) return null;
    const change = ((latest.value - previous.value) / previous.value) * 100;
    if (change >= -0.1) return null;
    const name = card.name || card.cleanName || "Carte Riftbound";
    const image = card.images?.normal || card.imgUrl || card.image || "";
    const cardUrl = card.rifthunt_uri ? `https://rifthunt.com${card.rifthunt_uri}` : card.cardmarketUrl || cardmarketSearch(name,"riftbound");
    return {id:`riftbound:${card.printing_id || card.printingId}`,game:"riftbound",card:{name,edition:card.setName || card.set || "Riftbound",number:card.collector || card.num || "",rarity:card.rarity || "",image_url:image,url:cardUrl},price:latest.value,change_pct:change,observed_at:latest.date,comparison:"7 derniers jours",finish:item.quote.finish};
  });
  return withHistory.sort((a,b) => a.change_pct - b.change_pct).slice(0,35);
}
function updateMarketStats() {
  const drops = marketItems.filter(item => Number(item.change_pct) < 0);
  $("#statCount").textContent = String(watchlist.size).padStart(2,"0");
  $("#statDown").textContent = String(drops.length).padStart(2,"0");
  const best = drops.length ? Math.min(...drops.map(item => Number(item.change_pct))) : null;
  $("#statBestDrop").textContent = best == null ? "—" : `${best.toFixed(1).replace(".",",")}%`;
}
function renderMarket() {
  const query = $("#search").value.trim().toLocaleLowerCase("fr");
  let list = marketItems.filter(item => `${item.card.name} ${item.card.edition}`.toLocaleLowerCase("fr").includes(query));
  const sort = $("#sort").value;
  if (sort === "drop") list.sort((a,b) => a.change_pct - b.change_pct);
  if (sort === "price") list.sort((a,b) => a.price - b.price);
  if (sort === "name") list.sort((a,b) => a.card.name.localeCompare(b.card.name,"fr"));
  if (!list.length) {
    const source = game === "pokemon" ? "TCGdex / Cardmarket" : "RiftHunt / Cardmarket";
    $("#marketRows").innerHTML = `<div class="empty-state">Aucune baisse détectée dans l'échantillon actuel (${source}). Essaie d'actualiser plus tard ou change de jeu.</div>`;
    updateMarketStats(); renderWatchlist(); return;
  }
  $("#marketRows").innerHTML = list.map(item => {
    const followed = watchlist.has(item.id);
    return `<article class="market-card-row">
      <img class="market-card-image" src="${safeText(item.card.image_url)}" alt="${safeText(item.card.name)}" loading="lazy">
      <div class="market-card-info"><b>${safeText(item.card.name)}</b><span>${safeText(item.card.edition)} · ${safeText(item.card.number)} · ${safeText(item.card.rarity)}</span><small>${game === "pokemon" ? "Cardmarket · moyenne 7 j. vs 30 j." : "Cardmarket · évolution sur 7 jours"} · ${formatDate(item.observed_at)}</small></div>
      <div class="market-card-price"><b>${money(item.price)}</b><strong class="down">${Number(item.change_pct).toFixed(1).replace(".",",")}%</strong></div>
      <div class="market-card-actions"><button class="small-button" data-watch="${safeText(item.id)}">${followed ? "Suivi ✓" : "+ Suivre"}</button><a href="${safeText(item.card.url)}" target="_blank" rel="noreferrer">Voir la carte ↗</a></div>
    </article>`;
  }).join("");
  updateMarketStats(); renderWatchlist();
}
function renderWatchlist() {
  const items = [...watchlist].map(id => marketItems.find(item => item.id === id)).filter(Boolean);
  $("#watchlist").innerHTML = items.length ? items.map(item => `<div class="watch-item"><span><b>${safeText(item.card.name)}</b><small>${money(item.price)} · ${safeText(item.card.edition)}</small></span><strong class="down">${Number(item.change_pct).toFixed(1).replace(".",",")}%</strong></div>`).join("") : '<p class="empty-state">Aucune carte suivie pour le moment.</p>';
}
async function loadMarket(force = false) {
  const cacheKey = `${MARKET_CACHE}_${game}`;
  const cached = readStore(cacheKey, null);
  if (!force && cached && Date.now() - cached.savedAt < AUTO_REFRESH_MS) {
    marketItems = cached.items || []; renderMarket();
    $("#marketStatus").textContent = `${game === "pokemon" ? "TCGdex" : "RiftHunt"} · cache`;
    $("#lastUpdated").textContent = formatDate(cached.savedAt);
    $("#sourceDate").textContent = "Dernier chargement local"; return;
  }
  const button = $("#refreshMarket"); button.disabled = true; button.textContent = "Chargement…";
  $("#marketStatus").textContent = "Analyse des prix…";
  try {
    marketItems = game === "pokemon" ? await loadPokemonMarket() : await loadRiftboundMarket();
    saveStore(cacheKey, {savedAt:Date.now(),items:marketItems}); renderMarket();
    $("#marketStatus").textContent = `${game === "pokemon" ? "TCGdex" : "RiftHunt"} · Cardmarket EUR`;
    $("#lastUpdated").textContent = new Date().toLocaleTimeString("fr-BE", {hour:"2-digit",minute:"2-digit"});
    $("#sourceDate").textContent = "Données de marché fournies par les sources";
    notify("Radar de prix actualisé.");
  } catch (error) {
    $("#marketStatus").textContent = "Source momentanément indisponible";
    $("#marketRows").innerHTML = `<div class="empty-state">Impossible de joindre la source : ${safeText(error.message)}. Réessaie dans quelques instants.</div>`;
    notify("La source de prix ne répond pas pour le moment.");
  } finally { button.disabled = false; button.textContent = "↻ Actualiser"; }
}
function productTypeLabel(type) { return type === "booster" ? "Booster" : String(type || "Produit").replaceAll("_"," "); }
function renderBoosters() {
  const query = $("#boosterSearch").value.trim().toLocaleLowerCase("fr");
  const filtered = sealedItems.filter(item => `${item.name} ${item.edition?.name || ""}`.toLocaleLowerCase("fr").includes(query));
  if (!filtered.length) { $("#boosterGrid").innerHTML = '<div class="empty-state">Aucun booster illustré disponible pour ce filtre dans TCGdex.</div>'; return; }
  $("#boosterGrid").innerHTML = filtered.map(item => `<article class="booster-card"><div class="booster-image-wrap">${item.image_url ? `<img src="${safeText(item.image_url)}" alt="${safeText(item.name)}" loading="lazy">` : `<div class="no-product-image">Pokémon<br>TCG</div>`}</div><div class="booster-card-body"><span class="product-tag">Booster · ${safeText(item.releaseDate || "")}</span><b>${safeText(item.name)}</b><small>${safeText(item.edition?.name || "Extension Pokémon")}</small><button class="small-button" data-product="${safeText(item.id)}">Simuler l'ouverture</button></div></article>`).join("");
}
async function loadBoosters(force = false) {
  const cached = readStore(BOOSTER_CACHE, null);
  if (!force && cached && Date.now() - cached.savedAt < AUTO_REFRESH_MS) { sealedItems = cached.items || []; renderBoosters(); $("#boosterStatus").textContent = `${sealedItems.length} boosters / extensions`; return; }
  const button = $("#refreshBoosters"); button.disabled = true; button.textContent = "Chargement…"; $("#boosterStatus").textContent = "Chargement des extensions…";
  try {
    const sets = await getJson(`${SOURCES.pokemon}/sets`);
    const latest = (sets || []).filter(set => set.id).sort((a,b) => String(b.releaseDate || "").localeCompare(String(a.releaseDate || ""))).slice(0,45);
    const details = await mapLimit(latest, 8, set => getJson(`${SOURCES.pokemon}/sets/${encodeURIComponent(set.id)}`));
    sealedItems = details.flatMap(set => (set.boosters || []).map((booster, index) => ({
      id:`${set.id}:${booster.id || index}`, name:booster.name || `${set.name} — Booster`, edition:{id:set.id,name:set.name}, releaseDate:set.releaseDate,
      image_url:booster.artwork_front || booster.logo || (set.logo ? `${set.logo}.png` : ""), cards:set.cards || [], booster
    })));
    saveStore(BOOSTER_CACHE, {savedAt:Date.now(),items:sealedItems}); renderBoosters();
    $("#boosterStatus").textContent = `${sealedItems.length} visuels de boosters trouvés`;
    notify("Catalogue des boosters actualisé.");
  } catch (error) { $("#boosterStatus").textContent = "Catalogue indisponible"; notify(error.message); }
  finally { button.disabled = false; button.textContent = "↻ Actualiser"; }
}
async function selectProduct(id) {
  selectedProduct = sealedItems.find(item => item.id === id); if (!selectedProduct) return;
  $("#selectedProduct").innerHTML = `<div class="selected-product-info">${selectedProduct.image_url ? `<img src="${safeText(selectedProduct.image_url)}" alt="">` : ""}<div><b>${safeText(selectedProduct.name)}</b><span>${safeText(selectedProduct.edition.name)}</span><small>Simulation virtuelle · aucun achat</small></div></div><button id="simulatePack" class="primary-button">Simuler l'ouverture</button>`;
  $("#virtualPulls").innerHTML = "";
  $("#simulatePack").addEventListener("click", simulatePack);
  showPage("boosters");
}
async function simulatePack() {
  if (!selectedProduct?.edition?.id) return;
  const button = $("#simulatePack"); button.disabled = true; button.textContent = "Ouverture…";
  try {
    const set = await getJson(`${SOURCES.pokemon}/sets/${encodeURIComponent(selectedProduct.edition.id)}`);
    const pool = (set.cards || []).filter(card => card.image);
    if (!pool.length) throw new Error("Aucune image de carte disponible pour cette extension.");
    const pulls = Array.from({length:5}, () => pool[Math.floor(Math.random() * pool.length)]);
    const cards = pulls.map(card => ({id:card.id,name:card.name,edition:set.name,image_url:imageUrl(card.image),rarity:"Carte de l'extension"}));
    collection.push(...cards); saveStore(COLLECTION_STORAGE, collection);
    $("#virtualPulls").innerHTML = cards.map(card => `<article class="pull-card"><img class="pull-real-image" src="${safeText(card.image_url)}" alt="${safeText(card.name)}"><b>${safeText(card.name)}</b><small>${safeText(card.edition)}</small></article>`).join("");
    renderCollection(); notify("Simulation terminée : cartes ajoutées à ta collection.");
  } catch (error) { notify(error.message); }
  finally { button.disabled = false; button.textContent = "Simuler l'ouverture"; }
}
function renderCollection() {
  $("#collectionGrid").innerHTML = collection.map(card => `<article class="pull-card"><img class="pull-real-image" src="${safeText(card.image_url)}" alt="${safeText(card.name)}" loading="lazy"><b>${safeText(card.name)}</b><small>${safeText(card.edition || "")}</small></article>`).join("");
  $("#collectionEmpty").classList.toggle("hidden", collection.length > 0);
  $("#collectionCount").textContent = `${collection.length} carte${collection.length > 1 ? "s" : ""}`;
}


// Scanner de cartes : OCR local via Tesseract.js, puis recherche dans les catalogues publics.
let scanImageFile = null;
let scanPreviewUrl = null;
function marketplaceLinks(name, gameName) {
  const category = gameName === "riftbound" ? "Riftbound" : "Pokemon";
  const q = encodeURIComponent(name);
  return [
    {name:"Cardmarket", url:cardmarketSearch(name, gameName), note:"Prix européen en EUR quand la source le fournit"},
    {name:"CardTrader", url:`https://www.cardtrader.com/en/cards?search=${q}`, note:"Voir les offres"},
    {name:"eBay", url:`https://www.ebay.be/sch/i.html?_nkw=${q}+${encodeURIComponent(category)}`, note:"Comparer les annonces"},
    {name:"TCGplayer", url:`https://www.tcgplayer.com/search/${category.toLowerCase()}-product?q=${q}`, note:"Prix indicatifs, souvent en USD"},
    {name:"Google Shopping", url:`https://www.google.com/search?tbm=shop&q=${q}+${encodeURIComponent(category+" card")}`, note:"Autres vendeurs et boutiques"}
  ];
}
function pickCardmarketPrice(card) {
  const cm = card?.pricing?.cardmarket || card?.cardmarket || {};
  const candidates = [cm.trend, cm.avg7, cm.avg, cm.low, cm.price].map(Number).filter(n => Number.isFinite(n) && n > 0);
  return candidates.length ? Math.min(...candidates) : null;
}
function renderScanMatches(matches, query, gameName) {
  const container = $("#scanResults");
  if (!matches.length) {
    container.innerHTML = `<div class="empty-state">Aucune correspondance exacte trouvée pour « ${safeText(query)} ». Essaie de corriger le nom ou de choisir l’autre jeu.</div>`;
    $("#scanResultsCount").textContent = "0 résultat"; return;
  }
  $("#scanResultsCount").textContent = `${matches.length} correspondance${matches.length>1?"s":""}`;
  container.innerHTML = matches.map(match => {
    const links = marketplaceLinks(match.name, gameName);
    const priceHtml = match.price ? `<strong class="scan-price">${money(match.price)}</strong><small>Prix Cardmarket · valeur fournie par la base</small>` : `<strong class="scan-price">Non disponible</strong><small>Pas de cotation dans la réponse API</small>`;
    return `<article class="scan-result-card"><div class="scan-result-main">${match.image ? `<img src="${safeText(match.image)}" alt="${safeText(match.name)}" loading="lazy">` : `<div class="scan-no-image">TCG</div>`}<div class="scan-result-info"><b>${safeText(match.name)}</b><span>${safeText(match.set || "Extension non précisée")} · ${safeText(match.number || "N° non précisé")} · ${safeText(match.rarity || "Rareté non précisée")}</span>${priceHtml}</div></div><div class="scan-market-links">${links.map(link=>`<a href="${safeText(link.url)}" target="_blank" rel="noopener noreferrer"><b>${safeText(link.name)}</b><small>${safeText(link.note)}</small></a>`).join("")}</div></article>`;
  }).join("");
}
async function searchScannedCard() {
  const query = $("#scanName").value.trim();
  const gameName = $("#scanGame").value;
  if (query.length < 2) { notify("Entre le nom de la carte à rechercher."); return; }
  const button = $("#searchScannedCard"); button.disabled = true; button.textContent = "Recherche…";
  $("#scanResults").innerHTML = '<div class="empty-state">Recherche dans les bases de cartes et récupération des prix…</div>';
  try {
    let matches = [];
    if (gameName === "pokemon") {
      const payload = await getJson(`${SOURCES.pokemon}/cards?name=${encodeURIComponent(query)}`);
      const candidates = (payload || []).slice(0,8);
      const details = await mapLimit(candidates, 5, card => getJson(`${SOURCES.pokemon}/cards/${encodeURIComponent(card.id)}`));
      matches = details.map(card => ({name:card.name, set:card.set?.name, number:card.localId, rarity:card.rarity, image:imageUrl(card.image), price:pickCardmarketPrice(card)}));
    } else {
      const payload = await getJson(`${SOURCES.riftbound}/bulk/cards`);
      const cards = payload.cards || payload.data || [];
      const normalized = query.toLocaleLowerCase("fr");
      const candidates = cards.filter(card => `${card.name || ""} ${card.cleanName || ""} ${card.collector || ""}`.toLocaleLowerCase("fr").includes(normalized)).slice(0,8);
      const pricePayload = await getJson(`${SOURCES.riftbound}/bulk/prices`);
      const rows = pricePayload.cardmarket?.prices || pricePayload.cardmarket_prices || pricePayload.prices || [];
      const prices = new Map(rows.map(row => [row.printing_id || row.printingId, getRiftmarketPrice(row)?.amount]).filter(([id, price]) => id && price));
      matches = candidates.map(card => ({name:card.name || card.cleanName || "Carte Riftbound",set:card.setName || card.set,number:card.collector || card.num,rarity:card.rarity,image:card.images?.normal || card.imgUrl || card.image || "",price:prices.get(card.printing_id || card.printingId) || getRiftmarketPrice(card.cardmarket_prices || card.cardmarketPrices)?.amount || null}));
    }
    renderScanMatches(matches, query, gameName);
  } catch (error) {
    $("#scanResultsCount").textContent = "Recherche impossible";
    $("#scanResults").innerHTML = `<div class="empty-state">La source ne répond pas ou la recherche n’a pas abouti (${safeText(error.message)}). Tu peux réessayer ou utiliser les liens de recherche après avoir corrigé le nom.</div>`;
  } finally { button.disabled = false; button.textContent = "Rechercher les prix"; }
}
async function recognizeCardText() {
  if (!scanImageFile) return;
  const button = $("#runOcr"); button.disabled = true; button.textContent = "Lecture…";
  $("#scanStatus").textContent = "Lecture du texte en cours…";
  try {
    if (!window.Tesseract) throw new Error("Le module de reconnaissance n’a pas pu être chargé. Vérifie ta connexion internet.");
    const result = await Tesseract.recognize(scanImageFile, "eng", {logger: message => { if (message.status === "recognizing text") $("#scanStatus").textContent = `Lecture… ${Math.round((message.progress || 0)*100)}%`; }});
    const lines = (result.data.text || "").split(/\n/).map(line => line.trim()).filter(line => /[a-zA-Z]{3,}/.test(line));
    const ignored = /pokemon|stage|basic|evolves|weakness|resistance|retreat|illustrator|trainer|supporter|item|energy|attack|damage|riftbound|legend|foil/i;
    const candidate = lines.filter(line => !ignored.test(line) && line.length >= 3 && line.length <= 35).sort((a,b) => b.length-a.length)[0] || lines[0] || "";
    $("#scanName").value = candidate.replace(/[^\p{L}\p{N}' -]/gu, "").trim();
    $("#scanStatus").textContent = candidate ? "Texte lu — vérifie le nom puis recherche." : "Aucun nom détecté. Saisis-le manuellement.";
    if (candidate) notify("Lecture terminée. Vérifie le nom détecté.");
  } catch (error) { $("#scanStatus").textContent = error.message; notify("Impossible de lire la carte automatiquement."); }
  finally { button.disabled = false; button.textContent = "Lire le texte de la carte"; }
}
function handleScanPhoto(file) {
  if (!file) return;
  if (!file.type.startsWith("image/")) { notify("Choisis une image de carte."); return; }
  scanImageFile = file;
  if (scanPreviewUrl) URL.revokeObjectURL(scanPreviewUrl);
  scanPreviewUrl = URL.createObjectURL(file);
  $("#scanPreview").src = scanPreviewUrl;
  $("#scanPreview").classList.remove("hidden");
  $("#scanPlaceholder").classList.add("hidden");
  $("#runOcr").disabled = false;
  $("#scanStatus").textContent = "Image prête. Lance la lecture du texte.";
  $("#scanName").value = "";
  $("#scanResults").innerHTML = '<div class="empty-state">Photo chargée. Lance la reconnaissance puis vérifie le nom.</div>';
}

// Navigation
document.querySelectorAll(".nav-link").forEach(button => button.addEventListener("click", () => showPage(button.dataset.page)));
document.querySelectorAll("[data-go]").forEach(button => button.addEventListener("click", () => showPage(button.dataset.go)));
$("#cardPhoto").addEventListener("change", event => handleScanPhoto(event.target.files?.[0]));
$("#runOcr").addEventListener("click", recognizeCardText);
$("#searchScannedCard").addEventListener("click", searchScannedCard);
$("#scanName").addEventListener("keydown", event => { if (event.key === "Enter") searchScannedCard(); });
$("#toggleSettings").addEventListener("click", () => $("#settingsPanel").classList.toggle("hidden"));
$("#closeSettings").addEventListener("click", () => $("#settingsPanel").classList.add("hidden"));
$("#refreshMarket").addEventListener("click", () => loadMarket(true));
$("#refreshBoosters").addEventListener("click", () => loadBoosters(true));
$("#search").addEventListener("input", renderMarket);
$("#sort").addEventListener("change", renderMarket);
$("#marketRows").addEventListener("click", event => {
  const button = event.target.closest("[data-watch]"); if (!button) return;
  const id = button.dataset.watch; watchlist.has(id) ? watchlist.delete(id) : watchlist.add(id);
  saveStore(WATCH_STORAGE, [...watchlist]); renderMarket(); notify("Watchlist mise à jour.");
});
$("#boosterSearch").addEventListener("input", renderBoosters);
$("#boosterGrid").addEventListener("click", event => { const button = event.target.closest("[data-product]"); if (button) selectProduct(button.dataset.product); });
document.querySelectorAll(".game-tab").forEach(button => button.addEventListener("click", () => {
  document.querySelectorAll(".game-tab").forEach(tab => tab.classList.toggle("active", tab === button));
  game = button.dataset.game; marketItems = []; renderMarket(); loadMarket(false);
}));

// Les données restent en cache local 24 h ; le bouton permet de forcer une nouvelle lecture.
renderCollection();
loadMarket(false);
loadBoosters(false);
setInterval(() => { if (document.visibilityState === "visible") { loadMarket(true); loadBoosters(true); } }, AUTO_REFRESH_MS);
