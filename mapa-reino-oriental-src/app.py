import base64, hmac, json, os, re, secrets, threading, time, traceback
from pathlib import Path
from flask import Flask, Response, abort, jsonify, redirect, render_template_string, request, send_file, session, url_for
from werkzeug.security import check_password_hash, generate_password_hash
import processar as P

DATA = Path(os.environ.get('DATA_DIR', '/data')); DATA.mkdir(parents=True, exist_ok=True)
for d in ('progresso', 'uploads', 'cache', 'icones'): (DATA / d).mkdir(exist_ok=True)
AQUI = Path(__file__).parent
app = Flask(__name__)
app.config['MAX_CONTENT_LENGTH'] = 8 * 1024 ** 3
_seg = DATA / 'segredo.key'
if not _seg.exists(): _seg.write_text(secrets.token_hex(32))
app.secret_key = _seg.read_text()
app.config.update(SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE='Lax', PERMANENT_SESSION_LIFETIME=60 * 60 * 12)

# ------------------------------------------------------------ configuração (json em /data)
GRUPOS_PADRAO_OFF = ['Pontos sem identificação', 'Pedras de Teleporte', 'NPCs', 'Monstros e chefes', 'Monstros comuns']
LIBERADOS = ['032', '033', '042', '052', '053', '061', '062', '063', '071', '072', '073']
OCULTAR = [(495, 649), (498, 645), (541, 673), (540, 652), (537, 784), (395, 512)]
CFG_ARQ = DATA / 'config.json'
_trava = threading.Lock()

def cfg_ler():
    c = {'usuario': 'admin', 'senha': generate_password_hash('admin'), 'trocar': True,
         'blocos': LIBERADOS, 'todos_blocos': False, 'ocultar': '\n'.join(f'{a} {b}' for a, b in OCULTAR),
         'camadas': {}, 'chefes': '\n'.join(P.CHEFES_PADRAO)}
    if CFG_ARQ.exists():
        try: c.update(json.loads(CFG_ARQ.read_text('utf-8')))
        except Exception: pass
    return c

def cfg_gravar(c):
    with _trava:
        tmp = CFG_ARQ.with_suffix('.tmp'); tmp.write_text(json.dumps(c, ensure_ascii=False, indent=1), 'utf-8'); tmp.replace(CFG_ARQ)

# ------------------------------------------------------------ dados processados
PARTES = {'configs': 'configs.json', 'npcgen': 'npcgen.json', 'elements': 'elements.json', 'coletaveis': 'coletaveis.json'}

def parte(nome):
    f = DATA / 'cache' / PARTES[nome]
    return json.loads(f.read_text('utf-8')) if f.exists() else None

def padroes_coletaveis():
    f = AQUI / 'padroes' / 'coletaveis_site.json'
    return json.loads(f.read_text('utf-8')) if f.exists() else []

def icone_padrao(grupo):
    m = {'Relíquia (Raiz)': 'icone_reliquia_raiz.png', 'Relíquia (Cauda)': 'icone_reliquia_cauda.png', 'Fontes de Energia': 'icone_fonte_energia.png',
         'Pedras de Teleporte': 'icone_pedra_teleporte.png', 'Monstros comuns': 'icone_monstro.png', 'Chefes': 'icone_monstro.png'}
    f = AQUI / 'padroes' / m[grupo] if grupo in m else None
    return 'data:image/png;base64,' + base64.b64encode(f.read_bytes()).decode() if f and f.exists() else None

def montar_dados():
    cfg = cfg_ler()
    colet = parte('coletaveis') or padroes_coletaveis()
    pontos, nomes = P.montar(parte('configs'), parte('npcgen'), parte('elements'), colet, cfg['chefes'].splitlines())
    if not cfg.get('todos_blocos'):
        lib = {(int(b[2]), int(b[:2])) for b in cfg['blocos']}
        pontos = [p for p in pontos if P.bloco(p) in lib]
    ocultas = []
    for l in cfg['ocultar'].splitlines():
        m = re.findall(r'-?\d+', l)
        if len(m) >= 2: ocultas.append((int(m[0]), int(m[1])))
    pontos = [p for p in pontos if not any(abs(p[1] / 10 + 400 - a) <= 1 and abs(p[3] / 10 + 550 - b) <= 1 for a, b in ocultas)]
    # Fontes de Qi do continente ainda sem área liberada, ids isolados, etc. já saem pelo filtro de blocos
    for p in pontos: pass
    grupos = {}
    for p in pontos:
        g = P.grupo_de(p, nomes)
        grupos[g] = grupos.get(g, 0) + 1
    camadas = cfg['camadas']
    escondidos = {g for g in grupos if camadas.get(g, {}).get('visivel') is False}
    pontos = [p for p in pontos if P.grupo_de(p, nomes) not in escondidos]
    grupos = {g: n for g, n in grupos.items() if g not in escondidos}
    return cfg, pontos, nomes, grupos

def icones_json():
    f = DATA / 'cache' / 'icones.json'
    return json.loads(f.read_text('utf-8')) if f.exists() else {'t': {}, 'auto': {}}

def icone_custom(grupo):
    f = DATA / 'icones' / (re.sub(r'\W', '_', grupo) + '.png')
    return 'data:image/png;base64,' + base64.b64encode(f.read_bytes()).decode() if f.exists() else None

def js(v): return json.dumps(v, separators=(',', ':'), ensure_ascii=False).replace('<', '\\u003c')

@app.route('/')
def mapa():
    cfg, pontos, nomes, grupos = montar_dados()
    ic = icones_json()
    fixos = {}
    for g in grupos:
        i = icone_custom(g) or icone_padrao(g) or ic['auto'].get(g)
        if i: fixos[g] = i
    # os pontos só carregam nomes dos ids usados
    usados = {str(p[0]) for p in pontos}
    nomes = {k: v for k, v in nomes.items() if k in usados}
    cc = cfg['camadas']
    ordem = sorted(grupos, key=lambda g: (cc.get(g, {}).get('ordem', 999), g))
    CFGJ = {'ordem': ordem, 'rotulos': {g: cc[g]['rotulo'] for g in grupos if cc.get(g, {}).get('rotulo')},
            'desligadas': [g for g in grupos if (cc.get(g, {}).get('ligado') is False) or (g not in cc and g in GRUPOS_PADRAO_OFF)] }
    v = int((DATA / 'cache' / 'fundo.jpg').stat().st_mtime) if (DATA / 'cache' / 'fundo.jpg').exists() else 0
    html = (AQUI / 'templates' / 'mapa.html').read_text('utf-8')
    for a, b in (('__ICONES_T__', js(ic['t'])), ('__CFG__', js(CFGJ)), ('__V__', str(v)), ('__API__', 'api/progresso'),
                 ('__FIXOS__', js(fixos)), ('__PONTOS__', js(pontos)), ('__NOMES__', js(nomes))):
        html = html.replace(a, b)
    return Response(html, mimetype='text/html', headers={'Cache-Control': 'no-cache'})

@app.route('/fundo.jpg')
def fundo():
    f = DATA / 'cache' / 'fundo.jpg'
    if not f.exists(): abort(404)
    return send_file(f, mimetype='image/jpeg', max_age=3600)

# ------------------------------------------------------------ progresso (mesmo protocolo do progresso.php)
COD = re.compile(r'^[A-Z2-9]{4}(-[A-Z2-9]{4}){2}$')

@app.route('/api/progresso', methods=['GET', 'POST', 'OPTIONS'])
def progresso():
    c = request.args.get('c', '').upper()
    if not COD.match(c): return jsonify(erro='código inválido'), 400
    f = DATA / 'progresso' / (c + '.json')
    if request.method == 'GET':
        if not f.exists(): return jsonify(erro='código não encontrado'), 404
        return Response(f.read_text('utf-8'), mimetype='application/json')
    if request.method == 'OPTIONS': return '', 204
    if request.args.get('novo') and f.exists(): return jsonify(erro='código já existe'), 409
    raw = request.get_data()
    if len(raw) > 400000: return jsonify(erro='muito grande'), 413
    try:
        d = json.loads(raw)
        cl, dl = d.get('c', []), d.get('d', [])
        if not isinstance(cl, list) or not isinstance(dl, list) or len(cl) > 20000 or len(dl) > 500: raise ValueError
        d = {'c': [str(x)[:20] for x in cl], 'd': [str(x)[:80] for x in dl]}
    except Exception:
        return jsonify(erro='dados inválidos'), 400
    f.write_text(json.dumps(d, ensure_ascii=False), 'utf-8')
    return jsonify(ok=True)

# ------------------------------------------------------------ admin
def logado(): return session.get('adm') is True

def exige(f):
    from functools import wraps
    @wraps(f)
    def w(*a, **k):
        if not logado(): return redirect(url_for('login'))
        return f(*a, **k)
    return w

def csrf():
    if 'csrf' not in session: session['csrf'] = secrets.token_hex(16)
    return session['csrf']

def csrf_ok():
    return hmac.compare_digest(request.form.get('csrf', request.headers.get('X-CSRF', '')), session.get('csrf', 'x'))

_falhas = {}
def bloqueado(ip):
    t = [x for x in _falhas.get(ip, []) if time.time() - x < 300]; _falhas[ip] = t
    return len(t) >= 8

BASE = '''<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Admin · Mapa PW</title><style>
:root{color-scheme:dark}body{font:15px system-ui;background:#0f1720;color:#e6edf3;margin:0}
header{background:#18222e;padding:12px 20px;display:flex;gap:18px;align-items:center;flex-wrap:wrap}header b{margin-right:auto}
a{color:#7cc4ff}main{max-width:980px;margin:20px auto;padding:0 16px}
section{background:#18222e;border-radius:10px;padding:16px 18px;margin:0 0 16px}h2{margin:0 0 10px;font-size:17px}
input,textarea,select,button{font:inherit;background:#0f1720;color:#e6edf3;border:1px solid #33424f;border-radius:6px;padding:6px 9px}
button{background:#2b7de9;border-color:#2b7de9;cursor:pointer}button.sec{background:#26323f;border-color:#33424f}
table{border-collapse:collapse;width:100%}td,th{padding:5px 6px;border-bottom:1px solid #26323f;text-align:left;vertical-align:middle}
.ok{color:#5fd97a}.no{color:#f2a33b}.err{color:#ff6b6b}.msg{padding:8px 12px;border-radius:6px;background:#1f3a2a;margin-bottom:14px}.msg.e{background:#4a2326}
small,.mut{color:#93a4b3}.aviso{background:#4a3a14;padding:10px 14px;border-radius:8px;margin-bottom:14px}
.grade{display:grid;grid-template-columns:repeat(9,34px);gap:3px}.grade label{display:block;text-align:center;font-size:10px;background:#0f1720;border:1px solid #33424f;border-radius:4px;padding:3px 0;cursor:pointer}
.grade input{display:block;margin:0 auto 2px}
progress{width:100%}
</style><body>{% if logado %}<header><b>Mapa PW · Painel</b><a href="{{url_for('painel')}}">Dados do jogo</a><a href="{{url_for('menu')}}">Menu do usuário</a>
<a href="{{url_for('filtros')}}">Áreas e pontos</a><a href="{{url_for('conta')}}">Conta</a><a href="{{url_for('mapa')}}" target="_blank">Ver mapa</a><a href="{{url_for('sair')}}">Sair</a></header>{% endif %}
<main>{% if trocar and logado %}<div class="aviso">⚠ Você ainda usa a senha padrão. <a href="{{url_for('conta')}}">Troque agora</a>.</div>{% endif %}
{% for m,e in msgs %}<div class="msg {{'e' if e}}">{{m}}</div>{% endfor %}{{corpo|safe}}</main></body></html>'''

def pagina(corpo, **kw):
    from flask import get_flashed_messages
    msgs = [(m, c == 'e') for c, m in get_flashed_messages(with_categories=True)]
    return render_template_string(BASE, corpo=corpo, logado=logado(), trocar=cfg_ler().get('trocar'), msgs=msgs)

from flask import flash
from markupsafe import escape as esc

@app.route('/admin/login', methods=['GET', 'POST'])
def login():
    ip = request.headers.get('X-Forwarded-For', request.remote_addr or '').split(',')[0].strip()
    if request.method == 'POST':
        if bloqueado(ip):
            flash('Muitas tentativas. Aguarde alguns minutos.', 'e')
        else:
            c = cfg_ler()
            ok = hmac.compare_digest(request.form.get('u', ''), c['usuario']) & check_password_hash(c['senha'], request.form.get('s', ''))
            if ok:
                session.clear(); session['adm'] = True; session.permanent = True
                return redirect(url_for('painel'))
            _falhas.setdefault(ip, []).append(time.time()); flash('Usuário ou senha incorretos.', 'e')
    return pagina('''<section style="max-width:340px;margin:60px auto"><h2>Entrar no painel</h2><form method="post">
<p><input name="u" placeholder="Usuário" autofocus style="width:100%;box-sizing:border-box"></p>
<p><input name="s" type="password" placeholder="Senha" style="width:100%;box-sizing:border-box"></p><button>Entrar</button></form></section>''')

@app.route('/admin/sair')
def sair():
    session.clear(); return redirect(url_for('login'))

@app.route('/admin/')
@app.route('/admin')
@exige
def painel():
    linhas = ''
    nomes = {'configs': ('configs.pck', 'baús e pontos de navegação (cliente)'), 'npcgen': ('npcgen.data (a114)', 'objetos, NPCs e monstros do mapa (servidor)'),
             'elements': ('elements.data', 'nomes dos objetos/NPCs/monstros (servidor)'), 'coletaveis': ('lista de coletáveis', 'posições de coletáveis e relíquias (copiada do site)')}
    for k, (n, d) in nomes.items():
        f = DATA / 'cache' / PARTES[k]
        if f.exists(): st = '<span class="ok">✔ carregado</span> <small>%s</small>' % time.strftime('%d/%m/%Y %H:%M', time.localtime(f.stat().st_mtime))
        elif k == 'coletaveis': st = '<span class="mut">usando a lista padrão embutida</span>'
        else: st = '<span class="no">não enviado</span>'
        linhas += f'<tr><td><b>{n}</b><br><small>{d}</small></td><td>{st}</td></tr>'
    fu = DATA / 'cache' / 'fundo.jpg'
    st = '<span class="ok">✔ gerado</span>' if fu.exists() else '<span class="no">não enviado</span>'
    linhas += f'<tr><td><b>surfaces.pck</b> (+ .pkx)<br><small>imagem do mapa e ícones do jogo</small></td><td>{st}</td></tr>'
    cfg, pontos, nomes_, grupos = montar_dados()
    resumo = ' · '.join(f'{esc(g)}: {n}' for g, n in sorted(grupos.items())) or 'nenhum ponto ainda'
    corpo = f'''<section><h2>Situação dos dados</h2><table>{linhas}</table><p class="mut">No mapa agora: {len(pontos)} pontos<br><small>{resumo}</small></p></section>
<section><h2>Enviar arquivos do jogo</h2>
<p class="mut">Pode enviar um ou vários de uma vez. O tipo é reconhecido pelo nome: <b>configs.pck</b>, <b>surfaces.pck</b> (com o <b>surfaces.pkx</b>, se existir), <b>elements.data</b>, <b>npcgen.data</b> (do mapa a114) e o texto/JSON dos coletáveis.
Cada envio substitui o anterior e o mapa é atualizado na hora.</p>
<form id="f"><input type="file" id="arq" multiple style="width:100%"><p><button type="submit" id="go">Enviar e processar</button></p></form>
<div id="fila"></div><pre id="log" class="mut" style="white-space:pre-wrap"></pre></section>
<script>
const CSRF={js(csrf())};
const fila=document.getElementById('fila'), log=document.getElementById('log');
const PED=8*1024*1024;
function pedaco(file,pos,fim,s,p){{return new Promise(res=>{{const x=new XMLHttpRequest();
 x.upload.onprogress=e=>{{if(e.lengthComputable)p.value=(pos+e.loaded)*100/file.size}};
 x.onload=()=>{{let r={{}};try{{r=JSON.parse(x.responseText)}}catch(e){{}};res({{st:x.status,r}})}};
 x.onerror=()=>res({{st:0,r:{{}}}});x.ontimeout=x.onerror;
 x.open('POST','/admin/enviar?nome='+encodeURIComponent(file.name)+'&pos='+pos+'&fim='+(fim?1:0));x.setRequestHeader('X-CSRF',CSRF);
 x.send(file.slice(pos,Math.min(pos+PED,file.size)));}})}}
async function envia(file){{const b=document.createElement('div');b.innerHTML='<small></small><progress max=100 value=0></progress>';fila.append(b);
 const s=b.querySelector('small'),p=b.querySelector('progress');s.textContent=file.name;let pos=0,tent=0,r;
 while(true){{const fim=pos+PED>=file.size;const q=await pedaco(file,pos,fim,s,p);
  if(q.st==200){{tent=0;if(fim){{s.textContent=file.name+' → enviado ('+q.r.tipo+'), processando…';p.value=100;return q.r}}pos+=PED;continue}}
  if(q.st==409&&q.r.tamanho!=null&&tent<20){{pos=q.r.tamanho;tent++;continue}}
  if(q.st==0&&tent<20){{tent++;s.textContent=file.name+' → conexão caiu, tentando de novo ('+tent+')…';await new Promise(t=>setTimeout(t,2000));
    const c=await fetch('/admin/tamanho?nome='+encodeURIComponent(file.name));if(c.ok)pos=(await c.json()).tamanho;continue}}
  s.textContent=file.name+' → '+(q.r.erro||'falha '+q.st);throw 0}}}}
document.getElementById('f').onsubmit=async e=>{{e.preventDefault();const fs=[...document.getElementById('arq').files];if(!fs.length)return;
 document.getElementById('go').disabled=true;fila.replaceChildren();
 fs.sort((a,b)=>(a.name.toLowerCase().endsWith('.pkx'))-(b.name.toLowerCase().endsWith('.pkx')));
 let surf=false;
 for(const f of fs){{try{{await envia(f);if(/surfaces.*\\.pck$/i.test(f.name))surf=true}}catch(e){{}}}}
 if(surf)await fetch('/admin/processar-surfaces',{{method:'POST',headers:{{'X-CSRF':CSRF}}}});
 const t=setInterval(async()=>{{const r=await (await fetch('/admin/status')).json();log.textContent=r.log.join('\\n');if(!r.ativo){{clearInterval(t);document.getElementById('go').disabled=false;if(r.log.length)log.textContent+='\\n\\nConcluído. Recarregue esta página para ver a situação.'}}}},1000);}};
</script>'''
    return pagina(corpo)

# ---- upload e processamento em segundo plano
ESTADO = {'ativo': 0, 'log': []}
_el = threading.Lock()
def logar(m):
    with _el: ESTADO['log'].append(m); ESTADO['log'] = ESTADO['log'][-60:]

def tipo_arquivo(nome):
    n = nome.lower()
    if n.endswith('.pkx'): return 'surfaces_x' if 'surfaces' in n else None
    if n.endswith('.pck'): return 'surfaces' if 'surfaces' in n else 'configs' if 'configs' in n else None
    if n.endswith('.data'): return 'elements' if 'elements' in n else 'npcgen' if 'npcgen' in n else None
    if n.endswith(('.txt', '.json')): return 'coletaveis'
    return None

def gravar_cache(nome, dados):
    f = DATA / 'cache' / PARTES[nome]; tmp = f.with_suffix('.tmp'); tmp.write_text(json.dumps(dados, ensure_ascii=False), 'utf-8'); tmp.replace(f)

def trabalho(tipo, caminho):
    with _el: ESTADO['ativo'] += 1
    try:
        logar(f'[{tipo}] processando…')
        if tipo == 'configs': gravar_cache('configs', P.processar_configs(caminho))
        elif tipo == 'npcgen': gravar_cache('npcgen', P.processar_npcgen(caminho))
        elif tipo == 'elements': gravar_cache('elements', P.processar_elements(caminho))
        elif tipo == 'coletaveis': gravar_cache('coletaveis', P.processar_coletaveis(Path(caminho).read_bytes()))
        elif tipo == 'surfaces':
            cs = [caminho]; x = Path(caminho).with_suffix('.pkx')
            if x.exists(): cs.append(str(x))
            P.processar_surfaces(cs, DATA / 'cache', logar)
        logar(f'[{tipo}] ✔ pronto')
    except Exception as e:
        traceback.print_exc(); logar(f'[{tipo}] ✖ erro: {e}')
    finally:
        with _el: ESTADO['ativo'] -= 1
        if tipo in ('configs', 'npcgen', 'elements', 'coletaveis'):
            try: Path(caminho).unlink()
            except OSError: pass

_fila_pck = {}
@app.route('/admin/enviar', methods=['POST'])
@exige
def enviar():
    if not csrf_ok(): return jsonify(erro='sessão expirada, recarregue a página'), 403
    nome = os.path.basename(request.args.get('nome', ''))
    tipo = tipo_arquivo(nome)
    if not tipo: return jsonify(erro='não reconheci este arquivo pelo nome'), 400
    up = DATA / 'uploads'
    dest = up / ('surfaces.pkx' if tipo == 'surfaces_x' else 'surfaces.pck' if tipo == 'surfaces' else nome)
    pos = int(request.args.get('pos', 0)); fim = request.args.get('fim', '1') == '1'
    atual = dest.stat().st_size if dest.exists() else 0
    if pos == 0: atual = 0
    if pos != atual: return jsonify(erro='posição inesperada', tamanho=atual), 409
    with open(dest, 'wb' if pos == 0 else 'ab') as f:
        while True:
            b = request.stream.read(1 << 20)
            if not b: break
            f.write(b)
    if not fim: return jsonify(tipo=tipo, tamanho=dest.stat().st_size)
    if tipo == 'surfaces_x': return jsonify(tipo='surfaces.pkx (usado junto com o surfaces.pck)')
    if tipo == 'surfaces':
        x = up / 'surfaces.pkx'
        if x.exists(): x.unlink()      # pkx antigo não vale para um pck novo; o novo (se houver) chega depois
        return jsonify(tipo='surfaces.pck')
    threading.Thread(target=trabalho, args=(tipo, str(dest)), daemon=True).start()
    return jsonify(tipo=tipo)

@app.route('/admin/processar-surfaces', methods=['POST'])
@exige
def processar_surfaces():
    if not csrf_ok(): return jsonify(erro='sessão expirada'), 403
    pck = DATA / 'uploads' / 'surfaces.pck'
    if not pck.exists(): return jsonify(erro='sem surfaces.pck'), 400
    threading.Thread(target=trabalho, args=('surfaces', str(pck)), daemon=True).start()
    return jsonify(ok=1)

@app.route('/admin/tamanho')
@exige
def tamanho():
    nome = os.path.basename(request.args.get('nome', '')); tipo = tipo_arquivo(nome)
    dest = DATA / 'uploads' / ('surfaces.pkx' if tipo == 'surfaces_x' else 'surfaces.pck' if tipo == 'surfaces' else nome)
    return jsonify(tamanho=dest.stat().st_size if tipo and dest.exists() else 0)

@app.route('/admin/status')
@exige
def status():
    with _el: return jsonify(ativo=ESTADO['ativo'], log=list(ESTADO['log']))

# ---- menu do usuário
@app.route('/admin/menu', methods=['GET', 'POST'])
@exige
def menu():
    cfg = cfg_ler()
    cfg_todos = dict(montar_todos_grupos())
    if request.method == 'POST':
        if not csrf_ok(): abort(403)
        novo = {}
        gs = request.form.getlist('g')
        for i, g in enumerate(gs):
            novo[g] = {'visivel': f'vis{i}' in request.form, 'ligado': f'lig{i}' in request.form,
                       'rotulo': request.form.get(f'rot{i}', '').strip()[:60], 'ordem': int(request.form.get(f'ord{i}', '999') or 999)}
            up = request.files.get(f'ico{i}')
            nome_ic = DATA / 'icones' / (re.sub(r'\W', '_', g) + '.png')
            if request.form.get(f'del{i}') and nome_ic.exists(): nome_ic.unlink()
            if up and up.filename:
                try:
                    from PIL import Image
                    im = Image.open(up.stream); im.load(); im = im.convert('RGBA'); im.thumbnail((96, 96)); im.save(nome_ic, 'PNG')
                except Exception: flash(f'Imagem inválida para {g}.', 'e')
        cfg['camadas'] = novo; cfg_gravar(cfg); flash('Menu salvo.')
        return redirect(url_for('menu'))
    cc = cfg['camadas']
    ordem = sorted(cfg_todos, key=lambda g: (cc.get(g, {}).get('ordem', 999), g))
    lin = ''
    for i, g in enumerate(ordem):
        c = cc.get(g, {}); vis = c.get('visivel', True); lig = c.get('ligado', g not in GRUPOS_PADRAO_OFF)
        tem = (DATA / 'icones' / (re.sub(r'\W', '_', g) + '.png')).exists()
        lin += f'''<tr><td><input type="hidden" name="g" value="{esc(g)}"><b>{esc(g)}</b><br><small>{cfg_todos[g]} pontos</small></td>
<td><input type="checkbox" name="vis{i}" {'checked' if vis else ''}></td><td><input type="checkbox" name="lig{i}" {'checked' if lig else ''}></td>
<td><input name="rot{i}" value="{esc(c.get('rotulo', ''))}" placeholder="{esc(g)}" size="22"></td><td><input name="ord{i}" type="number" value="{c.get('ordem', i + 1)}" style="width:60px"></td>
<td><input type="file" name="ico{i}" accept="image/*" style="width:150px">{'<br><label><input type="checkbox" name="del%d"> remover ícone próprio</label>' % i if tem else ''}</td></tr>'''
    corpo = f'''<section><h2>Menu lateral do usuário</h2><p class="mut"><b>Aparece</b>: a camada existe no menu (desmarcada, os pontos somem do mapa). <b>Ligada</b>: já vem marcada ao abrir. Você também pode renomear, reordenar e trocar o ícone.</p>
<form method="post" enctype="multipart/form-data"><input type="hidden" name="csrf" value="{csrf()}">
<table><tr><th>Camada</th><th>Aparece</th><th>Ligada</th><th>Nome no menu</th><th>Ordem</th><th>Ícone próprio</th></tr>{lin}</table>
<p><button>Salvar menu</button></p></form></section>'''
    return pagina(corpo)

def montar_todos_grupos():
    cfg = cfg_ler(); bk = cfg['camadas']; cfg['camadas'] = {}
    colet = parte('coletaveis') or padroes_coletaveis()
    pontos, nomes = P.montar(parte('configs'), parte('npcgen'), parte('elements'), colet, cfg['chefes'].splitlines())
    if not cfg.get('todos_blocos'):
        lib = {(int(b[2]), int(b[:2])) for b in cfg['blocos']}
        pontos = [p for p in pontos if P.bloco(p) in lib]
    n = {}
    for p in pontos:
        g = P.grupo_de(p, nomes); n[g] = n.get(g, 0) + 1
    return n.items()

# ---- áreas e pontos
@app.route('/admin/filtros', methods=['GET', 'POST'])
@exige
def filtros():
    cfg = cfg_ler()
    if request.method == 'POST':
        if not csrf_ok(): abort(403)
        cfg['blocos'] = sorted(request.form.getlist('b')); cfg['todos_blocos'] = 'todos' in request.form
        cfg['ocultar'] = request.form.get('ocultar', '')[:20000]; cfg['chefes'] = request.form.get('chefes', '')[:5000]; cfg_gravar(cfg); flash('Salvo.')
        return redirect(url_for('filtros'))
    lib = set(cfg['blocos'])
    g = ''
    for l in range(11):
        for c in range(9):
            b = f'{l:02d}{c}'
            g += f'<label title="linha {l}, coluna {c}"><input type="checkbox" name="b" value="{b}" {"checked" if b in lib else ""}>{b}</label>'
    corpo = f'''<section><h2>Áreas do mapa e pontos escondidos</h2><form method="post"><input type="hidden" name="csrf" value="{csrf()}">
<p><label><input type="checkbox" name="todos" {'checked' if cfg.get('todos_blocos') else ''}> Mostrar o mapa inteiro (ignora a grade abaixo)</label></p>
<p class="mut">Blocos liberados (número = linha 00–10 de cima para baixo + coluna 0–8). Pontos fora dos blocos marcados ficam escondidos.</p>
<div class="grade">{g}</div>
<p class="mut" style="margin-top:16px">Pontos escondidos, um por linha, em coordenadas do jogo <code>X Y</code> (tolerância de 1). Esconde qualquer ponto naquela posição.</p>
<textarea name="ocultar" rows="8" style="width:100%;box-sizing:border-box">{esc(cfg['ocultar'])}</textarea><p class="mut" style="margin-top:16px">Chefes: um nome ou ID por linha. Além destes, todo monstro cujo modelo seja de "boss" também vira chefe. Chefes usam o ícone de monstro com borda vermelha.</p>
<textarea name="chefes" rows="5" style="width:100%;box-sizing:border-box">{esc(cfg['chefes'])}</textarea><p><button>Salvar</button></p></form></section>'''
    return pagina(corpo)

# ---- conta
@app.route('/admin/conta', methods=['GET', 'POST'])
@exige
def conta():
    cfg = cfg_ler()
    if request.method == 'POST':
        if not csrf_ok(): abort(403)
        u, s1, s2 = request.form.get('u', '').strip(), request.form.get('s1', ''), request.form.get('s2', '')
        if not check_password_hash(cfg['senha'], request.form.get('atual', '')): flash('Senha atual incorreta.', 'e')
        elif not u or len(u) > 40: flash('Usuário inválido.', 'e')
        elif len(s1) < 6: flash('A nova senha precisa ter ao menos 6 caracteres.', 'e')
        elif s1 != s2: flash('As senhas novas não conferem.', 'e')
        elif s1 == 'admin': flash('Escolha outra senha que não seja "admin".', 'e')
        else:
            cfg.update(usuario=u, senha=generate_password_hash(s1), trocar=False); cfg_gravar(cfg)
            flash('Usuário e senha alterados.'); return redirect(url_for('conta'))
    corpo = f'''<section style="max-width:420px"><h2>Trocar usuário e senha</h2><form method="post"><input type="hidden" name="csrf" value="{csrf()}">
<p>Senha atual<br><input type="password" name="atual" style="width:100%;box-sizing:border-box"></p>
<p>Usuário<br><input name="u" value="{esc(cfg['usuario'])}" style="width:100%;box-sizing:border-box"></p>
<p>Nova senha<br><input type="password" name="s1" style="width:100%;box-sizing:border-box"></p>
<p>Repetir nova senha<br><input type="password" name="s2" style="width:100%;box-sizing:border-box"></p><button>Salvar</button></form></section>'''
    return pagina(corpo)

@app.after_request
def cab(r):
    if request.path.startswith('/admin'): r.headers['Cache-Control'] = 'no-store'; r.headers['X-Frame-Options'] = 'DENY'
    return r

if __name__ == '__main__':
    app.run('0.0.0.0', int(os.environ.get('PORT', 8080)))
