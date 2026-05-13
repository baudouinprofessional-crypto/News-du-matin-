// ================================================================
// BRIEFING MATINAL AUTOMATIQUE
// ================================================================
// Ne rien modifier ici — configure tes secrets dans GitHub Settings
// ================================================================

const API_KEY  = process.env.ANTHROPIC_API_KEY;
const EMAIL_TO = process.env.EMAIL_TO;
const API_URL  = 'https://api.anthropic.com/v1/messages';
const MODEL    = 'claude-sonnet-4-20250514';

// ── 1. DONNÉES FINANCIÈRES (Yahoo Finance) ─────────────────────

async function fetchYahoo(symbol) {
  const url =
    `https://query1.finance.yahoo.com/v8/finance/chart/` +
    `${encodeURIComponent(symbol)}?range=1mo&interval=1d`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }
  });
  if (!res.ok) throw new Error(`Yahoo ${symbol}: ${res.status}`);
  const json = await res.json();
  const r = json.chart.result[0];
  const timestamps = r.timestamp.map(t =>
    new Date(t * 1000).toLocaleDateString('fr-FR', { month: 'short', day: 'numeric' })
  );
  const closes = r.indicators.quote[0].close.map(v =>
    v !== null ? Math.round(v * 100) / 100 : null
  );
  return { timestamps, closes, current: closes.filter(Boolean).at(-1) };
}

async function getFinancialData() {
  try {
    const [sp500, ethEur, eurUsd] = await Promise.all([
      fetchYahoo('%5EGSPC'),   // SP500 en USD
      fetchYahoo('ETH-EUR'),   // Ethereum en EUR
      fetchYahoo('EURUSD=X'),  // Taux EUR/USD
    ]);
    const sp500Eur = {
      timestamps: sp500.timestamps,
      closes: sp500.closes.map((v, i) => {
        const rate = eurUsd.closes[i] || eurUsd.current;
        return v && rate ? Math.round((v / rate) * 100) / 100 : null;
      }),
      current: Math.round((sp500.current / eurUsd.current) * 100) / 100,
    };
    return { sp500Eur, ethEur };
  } catch (err) {
    console.warn('⚠️  Données financières indisponibles :', err.message);
    return null;
  }
}

// ── 2. GÉNÉRATION DES CHARTS (quickchart.io) ──────────────────

function makeChartUrl(timestamps, closes, label, color, bg) {
  const valid = closes.map((v, i) => ({ v, l: timestamps[i] })).filter(x => x.v);
  const step  = Math.ceil(valid.length / 12);
  const pts   = valid.filter((_, i) => i % step === 0 || i === valid.length - 1);
  const cfg = {
    type: 'line',
    data: {
      labels: pts.map(p => p.l),
      datasets: [{
        data: pts.map(p => p.v),
        borderColor: color, backgroundColor: bg,
        borderWidth: 2, pointRadius: 0, fill: true, tension: 0.3
      }]
    },
    options: {
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { display: false }, ticks: { font: { size: 10 } } },
        y: { grid: { color: '#f5f5f5' }, ticks: { font: { size: 10 } } }
      }
    }
  };
  return (
    'https://quickchart.io/chart?width=540&height=180&backgroundColor=white' +
    '&devicePixelRatio=2&c=' + encodeURIComponent(JSON.stringify(cfg))
  );
}

// ── 3. GÉNÉRATION DU CONTENU AVEC CLAUDE + WEB SEARCH ─────────

async function generateEmail(fin) {
  const today = new Date().toLocaleDateString('fr-FR', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  });

  const prixInfo = fin
    ? `SP500 : ${fin.sp500Eur.current.toLocaleString('fr-FR')} € | ETH : ${fin.ethEur.current.toLocaleString('fr-FR')} €`
    : '(recherche les prix actuels)';

  const SYSTEM = `
Tu es un designer expert en newsletters email premium. Tu génères UNIQUEMENT du HTML inline-CSS.
Date du jour : ${today} | Marchés : ${prixInfo}

RÈGLES ABSOLUES :
- Actualités des dernières 24-48h UNIQUEMENT — utilise web_search pour chaque section
- Sources fiables : Reuters, Bloomberg, Les Echos, Le Monde, TechCrunch, The Verge, Hodinkee, DPReview
- JAMAIS de vieux articles, forums ou sources non vérifiées
- Images réelles des articles (URL directe) dans chaque section
- CSS inline uniquement — pas de <style>, pas de <script>, pas de <html>/<body>
- Container max-width 600px, fond blanc, texte #1a1a1a, accent #CC0000

STRUCTURE (dans cet ordre) :

[HEADER] Grande date du jour, titre "Briefing Matinal"

[CITATION] Une citation inspirante du jour (entrepreneur, athlète, leader) — cherche "citation inspirante du jour ${today}"

[MARCHÉS] Affiche :
  SP500 : ${prixInfo.split('|')[0].trim()} — variation du jour (cherche)
  ETH   : ${prixInfo.split('|')[1].trim()} — variation du jour (cherche)
  NOTE : les charts seront insérés automatiquement sous les prix

[FINANCE — L'ACTU À NE PAS LOUPER] 
  Cherche "actualité finance bourse crypto ${today}"
  → 1 titre choc sur LA news du jour
  → 4 brèves finance/crypto/bourse avec titre + 2 lignes + source

[4 ACTUS MONDE]
  Cherche "actualité internationale ${today}" sur Reuters/BBC/Le Monde
  → Titre, 2-3 lignes de contexte, image, lien source

[4 ACTUS FRANCE]
  Cherche "actualité France ${today}" sur Le Monde/Figaro/Libé
  → Titre, 2-3 lignes, image, lien source

[NOUVEAUTÉS TECH / MONTRES / PHOTO]
  Cherche sur The Verge, Hodinkee, DPReview les dernières sorties
  → Montres, appareils photo, gadgets tech du moment

[STARTUP DU JOUR]
  Cherche "startup levée de fonds France ${today}" sur TechCrunch/Maddyness/BFM
  → Nom, pitch, montant, pourquoi c'est intéressant

[LEICA STREET PHOTO DU JOUR]
  Cherche sur https://leica-camera.com/en-INT/photography/leica-stories
  et "Leica camera street photography ${today}"
  → Dernière photo de rue publiée + photographe + description

STYLE :
- Titres de section : <div style="background:#1a1a1a;color:#fff;padding:8px 16px;font-family:Arial;font-size:13px;font-weight:bold;letter-spacing:0.05em;margin:24px 0 12px">
- Cards actu : border-left:3px solid #CC0000, padding:0 0 0 14px, margin:12px 0
- Liens : color:#CC0000, text-decoration:none
- Images : width:100%, max-width:540px, border-radius:4px, margin:8px 0
- Séparateurs : <hr style="border:none;border-top:1px solid #f0f0f0;margin:20px 0">
`;

  const res = await fetch(API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': API_KEY,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 4000,
      tools: [{ type: 'web_search_20250305', name: 'web_search' }],
      system: SYSTEM,
      messages: [{
        role: 'user',
        content: `Génère le briefing complet du ${today}.
Fais une recherche web séparée pour CHAQUE section.
Sois précis, les infos doivent être fraîches et vérifiées.`
      }]
    })
  });

  const data = await res.json();
  if (data.error) throw new Error('API Claude : ' + data.error.message);
  return data.content.filter(b => b.type === 'text').map(b => b.text).join('\n');
}

// ── 4. ENVOI PAR GMAIL ─────────────────────────────────────────

async function sendEmail(html, sp500Chart, ethChart) {
  const today = new Date().toLocaleDateString('fr-FR', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  });

  // Insertion des charts sous la section marchés
  const charts = sp500Chart && ethChart
    ? `<div style="margin:8px 0 20px">
        <p style="font-family:Arial;font-size:11px;color:#999;margin:4px 0">SP500 — 30 derniers jours</p>
        <img src="${sp500Chart}" alt="SP500" style="width:100%;max-width:540px;height:auto" />
        <p style="font-family:Arial;font-size:11px;color:#999;margin:14px 0 4px">Ethereum — 30 derniers jours</p>
        <img src="${ethChart}" alt="ETH" style="width:100%;max-width:540px;height:auto" />
      </div>`
    : '';

  // On insère les charts juste après la section marchés dans le HTML
  const finalHtml = html.replace(
    /(<[^>]*>(?:[^<]*ETH[^<]*|[^<]*SP500[^<]*)</[^>]*>)/i,
    '$1' + charts
  ) || html + charts;

  const res = await fetch(API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': API_KEY,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 500,
      mcp_servers: [{
        type: 'url',
        url: 'https://gmailmcp.googleapis.com/mcp/v1',
        name: 'gmail-mcp'
      }],
      messages: [{
        role: 'user',
        content: `Envoie un email HTML à ${EMAIL_TO}.
Objet : "☀️ Briefing du ${today}"
Corps HTML : ${finalHtml}`
      }]
    })
  });

  const data = await res.json();
  if (data.error) throw new Error('Gmail : ' + data.error.message);
  console.log('✅ Email envoyé à', EMAIL_TO);
}

// ── 5. LANCEMENT ──────────────────────────────────────────────

async function main() {
  if (!API_KEY)  throw new Error('❌ ANTHROPIC_API_KEY manquant');
  if (!EMAIL_TO) throw new Error('❌ EMAIL_TO manquant');

  console.log('🚀 Démarrage du briefing...');

  console.log('📈 Récupération des données financières...');
  const fin = await getFinancialData();

  let sp500Chart = null, ethChart = null;
  if (fin) {
    console.log(`SP500 : ${fin.sp500Eur.current}€ | ETH : ${fin.ethEur.current}€`);
    sp500Chart = makeChartUrl(
      fin.sp500Eur.timestamps, fin.sp500Eur.closes,
      'SP500 (€)', '#1a1a1a', 'rgba(26,26,26,0.06)'
    );
    ethChart = makeChartUrl(
      fin.ethEur.timestamps, fin.ethEur.closes,
      'ETH (€)', '#CC0000', 'rgba(204,0,0,0.06)'
    );
  }

  console.log('📰 Génération du contenu (recherches web en cours)...');
  const html = await generateEmail(fin);

  console.log('📧 Envoi du mail...');
  await sendEmail(html, sp500Chart, ethChart);

  console.log('✅ Briefing envoyé avec succès !');
}

main().catch(err => { console.error('❌', err.message); process.exit(1); });
