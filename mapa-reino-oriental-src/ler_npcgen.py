"""Leitor do npcgen.data (formato versão 7 a 11)."""
import struct

def ler(caminho):
    d = open(caminho, 'rb').read()
    p = 0
    def u(fmt):
        nonlocal p
        v = struct.unpack_from('<' + fmt, d, p); p += struct.calcsize('<' + fmt); return v
    versao, n_npc, n_rec, n_din = u('4I')
    n_gat = u('I')[0] if versao > 6 else 0
    npcs, recursos = [], []
    for _ in range(n_npc):
        local, qtd = u('2I'); x, y, z = u('3f'); u('6f'); u('2I'); u('3B'); u('I')
        if versao > 6: u('3I')
        itens = []
        for _ in range(qtd):
            i, qt, rn, mt, ag = u('5I'); u('2f'); u('3I'); u('4B'); u('4I')
            if versao >= 11: u('I')
            itens.append((i, qt, rn))
        npcs.append({'local': local, 'x': x, 'y': y, 'z': z, 'itens': itens})
    for _ in range(n_rec):
        x, y, z, rx, rz = u('5f'); qtd = u('I')[0]; u('3B'); u('I'); u('3B'); u('2I')
        itens = []
        for _ in range(qtd):
            tipo, i, rn, qt = u('4I'); u('f')
            itens.append((tipo, i, rn, qt))
        recursos.append({'x': x, 'y': y, 'z': z, 'itens': itens})
    return versao, npcs, recursos, p, len(d)
