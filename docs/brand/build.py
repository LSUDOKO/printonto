"""Rebuild the hand-drawn identity and review art; no project dependencies changed."""
from pathlib import Path
import math, subprocess, io, json
from PIL import Image, ImageDraw, ImageFont

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'public/brand'
DOC=ROOT/'docs/brand'
COLORS=['#5B8CFF','#FF5A3C','#FFC23D','#35C48B']
FONT='/home/arpit/.local/share/fonts/Outfit[wght].ttf'
def font(n): return ImageFont.truetype(FONT,n)
def defs(dark=False, y1=5,y2=59):
    stops=['#414949','#202727','#101515','#353d3d'] if dark else ['#ffffff','#e2e7e5','#929d98','#f4f7f5']
    return f'<defs><linearGradient id="metal" gradientUnits="userSpaceOnUse" x1="0" y1="{y1}" x2="0" y2="{y2}">'+''.join(f'<stop offset="{p}" stop-color="{c}"/>' for p,c in zip(['0','.45','.62','1'],stops))+'</linearGradient></defs>'
def point(x,y,angle=12):
    a=math.radians(angle);return (32+x*math.cos(a)-y*math.sin(a),32+x*math.sin(a)+y*math.cos(a))
def body(v=3):
    # One continuous crooked perimeter. Touches are deliberately staggered.
    rad=5 if v==6 else (6 if v!=4 else 9)
    half=15 if v==6 else (16 if v!=5 else 14)
    square=f'<rect x="{32-half}" y="{32-half}" width="{2*half}" height="{2*half}" rx="{rad}" transform="rotate(12 32 32)" stroke="url(#metal)"/>'
    off={1:0,2:6,3:7,4:7,5:5,6:4}[v]
    pts=[point(off,-half),point(half,off),point(-off,half),point(-half,-off)]
    dirs=[(0,-1),(1,0),(0,1),(-1,0)]
    lines=[]
    for i,((x,y),(dx,dy)) in enumerate(zip(pts,dirs)):
        if v==2:
            a=math.radians(12);dx,dy=dx*math.cos(a)-dy*math.sin(a),dx*math.sin(a)+dy*math.cos(a)
        length=5 if v==6 else (9 if v!=5 else 11)
        if v==6:x,y=x+dx*7,y+dy*7
        stroke=COLORS[i] if v in (3,4,5,6) else 'url(#metal)'
        lines.append(f'<path d="M{x:.3f} {y:.3f}l{dx*length:.3f} {dy*length:.3f}" stroke="{stroke}"/>')
    return '<g fill="none" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">'+square+''.join(lines)+'</g>'
def svg(v=3,dark=False):return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'+defs(dark)+body(v)+'</svg>\n'
def render(s,w,h=None):
    args=['rsvg-convert','-w',str(w)]
    if h:args+=['-h',str(h)]
    return Image.open(io.BytesIO(subprocess.check_output(args,input=s.encode()))).convert('RGBA')
def place(im,s,xy,w):im.paste(render(s,w),xy,render(s,w))
def variants():
    im=Image.new('RGB',(1700,1030),'#141817');d=ImageDraw.Draw(im)
    d.text((35,20),'PRINTONTO  /  FIVE CONTACT STUDIES',font=font(27),fill='white')
    names=['01  Centered / chrome','02  Normal / offset','03  Staggered / colour','04  Soft / colour','05  Compact / colour']
    for i in range(5):
        x=25+i*335
        for j,(bg,fg) in enumerate([('#000000','#d6ddd9'),('#ffffff','#303b35')]):
            y=80+j*465;d.rectangle((x,y,x+320,y+448),fill=bg)
            d.text((x+13,y+15),names[i],font=font(18),fill=fg)
            for size,px,py in [(16,20,70),(32,75,62),(64,145,45),(256,32,160)]:
                s=svg(i+1,bool(j));place(im,s,(x+px,y+py),size)
                d.text((x+px,y+py+size+9),str(size),font=font(13),fill=fg)
        (DOC/f'variant-{i+1:02}.svg').write_text(svg(i+1))
    im.save(DOC/'variants.png')

if __name__=='__main__':variants()
