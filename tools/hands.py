# Builds the single-line hand drawings for the reverse mockup's opening frame strip.
# Hands are modelled as a palm + finger/thumb capsules (shapely), unioned, and the outline
# (plus the separation lines of the nearest finger and the thumb) is exported as SVG path data.
import json, math, sys
from shapely.geometry import LineString, Polygon, Point
from shapely.ops import unary_union
from shapely import affinity

def chain(base, ang0, lens, flex, r0, r1):
    pts=[base]; a=ang0; x,y=base
    n=len(lens)
    for i,(L,f) in enumerate(zip(lens,flex)):
        a+=f
        x+=L*math.cos(math.radians(a)); y+=L*math.sin(math.radians(a)); pts.append((x,y))
    segs=[]
    for i in range(n):
        r=r0+(r1-r0)*(i/(max(1,n-1)))
        segs.append(LineString([pts[i],pts[i+1]]).buffer(r, resolution=24))
    return unary_union(segs), pts

def ik2(base, target, l1, l2, bend=1):
    dx,dy=target[0]-base[0],target[1]-base[1]; d=min(math.hypot(dx,dy), l1+l2-0.01)
    a=math.atan2(dy,dx); c=(l1*l1+d*d-l2*l2)/(2*l1*d); c=max(-1,min(1,c))
    a1=a-bend*math.acos(c)
    j=(base[0]+l1*math.cos(a1), base[1]+l1*math.sin(a1))
    a2=math.atan2(target[1]-j[1], target[0]-j[0])
    return math.degrees(a1), math.degrees(a2)

def hand(pose):
    # lateral view from the thumb side; wrist at origin, fingers toward +x, back of hand toward -y
    palm=Polygon([(-90,-21),(-40,-22),(0,-24),(50,-27),(86,-23),(99,-10),(99,6),(88,17),(60,22),(25,24),(0,21),(-40,19),(-90,18)]).buffer(5, resolution=24)
    F={}
    # finger defs: knuckle base, lengths, radii
    defs={'index':((92,-9),(46,27,22),11.0,8.6),'middle':((95,-5),(51,31,24),11.4,8.8),'ring':((92,0),(47,29,22),10.8,8.4),'pinky':((86,6),(37,23,19),9.6,7.6)}
    for name,(b,lens,r0,r1) in defs.items():
        fl=pose['fingers'].get(name, pose['fingers'].get('rest'))
        F[name]=chain(b, pose.get('fan',{}).get(name,0), lens, fl, r0, r1)
    # thumb
    cmc=(14,10); mcpAng=pose['thumb_mc']; mcL=44
    mcp=(cmc[0]+mcL*math.cos(math.radians(mcpAng)), cmc[1]+mcL*math.sin(math.radians(mcpAng)))
    if 'thumb_target' in pose:
        tgt=pose['thumb_target'](F)
        a1,a2=ik2(mcp,tgt,32,26,pose.get('thumb_bend',1))
        tl=[mcL,32,26]; fl=[mcpAng, a1-mcpAng, a2-a1]
    else:
        tl=[mcL,32,26]; fl=[mcpAng]+pose['thumb_flex']
    th,tpts=chain(cmc,0,tl,fl,13.5,10)
    thenar=Polygon([(cmc[0]-14,cmc[1]-14),tpts[1],(tpts[1][0]+6,tpts[1][1]-10),(60,0),(20,-6)]).buffer(10,resolution=24)
    knuckles=[Point(F[k][1][0]).buffer(defs[k][2]+1.5) for k in F]
    parts=[palm,th,thenar]+[F[k][0] for k in F]+knuckles
    U=unary_union(parts).buffer(1.5,resolution=16).buffer(-1.5,resolution=16)
    outline=U.exterior.difference(Polygon([(-200,-100),(-60,-100),(-60,100),(-200,100)]))
    # detail lines: index finger and thumb outlines where they sit inside the silhouette
    inner=[]
    shrink=U.buffer(-1.2)
    for g,cut in ((F['index'][0], Point(F['index'][1][0]).buffer(15)), (th.difference(F['index'][0]), Point(tpts[0]).buffer(30).union(Point(tpts[1]).buffer(8)))):
        b=g.exterior.intersection(shrink).difference(cut)
        geoms=getattr(b,'geoms',[b])
        for ln in geoms:
            if ln.length>14: inner.append(ln)
    return outline, inner, F, tpts

def chaikin(cs, it=2):
    for _ in range(it):
        out=[cs[0]]
        for (x0,y0),(x1,y1) in zip(cs[:-1],cs[1:]):
            out+= [(0.75*x0+0.25*x1,0.75*y0+0.25*y1),(0.25*x0+0.75*x1,0.25*y0+0.75*y1)]
        out.append(cs[-1]); cs=out
    return cs

def to_d(geom, ox=0, oy=0):
    cs=chaikin(list(geom.coords))
    return 'M'+' L'.join('%.1f,%.1f'%(x+ox,y+oy) for x,y in cs)

def place(geom, rot=0, s=1, fx=False, tx=0, ty=0):
    g=geom
    if fx: g=affinity.scale(g,-1,1,origin=(0,0))
    g=affinity.scale(g,s,s,origin=(0,0))
    g=affinity.rotate(g,rot,origin=(0,0))
    return affinity.translate(g,tx,ty)

def export(pose, rot, s, fx, tx, ty, cut=None, simplify=0.35):
    out,inner,F,tp=hand(pose)
    geos=[out]+inner
    res=[]
    for g in geos:
        g=place(g,rot,s,fx,tx,ty)
        if cut is not None:
            g=g.intersection(cut)
        g=g.simplify(simplify)
        for gg in getattr(g,'geoms',[g]):
            if gg.length>4: res.append(to_d(gg))
    return res

POSES={
 'pinch': {'fingers':{'index':(28,42,22),'middle':(58,88,40),'ring':(62,92,40),'pinky':(64,92,40)},
           'thumb_mc':52, 'thumb_target': lambda F: (F['index'][1][-1][0]-3, F['index'][1][-1][1]+9)},
 'flat':  {'fingers':{'index':(8,12,8),'middle':(8,12,8),'ring':(9,13,8),'pinky':(10,14,8)},
           'thumb_mc':38, 'thumb_flex':[-26,-8]},
 'grip':  {'fingers':{'index':(55,80,45),'middle':(60,85,45),'ring':(62,88,45),'pinky':(64,90,45)},
           'thumb_mc':40, 'thumb_flex':[-10,10]},
}
if __name__=='__main__':
    cfg=json.loads(sys.argv[1])
    for k,v in cfg.items():
        if 'over' in v: POSES[v['pose']].update({kk:(tuple(vv) if isinstance(vv,list) else vv) for kk,vv in v['over'].items() if kk!='fingers'}); 
        if 'over' in v and 'fingers' in v['over']: POSES[v['pose']]['fingers']={a:tuple(b) for a,b in v['over']['fingers'].items()}
    print(json.dumps({k:export(POSES[v['pose']],v.get('rot',0),v.get('s',1),v.get('fx',False),v.get('tx',0),v.get('ty',0)) for k,v in cfg.items()}))
