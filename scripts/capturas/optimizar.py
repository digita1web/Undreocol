#!/usr/bin/env python3
"""Convierte las capturas PNG a WebP, saca la imagen del recibo del PDF real y arma la imagen de portada del README.

    optimizar.py <carpeta-con-los-PNG> <carpeta-de-salida>
"""
import subprocess, sys
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter

origen, destino = Path(sys.argv[1]), Path(sys.argv[2])
destino.mkdir(parents=True, exist_ok=True)

def recortar_blanco(img, margen=18):
    fondo = Image.new(img.mode, img.size, (255, 255, 255))
    caja = ImageChops.difference(img, fondo).getbbox()
    if not caja:
        return img
    x0, y0, x1, y1 = caja
    return img.crop((max(0, x0 - margen), max(0, y0 - margen), min(img.width, x1 + margen), min(img.height, y1 + margen)))

def esquinas(img, radio):
    img = img.convert('RGBA')
    mascara = Image.new('L', img.size, 0)
    ImageDraw.Draw(mascara).rounded_rectangle((0, 0, img.width - 1, img.height - 1), radio, fill=255)
    img.putalpha(mascara)
    return img

def con_sombra(base, img, pos, radio=18, desenfoque=26, desplazamiento=(0, 16), opacidad=70):
    sombra = Image.new('RGBA', base.size, (0, 0, 0, 0))
    capa = Image.new('RGBA', img.size, (0, 40, 24, opacidad))
    capa.putalpha(img.getchannel('A').point(lambda v: v * opacidad // 255))
    sombra.paste(capa, (pos[0] + desplazamiento[0], pos[1] + desplazamiento[1]), capa)
    base.alpha_composite(sombra.filter(ImageFilter.GaussianBlur(desenfoque)))
    base.alpha_composite(img, pos)

# 1. PNG → WebP
for png in sorted(origen.glob('*.png')):
    im = Image.open(png).convert('RGB')
    if png.stem.startswith('lector-'):                       # celular: 412 px de ancho lógico a doble resolución → 1.5×
        im = im.resize((int(im.width * 0.75), int(im.height * 0.75)), Image.LANCZOS)
    im.save(destino / f'{png.stem}.webp', 'WEBP', quality=82, method=6)
    print('  ', png.stem + '.webp', (destino / f'{png.stem}.webp').stat().st_size // 1024, 'KB')

# 2. El recibo impreso: la primera página del PDF real del servidor
pdf = origen / 'recibo.pdf'
if pdf.exists():
    subprocess.run(['pdftoppm', '-r', '120', '-f', '1', '-l', '1', '-png', str(pdf), str(origen / 'recibo')], check=True)
    pagina = sorted(origen.glob('recibo-*.png'))[0]
    im = recortar_blanco(Image.open(pagina).convert('RGB'))
    im.save(destino / 'recibo.webp', 'WEBP', quality=86, method=6)
    print('   recibo.webp', (destino / 'recibo.webp').stat().st_size // 1024, 'KB', im.size)

# 3. Portada: el panel de la oficina y la app del lector, juntos
inicio, lector = origen / 'admin-inicio.png', origen / 'lector-lectura.png'
if inicio.exists() and lector.exists():
    W, H = 1600, 880
    fondo = Image.new('RGBA', (W, H))
    px = fondo.load()
    for y in range(H):
        for x in range(W):
            t = (x / W * 0.6 + y / H * 0.4)
            px[x, y] = (int(230 - 38 * t), int(247 - 18 * t), int(239 - 14 * t), 255)
    esc = esquinas(Image.open(inicio).convert('RGB').resize((1180, int(900 * 1180 / 1440)), Image.LANCZOS), 22)
    con_sombra(fondo, esc, (60, 90))
    tel = Image.open(lector).convert('RGB')
    tel = tel.resize((int(tel.width * 740 / tel.height), 740), Image.LANCZOS)
    marco = Image.new('RGBA', (tel.width + 20, tel.height + 20), (24, 38, 33, 255))
    marco = esquinas(marco, 46)
    marco.alpha_composite(esquinas(tel, 36), (10, 10))
    con_sombra(fondo, marco, (1160, 70), desenfoque=30, desplazamiento=(0, 22), opacidad=110)
    fondo.convert('RGB').save(destino / 'portada.webp', 'WEBP', quality=84, method=6)
    print('   portada.webp', (destino / 'portada.webp').stat().st_size // 1024, 'KB')
