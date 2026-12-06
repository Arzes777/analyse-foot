// Fonction serveur Vercel : appelle API-Football, calcule l'analyse, renvoie du JSON.
const BASE = 'https://v3.football.api-sports.io';
 
async function get(path) {
  const r = await fetch(BASE + path, { headers: { 'x-apisports-key': process.env.API_FOOTBALL_KEY } });
  if (!r.ok) throw new Error('API ' + r.status);
  const j = await r.json();
  return j.response || [];
}
const clean = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-zA-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
 
async function findTeam(q) {
  const c = clean(q);
  if (c.length < 3) return null;
  const r = await get('/teams?search=' + encodeURIComponent(c));
  if (!r.length) return null;
  return (r.find(x => x.team.name.toLowerCase() === c.toLowerCase()) || r[0]).team;
}
async function form(t) {
  const r = await get('/fixtures?team=' + t.id + '&last=5');
  let gf = 0, ga = 0, pts = 0, n = 0, seq = '';
  for (const f of r) {
    const home = f.teams.home.id === t.id;
    const a = home ? f.goals.home : f.goals.away, b = home ? f.goals.away : f.goals.home;
    if (a == null || b == null) continue;
    n++; gf += a; ga += b;
    if (a > b) { pts += 3; seq += 'V'; } else if (a === b) { pts += 1; seq += 'N'; } else seq += 'D';
  }
  if (!n) return null;
  return { name: t.name, gf: gf / n, ga: ga / n, pts5: pts * 5 / n, seq, n };
}
const pois = (l, k) => { let p = Math.exp(-l); for (let i = 1; i <= k; i++) p *= l / i; return p; };
 
module.exports = async (req, res) => {
  try {
    if (!process.env.API_FOOTBALL_KEY) return res.status(500).json({ error: 'Clé API manquante côté serveur.' });
    const { home, away } = req.query;
    const [th, ta] = await Promise.all([findTeam(home), findTeam(away)]);
    if (!th) return res.status(404).json({ error: 'Équipe introuvable : ' + clean(home) });
    if (!ta) return res.status(404).json({ error: 'Équipe introuvable : ' + clean(away) });
    const [H, A] = await Promise.all([form(th), form(ta)]);
    if (!H || !A) return res.status(404).json({ error: 'Pas assez de matchs récents trouvés.' });
 
    const lh = Math.max(.2, (H.gf + A.ga) / 2 * (.9 + H.pts5 / 15 * .2) * 1.1);
    const la = Math.max(.2, (A.gf + H.ga) / 2 * (.9 + A.pts5 / 15 * .2) * .92);
    let p1 = 0, pn = 0, p2 = 0, btts = 0, o25 = 0; const sc = [];
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
      const p = pois(lh, i) * pois(la, j);
      if (i > j) p1 += p; else if (i === j) pn += p; else p2 += p;
      if (i > 0 && j > 0) btts += p; if (i + j > 2) o25 += p; sc.push([i, j, p]);
    }
    const t = p1 + pn + p2; p1 /= t; pn /= t; p2 /= t;
    sc.sort((x, y) => y[2] - x[2]);
    const mx = Math.max(p1, pn, p2);
    const conf = Math.max(35, Math.min(95, Math.round(40 + (mx - .34) * 110)));
    const kf = ['Avantage du terrain pour ' + H.name + '.'];
    if (Math.abs(H.pts5 - A.pts5) >= 3) kf.push('Meilleure forme récente : ' + (H.pts5 > A.pts5 ? H.name : A.name) + '.');
    else kf.push('Formes récentes proches.');
    if (Math.abs(H.gf - A.gf) > .3) kf.push((H.gf > A.gf ? H.name : A.name) + ' a la meilleure attaque.');
    if (Math.abs(H.ga - A.ga) > .2) kf.push((H.ga < A.ga ? H.name : A.name) + ' encaisse moins de buts.');
    if (mx < .45) kf.push('Match indécis : aucune issue ne se détache.');
    res.setHeader('Cache-Control', 's-maxage=3600');
    res.json({ home: H, away: A, p: [p1, pn, p2], scores: sc.slice(0, 3), btts, o25, lh, la, conf, kf });
  } catch (e) {
    res.status(500).json({ error: 'Erreur API : ' + e.message });
  }
};
