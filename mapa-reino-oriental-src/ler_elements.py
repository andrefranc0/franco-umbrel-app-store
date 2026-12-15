"""Leitor de elements.data do Perfect World (portado do MyAceEditor, GPL/uso livre da comunidade).
Uso: python ler_elements.py elements.data config.cfg [lista...]"""
import re, struct, sys

def cfg_ler(path):
    t = open(path, 'rb').read().decode('utf-8', 'replace').lstrip('﻿')
    L = [l.strip() for l in t.replace('\r', '').split('\n')]
    L = [l for l in L if l and not l.startswith('#') and not l.startswith('//')]
    n, talk = int(L[0]), int(L[1]); blocos = []
    sz = {'int32':4,'uint32':4,'dword':4,'int':4,'uint':4,'float':4,'int16':2,'uint16':2,'word':2,'short':2,'ushort':2,
          'int8':1,'uint8':1,'byte':1,'sbyte':1,'char':1,'bool':1,'int64':8,'uint64':8,'long':8,'ulong':8,'double':8}
    for i in range(2, len(L), 4):
        m = re.match(r'^(\d+)(?:_(\d+))?\s*-\s*(.+)$', L[i]); nome = m.group(3).strip(); off = L[i+1].upper()
        raw = L[i+2].upper() == 'RAW'; campos = []
        if not raw:
            nomes = L[i+2].rstrip(';').split(';'); tipos = L[i+3].rstrip(';').split(';')
            for k, ty in enumerate(tipos):
                ty = ty.strip().lower()
                if ':' in ty: s = int(ty.split(':')[1])
                else: s = sz[ty]
                campos.append((nomes[k].strip() if k < len(nomes) else f'f{k}', ty, s))
        blocos.append(dict(nome=nome, off=off, raw=raw, campos=campos, tam=sum(c[2] for c in campos)))
    return blocos

class Bits:
    def __init__(s, d): s.d = d; s.at = 0
    def rem(s): return len(s.d)*8 - s.at
    def read(s, n):
        if n > s.rem(): raise ValueError('trunc')
        v = 0
        for _ in range(n):
            v = (v << 1) | ((s.d[s.at >> 3] >> (7 - (s.at & 7))) & 1); s.at += 1
        return v
    def align(s):
        p = (8 - s.at % 8) % 8
        if p: s.read(p)

def mppc_pacote(p, tam):
    b = Bits(p); out = bytearray(tam); at = 0; hist = 0
    while at < tam:
        if b.read(1) == 0: out[at] = b.read(7); at += 1; continue
        if b.read(1) == 0: out[at] = 0x80 | b.read(7); at += 1; continue
        if b.read(1) == 0: dist = 320 + b.read(13)
        elif b.read(1) == 0: dist = 64 + b.read(8)
        else: dist = b.read(6)
        if dist == 0: b.align(); hist = at; continue
        ones = 0
        while b.read(1):
            ones += 1
            if ones > 11: raise ValueError('prefixo')
        ln = 3 if ones == 0 else (1 << (ones+1)) + b.read(ones+1)
        if dist > 8191 or dist > at - hist or ln > tam - at: raise ValueError('ref')
        for _ in range(ln): out[at] = out[at-dist]; at += 1
    return bytes(out)

def mppc(p, tam):
    if tam > 8192:
        try:
            out = bytearray(); i = 0; at = 0
            while at < tam:
                h = p[i] | (p[i+1] << 8); i += 2; c = h & 0x7FFF; s = min(8192, tam-at)
                ch = p[i:i+c]; i += c
                out += mppc_pacote(ch, s) if h & 0x8000 else ch
                at += s
            return bytes(out)
        except Exception: pass
    return mppc_pacote(p, tam)

def decodifica(campos, raw):
    p = 0; r = {}
    for nome, ty, s in campos:
        if ty.startswith('wstring'):
            x = raw[p:p+s]; n = 0
            while n+1 < len(x) and (x[n] | x[n+1]): n += 2
            r[nome] = x[:n].decode('utf-16le', 'replace')
        elif ty.startswith('string'):
            r[nome] = raw[p:p+s].split(b'\0')[0].decode('gbk', 'replace')
        elif ty.startswith(('byte:', 'bytes:')): r[nome] = raw[p:p+s].hex()
        elif ty == 'float': r[nome] = struct.unpack_from('<f', raw, p)[0]
        elif ty == 'double': r[nome] = struct.unpack_from('<d', raw, p)[0]
        else:
            f = {'int64':'q','long':'q','uint64':'Q','ulong':'Q','int16':'h','short':'h','uint16':'H','word':'H','ushort':'H',
                 'int8':'b','sbyte':'b','uint8':'B','byte':'B','char':'B','bool':'B','uint32':'I','uint':'I','dword':'I'}.get(ty, 'i')
            r[nome] = struct.unpack_from('<'+f, raw, p)[0]
        p += s
    return r

def ler(d, blocos, formato, quero=()):
    pos = 4; res = {}; lidos = 0
    def u32():
        nonlocal pos
        v = struct.unpack_from('<I', d, pos)[0]; pos += 4; return v
    def seg():
        nonlocal pos
        for _ in range(4):
            if len(d) - pos < 8: return
            tag = struct.unpack_from('<I', d, pos)[0]
            if tag not in (0xAB7689DD, 0xEE35679F): return
            pos += 4; l = u32(); pos += l
            if tag == 0xAB7689DD: pos += 4
    try:
        for idx, b in enumerate(blocos):
            if b['off'] != 'AUTO': pos += int(b['off'])
            elif idx > 0 and formato == 'mppc': seg()
            else:
                u32(); l = u32(); pos += l
                if idx > 0 and b['nome'].upper() == 'SKILLTOME_SUB_TYPE': pos += 4
            if idx == 0 and formato == 'mppc': seg()
            if b['raw']:
                if b['nome'].upper() == 'TALK_PROC': raise StopIteration  # fim das listas que interessam
                break
            if formato == 'sized': u32()
            cnt = u32(); tam = b['tam']
            if formato == 'sized':
                st = u32()
                if st == 0 and cnt == 0: st = tam
                if st != tam: raise ValueError(f"{b['nome']}: tamanho {st} no arquivo, {tam} no cfg")
            if cnt > 1000000: raise ValueError('contagem absurda')
            itens = []
            if formato == 'mppc':
                if cnt:
                    tab = pos; pos += cnt*6; total = u32(); pay = pos; soma = 0
                    for r in range(cnt):
                        i_d, sz = struct.unpack_from('<IH', d, tab + r*6)
                        if b['nome'] in quero:
                            itens.append(decodifica(b['campos'], mppc(d[pay+soma:pay+soma+sz], tam)))
                        soma += sz
                    if soma != total: raise ValueError('soma índice')
                    pos += total
            else:
                if b['nome'] in quero:
                    for r in range(cnt): itens.append(decodifica(b['campos'], d[pos+r*tam:pos+(r+1)*tam]))
                pos += cnt*tam
            if pos > len(d): raise ValueError('passou do fim')
            if b['nome'] in quero: res[b['nome']] = itens
            lidos += 1
    except StopIteration: lidos = -lidos - 1
    except Exception as e:
        return res, lidos, pos, f"{b['nome']}: {e}"
    return res, lidos, pos, None

if __name__ == '__main__':
    d = open(sys.argv[1], 'rb').read(); bl = cfg_ler(sys.argv[2])
    for f in ('mppc', 'sized', 'simples'):
        r, n, pos, err = ler(d, bl, f, set(sys.argv[3:]))
        print(f, 'blocos', n, 'de', len(bl), 'pos', pos, 'de', len(d), err)
