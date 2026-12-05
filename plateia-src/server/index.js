// Plateia — front-end único para Sonarr, Radarr e Bazarr
// Servidor: usuários, login, configuração persistente e proxy com controle de acesso.
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { API_PREFIX, LABEL, normalizeUrl, rawFetch, makeClient } from './arr.js';
import { makeAccess } from './access.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.env.DATA_DIR || '/data');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const SESSION_DAYS = Number(process.env.SESSION_DAYS || 30);
const COOKIE = 'plateia_session';
const SERVICES = ['sonarr', 'radarr', 'bazarr'];

// ---------------------------------------------------------------------------
// Configuração e usuários
// ---------------------------------------------------------------------------
fs.mkdirSync(DATA_DIR, { recursive: true });

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt, hash: crypto.scryptSync(String(password), salt, 64).toString('hex') };
}

function checkPassword(user, password) {
  if (!user) return false;
  const hash = crypto.scryptSync(String(password), user.salt, 64);
  const expected = Buffer.from(user.hash, 'hex');
  return hash.length === expected.length && crypto.timingSafeEqual(hash, expected);
}

// Rótulo de tag válido para Sonarr/Radarr: minúsculas, números e hífen
function makeTag(username, users) {
  const slug = String(username).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'usuario';
  let tag = `plateia-${slug}`, n = 2;
  while (users.some(u => u.tag === tag)) tag = `plateia-${slug}-${n++}`;
  return tag;
}

function newUser(username, password, role, users) {
  return {
    id: Math.max(0, ...users.map(u => u.id)) + 1,
    username: String(username).trim(),
    role: role === 'admin' ? 'admin' : 'user',
    tag: makeTag(username, users),
    createdAt: new Date().toISOString(),
    ...hashPassword(password),
  };
}

function loadConfig() {
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch { /* primeiro uso */ }
  cfg.secret ||= crypto.randomBytes(32).toString('hex');
  for (const s of SERVICES) cfg[s] ||= { url: '', apiKey: '' };
  cfg.users ||= [];
  // Migração da versão 1.0 (um único usuário)
  if (cfg.auth && !cfg.users.length) {
    cfg.users.push({ id: 1, username: cfg.auth.username, role: 'admin', tag: makeTag(cfg.auth.username, []), createdAt: new Date().toISOString(), salt: cfg.auth.salt, hash: cfg.auth.hash });
  }
  delete cfg.auth;
  // Variáveis de ambiente têm prioridade (opcional)
  for (const s of SERVICES) {
    const up = s.toUpperCase();
    if (process.env[`${up}_URL`]) cfg[s].url = process.env[`${up}_URL`];
    if (process.env[`${up}_API_KEY`]) cfg[s].apiKey = process.env[`${up}_API_KEY`];
  }
  if (!cfg.users.length && process.env.ADMIN_USER && process.env.ADMIN_PASSWORD) {
    cfg.users.push(newUser(process.env.ADMIN_USER, process.env.ADMIN_PASSWORD, 'admin', []));
  }
  return cfg;
}

function saveConfig() {
  const tmp = CONFIG_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(config, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, CONFIG_FILE);
}

let config = loadConfig();
saveConfig();

const client = makeClient(() => config);
const access = makeAccess({ client, getUsers: () => config.users });
const publicUser = u => ({ id: u.id, username: u.username, role: u.role, tag: u.tag, createdAt: u.createdAt });

// ---------------------------------------------------------------------------
// Sessão (cookie assinado, sobrevive a reinícios)
// ---------------------------------------------------------------------------
function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', config.secret).update(body).digest('base64url');
  return `${body}.${mac}`;
}

function readCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

// Devolve o usuário da sessão (ou null). Trocar a senha invalida as sessões antigas.
function currentUser(req) {
  const token = readCookie(req, COOKIE);
  if (!token || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  const expected = crypto.createHmac('sha256', config.secret).update(body).digest('base64url');
  const a = Buffer.from(mac), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (data.exp < Date.now()) return null;
    const user = config.users.find(u => u.id === data.uid);
    if (!user || data.v !== user.salt.slice(0, 8)) return null;
    return user;
  } catch { return null; }
}

function setSession(req, res, user) {
  const exp = Date.now() + SESSION_DAYS * 864e5;
  const token = sign({ uid: user.id, exp, v: user.salt.slice(0, 8) });
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.setHeader('Set-Cookie',
    `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure ? '; Secure' : ''}`);
}

function clearSession(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function requireAuth(req, res, next) {
  const u = currentUser(req);
  if (!u) return res.status(401).json({ error: 'Não autenticado' });
  req.user = u;
  next();
}

function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Apenas o administrador pode fazer isso' });
    next();
  });
}

// Limite simples de tentativas de login por IP
const attempts = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const rec = attempts.get(ip) || { n: 0, t: now };
  if (now - rec.t > 15 * 60e3) { rec.n = 0; rec.t = now; }
  rec.n++;
  attempts.set(ip, rec);
  return rec.n > 10;
}

async function testService(name, svc) {
  try {
    const res = await rawFetch(svc, API_PREFIX[name], 'system/status', { timeout: 8000 });
    if (res.status === 401) return { ok: false, error: 'Chave de API inválida' };
    if (res.status >= 300 && res.status < 400) return { ok: false, error: 'O endereço redirecionou para uma página de login. Use o endereço interno do container (ex.: http://sonarr_server_1:8989).' };
    if (!res.ok) return { ok: false, error: `Resposta inesperada (HTTP ${res.status})` };
    const data = await res.json().catch(() => null);
    if (!data) return { ok: false, error: 'Resposta não reconhecida — o endereço está certo?' };
    if (name === 'bazarr') return { ok: true, appName: 'Bazarr', version: data.data?.bazarr_version || '' };
    return { ok: true, appName: data.appName, version: data.version };
  } catch (e) {
    const msg = e.name === 'TimeoutError' ? 'Tempo esgotado ao conectar'
      : e.cause?.code === 'ENOTFOUND' || e.cause?.code === 'EAI_AGAIN' ? 'Endereço não encontrado'
      : e.cause?.code === 'ECONNREFUSED' ? 'Conexão recusada'
      : e.message;
    return { ok: false, error: msg };
  }
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
app.use(express.json({ limit: '5mb' }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});

// Pedidos com corpo precisam ser JSON (proteção extra contra CSRF)
app.use('/api', (req, res, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !req.is('application/json')
      && req.headers['content-length'] && req.headers['content-length'] !== '0') {
    return res.status(415).json({ error: 'Content-Type deve ser application/json' });
  }
  next();
});

const enabled = s => Boolean(config[s].url && config[s].apiKey);

app.get('/api/state', (req, res) => {
  const u = currentUser(req);
  res.json({
    setupDone: config.users.length > 0,
    authenticated: Boolean(u),
    user: u?.username || null,
    role: u?.role || null,
    isAdmin: u?.role === 'admin',
    services: Object.fromEntries(SERVICES.map(s => [s, enabled(s)])),
  });
});

app.post('/api/setup', (req, res) => {
  if (config.users.length) return res.status(409).json({ error: 'Configuração já concluída' });
  const { username, password } = req.body || {};
  if (!username || String(username).trim().length < 2) return res.status(400).json({ error: 'Informe um usuário' });
  if (!password || String(password).length < 6) return res.status(400).json({ error: 'A senha precisa ter pelo menos 6 caracteres' });
  const admin = newUser(username, password, 'admin', []);
  config.users.push(admin);
  for (const s of SERVICES) {
    const v = req.body?.[s];
    if (v?.apiKey) config[s] = { url: normalizeUrl(v.url), apiKey: String(v.apiKey).trim() };
  }
  saveConfig();
  setSession(req, res, admin);
  res.json({ ok: true });
});

app.post('/api/login', (req, res) => {
  if (!config.users.length) return res.status(409).json({ error: 'Faça a configuração inicial' });
  if (rateLimited(req.ip)) return res.status(429).json({ error: 'Muitas tentativas. Aguarde alguns minutos.' });
  const { username, password } = req.body || {};
  const user = config.users.find(u => u.username.toLowerCase() === String(username || '').trim().toLowerCase());
  // Sempre calcula o hash, para não revelar se o usuário existe pelo tempo de resposta
  const ok = checkPassword(user || { salt: '00', hash: '00'.repeat(64) }, password || '') && user;
  if (!ok) return res.status(401).json({ error: 'Usuário ou senha incorretos' });
  attempts.delete(req.ip);
  setSession(req, res, user);
  res.json({ ok: true, user: user.username });
});

app.post('/api/logout', (req, res) => { clearSession(res); res.json({ ok: true }); });

// ---- Conexões (somente admin; o teste é liberado durante o setup) ----
app.post('/api/settings/test', (req, res, next) => {
  if (!config.users.length) return next();
  return requireAdmin(req, res, next);
}, async (req, res) => {
  const { service, url, apiKey } = req.body || {};
  if (!SERVICES.includes(service)) return res.status(400).json({ error: 'Serviço inválido' });
  const key = apiKey && !String(apiKey).includes('•') ? String(apiKey).trim() : config[service].apiKey;
  res.json(await testService(service, { url: url ?? config[service].url, apiKey: key }));
});

const mask = k => (k ? '•'.repeat(Math.max(0, k.length - 4)) + k.slice(-4) : '');

app.get('/api/settings', requireAdmin, (req, res) => {
  res.json(Object.fromEntries(SERVICES.map(s => [s, { url: config[s].url, apiKey: mask(config[s].apiKey) }])));
});

app.put('/api/settings', requireAdmin, (req, res) => {
  for (const s of SERVICES) {
    const incoming = req.body?.[s];
    if (!incoming) continue;
    config[s].url = normalizeUrl(incoming.url);
    if (incoming.apiKey !== undefined && !String(incoming.apiKey).includes('•')) config[s].apiKey = String(incoming.apiKey).trim();
  }
  saveConfig();
  access.invalidate();
  res.json({ ok: true });
});

// ---- Conta do próprio usuário ----
app.get('/api/account', requireAuth, (req, res) => res.json(publicUser(req.user)));

app.put('/api/account', requireAuth, (req, res) => {
  const { currentPassword, username, newPassword } = req.body || {};
  const u = req.user;
  if (!checkPassword(u, currentPassword || '')) return res.status(401).json({ error: 'Senha atual incorreta' });
  if (newPassword && String(newPassword).length < 6) return res.status(400).json({ error: 'A nova senha precisa ter pelo menos 6 caracteres' });
  const name = String(username || '').trim();
  if (name && name.toLowerCase() !== u.username.toLowerCase() && config.users.some(x => x.username.toLowerCase() === name.toLowerCase())) {
    return res.status(409).json({ error: 'Esse nome de usuário já existe' });
  }
  if (name) u.username = name; // a tag continua a mesma, para não perder a lista
  if (newPassword) Object.assign(u, hashPassword(newPassword));
  saveConfig();
  setSession(req, res, u);
  res.json({ ok: true });
});

// ---- Usuários (admin) ----
app.get('/api/users', requireAdmin, (req, res) => res.json(config.users.map(publicUser)));

app.post('/api/users', requireAdmin, (req, res) => {
  const { username, password, role } = req.body || {};
  const name = String(username || '').trim();
  if (name.length < 2) return res.status(400).json({ error: 'Informe um nome de usuário' });
  if (!password || String(password).length < 6) return res.status(400).json({ error: 'A senha precisa ter pelo menos 6 caracteres' });
  if (config.users.some(u => u.username.toLowerCase() === name.toLowerCase())) return res.status(409).json({ error: 'Esse nome de usuário já existe' });
  const u = newUser(name, password, role, config.users);
  config.users.push(u);
  saveConfig();
  res.status(201).json(publicUser(u));
});

app.put('/api/users/:id', requireAdmin, (req, res) => {
  const u = config.users.find(x => x.id === Number(req.params.id));
  if (!u) return res.status(404).json({ error: 'Usuário não encontrado' });
  const { password, role } = req.body || {};
  if (role && role !== u.role) {
    if (u.role === 'admin' && config.users.filter(x => x.role === 'admin').length === 1) return res.status(400).json({ error: 'É preciso ter pelo menos um administrador' });
    u.role = role === 'admin' ? 'admin' : 'user';
  }
  if (password) {
    if (String(password).length < 6) return res.status(400).json({ error: 'A senha precisa ter pelo menos 6 caracteres' });
    Object.assign(u, hashPassword(password)); // também derruba as sessões dele
  }
  saveConfig();
  res.json(publicUser(u));
});

app.delete('/api/users/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: 'Você não pode excluir a si mesmo' });
  const before = config.users.length;
  config.users = config.users.filter(u => u.id !== id);
  if (config.users.length === before) return res.status(404).json({ error: 'Usuário não encontrado' });
  saveConfig();
  res.json({ ok: true });
});

// ---- Quem tem acesso a cada item (admin) ----
app.get('/api/owners/:service(sonarr|radarr)/:id', requireAdmin, async (req, res) => {
  try { res.json({ userIds: await access.owners(req.params.service, Number(req.params.id)) }); }
  catch (e) { res.status(e.status || 502).json({ error: e.message }); }
});

app.put('/api/owners/:service(sonarr|radarr)/:id', requireAdmin, async (req, res) => {
  try {
    const ids = (req.body?.userIds || []).map(Number);
    await access.setOwners(req.params.service, Number(req.params.id), ids);
    res.json({ userIds: ids });
  } catch (e) { res.status(e.status || 502).json({ error: e.message }); }
});

// ---- Proxy: /api/sonarr/<caminho> -> <sonarr>/api/v3/<caminho> (Bazarr: <bazarr>/api/<caminho>) ----
app.all('/api/:service(sonarr|radarr|bazarr)/*', requireAuth, async (req, res) => {
  const name = req.params.service;
  const sub = req.params[0].replace(/\/+$/, '');
  let query = new URLSearchParams(req.url.includes('?') ? req.url.slice(req.url.indexOf('?') + 1) : '');
  let body = !['GET', 'HEAD'].includes(req.method) && req.body && (Array.isArray(req.body) || Object.keys(req.body).length > 0) ? req.body : undefined;

  try {
    if (!enabled(name)) { const e = new Error(); e.status = 503; throw e; }

    // Usuário comum: passa pela política de acesso
    if (req.user.role !== 'admin') {
      const r = await access.handle({ service: name, method: req.method, path: sub, query, body, user: req.user });
      if (r.json !== undefined) return res.status(r.status || 200).json(r.json);
      body = r.forward.body;
      query = r.forward.query;
    } else if (req.method !== 'GET' && name !== 'bazarr') {
      access.invalidate(name);
    }

    const upstream = await rawFetch(config[name], API_PREFIX[name], sub, {
      method: req.method, body, query,
      // Busca interativa (e o Bazarr ao procurar legendas) pode demorar
      timeout: sub.startsWith('release') || name === 'bazarr' ? 180000 : 45000,
    });
    if (upstream.status >= 300 && upstream.status < 400) {
      return res.status(502).json({ error: 'O serviço redirecionou para login. Verifique o endereço nas configurações.' });
    }
    res.status(upstream.status);
    const type = upstream.headers.get('content-type');
    if (type) res.setHeader('Content-Type', type);
    res.send(Buffer.from(await upstream.arrayBuffer()));
  } catch (e) {
    const status = e.status || (e.name === 'TimeoutError' ? 504 : 502);
    res.status(status).json({
      error: status === 403 ? e.message
        : status === 503 ? `${LABEL[name]} não está configurado`
        : e.name === 'TimeoutError' ? `${LABEL[name]} demorou demais para responder`
        : status < 500 && e.message ? e.message
        : `Não foi possível falar com o ${LABEL[name]}`,
    });
  }
});

// Proxy de imagens (MediaCover precisa da chave de API)
app.get('/img/:service(sonarr|radarr)/*', requireAuth, async (req, res) => {
  const svc = config[req.params.service];
  try {
    const base = new URL(normalizeUrl(svc.url));
    const target = new URL('/' + req.params[0] + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''), base.origin);
    if (!/\/MediaCover\//i.test(target.pathname)) return res.sendStatus(404);
    const upstream = await fetch(target, { headers: { 'X-Api-Key': svc.apiKey }, signal: AbortSignal.timeout(20000) });
    if (!upstream.ok) return res.sendStatus(upstream.status);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=604800');
    res.send(Buffer.from(await upstream.arrayBuffer()));
  } catch {
    res.sendStatus(502);
  }
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Rota não encontrada' }));

app.use(express.static(PUBLIC_DIR, { index: false, maxAge: '1h' }));
app.get('*', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));

app.listen(PORT, () => {
  console.log(`Plateia rodando em http://0.0.0.0:${PORT}`);
  console.log(`Dados em ${DATA_DIR} — ${config.users.length} usuário(s)`);
});
