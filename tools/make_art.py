"""Original field-guide woodcuts, rendered for Open Graph. Needs Pillow."""
from PIL import Image,ImageDraw,ImageFont
from math import sin,cos,pi,exp,hypot
import random,os
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
for idx,(slug,label,accent) in enumerate([('barrow-deeps','BARROW DEEPS',(136,210,156)),('hyjal-summit','HYJAL SUMMIT',(178,220,145)),('onyxia-s-lair',"ONYXIA’S LAIR",(237,162,117)),('infusion','INFUSION',(136,220,146))]):
 rng=random.Random(1908+idx); im=Image.new('RGB',(1200,630)); p=im.load(); cx,cy=795,232
 for y in range(630):
  for x in range(1200):
   glow=exp(-((x-cx)**2+(y-cy)**2)/140000)*.21; noise=rng.random()*3
   p[x,y]=tuple(int(v+glow*a+noise) for v,a in zip((11,22,18),accent))
 d=ImageDraw.Draw(im);line=lambda pts,col,w=1:d.line(pts,fill=col,width=w)
 # Engraved celestial disk, stippled sky, distant contour lines.
 for i in range(135):
  x,y=rng.randrange(1200),rng.randrange(390);r=rng.choice([0,0,1]);d.ellipse((x-r,y-r,x+r,y+r),fill=(89,110,89))
 for r in (87,95,118):d.ellipse((cx-r,cy-r,cx+r,cy+r),outline=(73,99,76),width=1)
 for y in range(-82,83,3):
  half=(82**2-y*y)**.5;line([(cx-half,cy+y),(cx+half,cy+y)],tuple(int(a*.64) for a in accent))
 def terrain(points,base,stroke,depth):
  d.polygon(points+[(1260,650),(-60,650)],fill=base);line(points,stroke,2)
  for (x,y),(u,v) in zip(points,points[1:]):
   for k in range(int((u-x)/9)):
    f=rng.random(); xx=x+(u-x)*f; yy=y+(v-y)*f; n=rng.randrange(6,depth); line([(xx,yy+3),(xx-n*.51,yy+n*.59),(xx-n*.62,yy+n)],stroke)
 pts=[(x,305+38*sin(x/111)+rng.randrange(-28,29)) for x in range(-50,1270,34)];terrain(pts,(39,57,46),(75,91,69),35)
 if slug=='hyjal-summit':
  pts=[(-60,420),(91,376),(193,406),(325,340),(426,370),(535,283),(588,317),(725,148),(756,169),(833,99),(903,217),(928,202),(1062,350),(1210,320),(1260,330)];terrain(pts,(40,64,48),(143,161,121),120)
  for x,y,w,h in [(650,505,21,96),(1011,425,18,72),(1088,421,19,86),(1160,440,30,113)]:
   for j in range(4):d.polygon([(x,y-h+j*h*.14),(x-w*(j+1)/4,y-h*.63+j*h*.2),(x+w*(j+1)/4,y-h*.63+j*h*.2)],fill=(23,40,31))
 elif slug=='barrow-deeps':
  for x,y,w,h in [(530,444,97,144),(640,421,121,194),(766,401,128,216),(907,429,113,172),(1034,448,84,115)]:
   d.polygon([(x,y),(x+9,y-h+12),(x+w*.54,y-h),(x+w,y-h+16),(x+w-5,y)],fill=(41,59,47),outline=(114,142,111));d.ellipse((x+w*.24,y-h*.68,x+w*.76,y-h*.22),fill=(10,22,19));d.rectangle((x+w*.24,y-h*.45,x+w*.76,y),fill=(10,22,19));line([(x+w*.19,y-h*.16),(x+w*.17,y-h*.55),(x+w*.39,y-h*.72)],(116,153,119),2)
 elif slug=='onyxia-s-lair':
  terrain([(-50,420),(250,360),(415,410),(635,316),(705,338),(791,227),(828,252),(874,214),(1020,362),(1180,320),(1250,339)],(61,49,42),(146,105,79),85)
  for j in range(6):
   x=860+j*11; pts=[(x,265),(x+13,314),(x-48,339),(x-31,367),(x-104,398),(x-92,417),(x-184,444)];line(pts,(181-j*10,112-j*6,77-j*6),2)
 else:
  for x,y,w,h in [(578,411,49,96),(684,423,64,151),(764,421,90,216),(889,423,59,139),(1005,421,37,87)]:
   d.polygon([(x,y),(x-w*.14,y-h*.64),(x+w*.35,y-h),(x+w*.91,y-h*.73),(x+w,y)],fill=(53,80,59),outline=(128,167,123));line([(x+w*.35,y-h+3),(x+w*.30,y-h*.54),(x+w*.71,y-4)],(124,155,119),2)
 for j in range(3):
  pts=[(x,430+j*42+26*sin(x/111+j)+rng.randrange(-17,18)) for x in range(-60,1270,27)];terrain(pts,(26-j*5,42-j*6,32-j*4),(67-j*10,84-j*11,62-j*7),22)
 font=lambda name,s:ImageFont.truetype('/usr/share/fonts/truetype/liberation/'+name,s)
 d.text((53,48),'I N F U S I O N    /    F I E L D   A T L A S',font=font('LiberationSans-Regular.ttf',17),fill=(177,193,170));line([(56,535),(126,535)],accent,3);d.text((53,545),label,font=font('LiberationSerif-Regular.ttf',45),fill=(226,235,217));d.text((1060,563),'PL. 0'+str(idx+1),font=font('LiberationMono-Regular.ttf',17),fill=(148,161,142)); im.save(ROOT/'assets'/(slug+'.png'),optimize=True)
