"""Processamento dos arquivos do jogo: PCK (com .pkx), configs, npcgen, elements, mapa e ícones."""
import base64, io, json, re, struct, zlib
from pathlib import Path
from PIL import Image

K1, K2 = 0xA8937462, 0xF1A43653
MAPA = 'a114'
T = 384                                  # pixels de cada bloco no mapa final
NT = {'0': 'Baú de Exploração', '1': 'Baú de Missão', '2': 'Baú de Conquista'}


# ---------------------------------------------------------------- PCK
class PCK:
    """Lê arquivos de dentro de um .pck (formatos 2.0.2 e 2.0.3); se houver .pkx ele é lido como continuação."""
    def __init__(self, caminhos):
        self.fs = [open(c, 'rb') for c in caminhos]
        self.tam = [Path(c).stat().st_size for c in caminhos]
        self.total = sum(self.tam)
        n, ver = struct.unpack('<II', self._ler(self.total - 8, 8))
        v3 = ver == 0x20003
        if not v3 and ver != 0x20002:
            raise ValueError('formato do PCK não reconhecido (versão %#x)' % ver)
        if v3:
            r = self._ler(self.total - 280, 8)
            ini = (struct.unpack_from('<I', r, 4)[0] ^ 0xFFFFFFFF) * 4294967296 + (struct.unpack_from('<I', r, 0)[0] ^ K1)
        else:
            ini = struct.unpack('<I', self._ler(self.total - 272, 4))[0] ^ K1
        if ini >= self.total or n > 2_000_000:
            raise ValueError('formato ou chave do PCK diferente do padrão')
        tab = self._ler(ini, self.total - ini)
        self.indice = {}
        p = 0
        limite = 288 if v3 else 276
        for _ in range(n):
            a, b = struct.unpack_from('<II', tab, p)
            t = a ^ K1
            if t > limite or (b ^ K2) != t:
                raise ValueError('chave do PCK diferente do padrão')
            e = tab[p + 8:p + 8 + t]; p += 8 + t
            if t < limite:
                e = zlib.decompress(e)
            nome = e[:260].split(b'\0')[0].decode('gbk', 'replace').replace('/', '\\').lower()
            if v3:
                pos, tam, comp = struct.unpack_from('<QII', e, 264)
            else:
                pos, tam, comp = struct.unpack_from('<III', e, 260)
            self.indice[nome] = (pos, tam, comp)

    def _ler(self, pos, n):
        out = bytearray()
        base = 0
        for f, t in zip(self.fs, self.tam):
            if n <= 0: break
            if pos < base + t:
                f.seek(pos - base)
                parte = f.read(min(n, base + t - pos))
                out += parte; pos += len(parte); n -= len(parte)
            base += t
        return bytes(out)

    def tem(self, nome): return nome.lower() in self.indice
    def ler(self, nome):
        pos, tam, comp = self.indice[nome.lower()]
        d = self._ler(pos, comp)
        return zlib.decompress(d) if comp < tam else d
    def fechar(self):
        for f in self.fs: f.close()


# ---------------------------------------------------------------- configs.pck
def _pontos_coord(dados, origem='o'):
    texto = dados.decode('utf-16' if dados[:2] == b'\xff\xfe' else 'gbk', 'replace')
    for linha in texto.splitlines():
        c = linha.split()
        if len(c) == 5 and c[1] == MAPA and c[0].isdigit():
            yield [int(c[0]), float(c[2]), float(c[3]), float(c[4]), origem]

def _baus(dados):
    texto = re.sub(r'--\[\[.*?--\]\]', '', dados.decode('utf-8', 'replace'), flags=re.S)
    partes = re.split(r'TreasureInfo\[(\d+)\]\s*=', texto)
    for k in range(1, len(partes), 2):
        for i, x, z, tipo in re.findall(
                r'treasure\d+\s*=\s*\{\s*id\s*=\s*(\d+),\s*x\s*=\s*(-?[\d.]+),\s*z\s*=\s*(-?[\d.]+),\s*type\s*=\s*(\d+)', partes[k + 1]):
            yield [int(i), float(x), 0, float(z), f't{tipo}{partes[k]}']

def processar_configs(caminho):
    pck = PCK([caminho])
    try:
        caixas = list(_baus(pck.ler('configs\\lua\\treasureinfo.lua')))
        ocupado = {(round(c[1] / 5), round(c[3] / 5)) for c in caixas}
        def perto(p):
            return any((round(p[1] / 5) + dx, round(p[3] / 5) + dz) in ocupado for dx in (-1, 0, 1) for dz in (-1, 0, 1))
        outros = [p for arq in ('coord_data2', 'coord_data') for p in _pontos_coord(pck.ler(f'configs\\{arq}.txt')) if not perto(p)]
    finally:
        pck.fechar()
    if not caixas:
        raise ValueError('não encontrei a lista de baús (configs\\lua\\treasureinfo.lua) neste arquivo')
    return {'caixas': caixas, 'outros': outros}


# ---------------------------------------------------------------- npcgen.data + elements.data
def processar_npcgen(caminho):
    from ler_npcgen import ler
    _, npcs, rec, _, _ = ler(caminho)
    return {'rec': [[r['itens'][0][1], r['x'], r['y'], r['z']] for r in rec if r['itens']],
            'npc': [[it[0], n['x'], n['y'], n['z']] for n in npcs for it in n['itens']]}

def processar_elements(caminho):
    from ler_elements import cfg_ler, ler as ler_el
    blocos = cfg_ler(str(Path(__file__).parent / 'PW_1.8.9_v623.cfg'))
    res, _, _, erro = ler_el(open(caminho, 'rb').read(), blocos, 'mppc', {'MINE_ESSENCE', 'NPC_ESSENCE', 'MONSTER_ESSENCE'})
    if 'MINE_ESSENCE' not in res or 'NPC_ESSENCE' not in res:
        raise ValueError(f'não consegui ler o elements.data ({erro}). Ele precisa ser da versão 1.8.x (config v623).')
    return {'mina': {str(m['id']): [m['name'], m['file_model']] for m in res['MINE_ESSENCE']},
            'npc': {str(m['ID']): m['Name'] for m in res['NPC_ESSENCE']},
            'mon': {str(m['ID']): [m['Name'], m['file_model'].lower()] for m in res.get('MONSTER_ESSENCE', [])}}


# ---------------------------------------------------------------- coletáveis copiados do site
def processar_coletaveis(dados):
    """Aceita a lista [[nome,X,Y,altura],...] ou o texto do menu do site ('Nome · X, Y (Z)'), puro ou dentro de um JSON {texto:...}."""
    txt = dados.decode('utf-8-sig', 'replace')
    try:
        v = json.loads(txt)
        if isinstance(v, list) and v and isinstance(v[0], list):
            return [[str(a), int(b), int(c), int(d)] for a, b, c, d in v]
        if isinstance(v, dict) and 'texto' in v:
            txt = v['texto']
    except ValueError:
        pass
    out = []
    for l in txt.splitlines():
        m = re.match(r'^\s*(.*?)\s*·\s*(-?\d+),\s*(-?\d+)\s*\((-?\d+)\)\s*$', l)
        if m: out.append([m[1], int(m[2]), int(m[3]), int(m[4])])
    if not out:
        raise ValueError('não encontrei linhas no formato "Nome · X, Y (altura)"')
    # o menu do site mistura baús, monstros, NPCs etc.: ficam só os coletáveis e relíquias
    f = Path(__file__).parent / 'padroes' / 'coletaveis_site.json'
    if f.exists():
        ok = {n for n, *_ in json.loads(f.read_text('utf-8'))}
        out = [o for o in out if o[0] in ok]
        if not out:
            raise ValueError('nenhum coletável conhecido encontrado na lista')
    return out


# ---------------------------------------------------------------- surfaces.pck: mapa e ícones
def _png(im, max_lado=96):
    im = im.convert('RGBA')
    if max(im.size) > max_lado: im.thumbnail((max_lado, max_lado))
    b = io.BytesIO(); im.save(b, 'PNG'); return 'data:image/png;base64,' + base64.b64encode(b.getvalue()).decode()

AUTO = {'Cogumelinho': ['蘑菇', '菇'], 'Lótus Noturna': ['荷花'], 'Concha': ['海澜贝', '贝壳'], 'Pena de Fênix': ['凤鸾羽毛', '羽毛'],
        'Jade da Essência Espiritual': ['灵息髓玉', '髓玉'], 'Dente-de-Leão': ['蒲公英'], 'Trepadeira de Sangue Venenosa': ['藤蔓'],
        'Espada Quebrada do Passado': ['断剑'], 'Vermelho da Saudade': ['枫叶'], 'Caracol de Água Cristalina': ['泥螺', '螺']}

def processar_surfaces(caminhos, pasta_saida, log=print):
    pck = PCK(caminhos)
    try:
        tela = Image.new('RGB', (9 * T, 11 * T), (15, 23, 32)); ok = 0
        for l in range(11):
            for k in range(9):
                nome = f'surfaces\\maps224\\{l:02d}{k}.dds'
                if not pck.tem(nome): continue
                try:
                    im = Image.open(io.BytesIO(pck.ler(nome))); im.load()
                    tela.paste(im.convert('RGB').resize((T, T)), (k * T, l * T)); ok += 1
                except Exception as e:
                    log(f'bloco {l:02d}{k}: {e}')
        if not ok: raise ValueError('não encontrei os blocos do mapa (surfaces\\maps224) neste arquivo')
        tela.save(Path(pasta_saida) / 'fundo.jpg', 'JPEG', quality=88)
        log(f'{ok} de 99 blocos do mapa')
        icones = {'t': {}, 'auto': {}}
        base = 'surfaces\\version02\\特殊图标\\东陆地图\\'
        for tag, arq in (('t00', '探索宝匣_01'), ('t01', '探索宝匣_02'), ('t10', '任务宝匣_01'), ('t11', '任务宝匣_02'), ('t20', '挑战宝匣_01'), ('t21', '挑战宝匣_02')):
            if pck.tem(base + arq + '.tga'):
                im = Image.open(io.BytesIO(pck.ler(base + arq + '.tga'))); im.load(); icones['t'][tag] = _png(im, 64)
        log(f'{len(icones["t"])} ícones de baú')
        atlas_nome, txt_nome = 'surfaces\\iconset\\iconlist_ivtrm.dds', 'surfaces\\iconset\\iconlist_ivtrm.txt'
        if pck.tem(atlas_nome) and pck.tem(txt_nome):
            atlas = Image.open(io.BytesIO(pck.ler(atlas_nome))).convert('RGBA')
            b = pck.ler(txt_nome)
            enc = 'utf-16' if b[:2] == b'\xff\xfe' else 'utf-8-sig' if b[:3] == b'\xef\xbb\xbf' else 'gbk'
            linhas = b.decode(enc, 'replace').splitlines()
            w, h = int(linhas[0]), int(linhas[1]); nomes = [x for x in linhas[4:] if x]
            col = atlas.width // w
            def recorte(i): return atlas.crop(((i % col) * w, (i // col) * h, (i % col) * w + w, (i // col) * h + h))
            for grupo, chaves in AUTO.items():
                for ch in chaves:
                    i = next((j for j, n in enumerate(nomes) if ch in n), -1)
                    if i >= 0:
                        icones['auto'][grupo] = _png(recorte(i), 64); break
            log(f'{len(icones["auto"])} ícones automáticos de coletáveis')
            # relíquias: ícone do pacote de missão, com borda colorida
            pacote = 'surfaces\\男物品\\遗失的包裹.dds'
            if pck.tem(pacote):
                from PIL import ImageDraw
                base_im = Image.open(io.BytesIO(pck.ler(pacote))).convert('RGBA').resize((48, 48))
                for grupo, cor in (('Relíquia (Raiz)', '#5cff7a'), ('Relíquia (Cauda)', '#c77dff')):
                    im = base_im.copy(); ImageDraw.Draw(im).rectangle((1, 1, 46, 46), outline=cor, width=3)
                    icones['auto'][grupo] = _png(im, 48)
        (Path(pasta_saida) / 'icones.json').write_text(json.dumps(icones), encoding='utf-8')
    finally:
        pck.fechar()


# ---------------------------------------------------------------- montagem dos pontos
def bloco(p):
    return (int((p[1] + 9 * 1024 / 2) // 1024), int((11 * 1024 / 2 - p[3]) // 1024))

CHEFES_PADRAO = ['Chama·Estrela Punitiva·Pena', 'Alma Caótica da Perdição', 'Mestre Espadachim Ku Xing']

def montar(configs, npcgen, elementos, coletaveis, chefes=()):
    """Devolve (pontos, nomes). nomes[id] = [nome, grupo]. Os pontos são [id, x, y, z, tag]."""
    nomes = {}
    chefes = {str(c).strip().lower() for c in chefes if str(c).strip()}
    eh_chefe = lambda i, nm, mod: 'boss' in mod or nm.lower() in chefes or str(i) in chefes
    caixas = configs['caixas'] if configs else []
    outros = list(configs['outros']) if configs else []
    recursos, fontes, teleportes, monstros = [], [], [], []
    if npcgen:
        recursos = [p + ['r'] for p in npcgen['rec']]
        ids_r = {p[0] for p in recursos}
        outros = [p for p in outros if p[0] not in ids_r]
        npc_pts = npcgen['npc']
        if elementos:
            minas, npcn, mons = elementos['mina'], elementos['npc'], elementos['mon']
            cenario = ('Vaso', 'Espelho', '')
            for p in npc_pts:
                m = mons.get(str(p[0]))
                if m is None or m[0] in cenario: continue
                monstros.append(p + ['m']); nomes[str(p[0])] = [m[0], 'Chefes' if eh_chefe(p[0], m[0], m[1]) else 'Monstros comuns']
            ids_m = {p[0] for p in monstros}
            outros = [p for p in outros if p[0] not in ids_m]
            for p in outros:
                i = str(p[0])
                if i in npcn: nomes[i] = [npcn[i], 'NPCs']
                elif i in mons: nomes[i] = [mons[i][0], 'Chefes' if eh_chefe(i, mons[i][0], mons[i][1]) else 'Monstros e chefes']
            outros = [p for p in outros if (mons.get(str(p[0])) or [''])[0] not in ('Vaso', 'Espelho')]
            novos = []
            for p in recursos:
                m = minas.get(str(p[0]))
                if not m: continue
                if '挑战石柱' in m[1]: continue          # Pilares de Desafio: fora do mapa até a área existir no PWBR
                nomes[str(p[0])] = [m[0] or 'Objeto de missão', 'Objetos de missão / interação']; novos.append(p)
            recursos = novos
            for p in npc_pts:
                nm = npcn.get(str(p[0]), '')
                if 'Fonte de En' in nm or 'Fonte de Qi' in nm:
                    fontes.append(p + ['f']); nomes[str(p[0])] = [nm, 'Fontes de Energia']
                elif nm in ('Energia', 'Qi'):
                    teleportes.append(p + ['p']); nomes[str(p[0])] = [f'Pedra de Teleporte ({nm})', 'Pedras de Teleporte']
        else:
            recursos = []   # sem elements.data não dá para saber o que cada ponto é
    colet = []
    ids_c = {}
    for nome, gx, gy, gz in coletaveis or []:
        pid = ids_c.setdefault(nome, 9000000 + len(ids_c))
        colet.append([pid, (gx - 400) * 10.0, float(gz), (gy - 550) * 10.0, 'c']); nomes[str(pid)] = [nome, nome]
    return caixas + outros + recursos + fontes + teleportes + monstros + colet, nomes

def grupo_de(p, nomes):
    tag = p[4]
    if tag[0] == 't': return NT.get(tag[1], 'Baús')
    n = nomes.get(str(p[0]))
    return n[1] if n and tag in ('r', 'f', 'p', 'c', 'o', 'm') else 'Pontos sem identificação'
