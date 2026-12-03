// /api/eventos - ledger de eventos ativos (memoria de eventos) compartilhado entre dispositivos.
// GET ?ticker=MOVI3 -> { events: [...] } | POST { ticker, events: [...] } -> merge por id (invalidacao e detectedAt mais antigo prevalecem). TTL 14 dias.
export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL, REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!REDIS_URL || !REDIS_TOKEN) return res.status(500).json({ error: "Database not configured" });
  const T = String((req.method === "GET" ? req.query?.ticker : req.body?.ticker) || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!T) return res.status(400).json({ error: "ticker obrigatorio" });
  const KEY = "atlas_active_events_v1:" + T;
  const pipe = async (cmds) => { const r = await fetch(`${REDIS_URL}/pipeline`, { method: "POST", headers: { Authorization: `Bearer ${REDIS_TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify(cmds) }); return r.json(); };
  const load = async () => { const d = await pipe([["GET", KEY]]); try { const v = JSON.parse(d?.[0]?.result || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
  try {
    if (req.method === "GET") return res.status(200).json({ ticker: T, events: await load() });
    if (req.method === "POST") {
      const inc = Array.isArray(req.body?.events) ? req.body.events.slice(0, 50) : [];
      const cur = await load(), byId = {};
      cur.concat(inc).forEach(e => { if (!e || !e.id) return; const x = byId[e.id];
        byId[e.id] = x ? Object.assign({}, x, e, { detectedAt: (x.detectedAt && e.detectedAt && x.detectedAt < e.detectedAt) ? x.detectedAt : (e.detectedAt || x.detectedAt), invalidated: !!(x.invalidated || e.invalidated) }) : e; });
      const merged = Object.values(byId).slice(-100);
      await pipe([["SET", KEY, JSON.stringify(merged), "EX", 14 * 86400]]);
      return res.status(200).json({ ok: true, ticker: T, count: merged.length });
    }
    return res.status(405).json({ error: "metodo nao permitido" });
  } catch (e) { return res.status(500).json({ error: String(e.message || e).slice(0, 200) }); }
}
