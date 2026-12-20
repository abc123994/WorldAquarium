"""A1 littoral mesh. Hard surfaces use the same swept groups as river_field.cpp."""
import math
from math import sin,cos,pi
import random
import numpy as np

def underwater():
    rng=random.Random(101)
    u=rng.uniform
    points,triangles=[],[]
    def join(start,n,closed=False):
        for i in range(n-int(not closed)):
            a=start+i
            b=start+(i+1)%n
            triangles.extend([a,b,a+n,b,b+n,a+n])
    def tube(path,tint,group=5,n=7,flat=1.):
        # Generalised cylinders with a transported frame. Elliptical fins flare
        # against trunks; bark grain runs along each branch rather than across it.
        coords=np.array([p[:3] for p in path])
        tangents=np.gradient(coords,axis=0)
        tangents/=np.linalg.norm(tangents,axis=1)[:,None]
        axis=np.array([0.,0.,1.]) if abs(tangents[0,2])<.8 else np.array([1.,0.,0.])
        tint=np.array(tint)
        striae=[u(.58,1.18) for i in range(n)]
        for j,(center,direction) in enumerate(zip(coords,tangents)):
            axis=axis-direction*np.dot(direction,axis)
            axis/=np.linalg.norm(axis)
            across=np.cross(direction,axis)
            for k in range(n):
                a=2*pi*k/n
                normal=cos(a)*axis+sin(a)*across
                r=path[j][3]*(.94+.1*cos(3*a+j*.53))
                p=center+r*(cos(a)*axis+sin(a)*across*flat)
                c=tint*striae[k]*(.55+.45*min(1,max(0,p[2])))
                points.append([*p,*normal,*c,group])
            if j: join(len(points)-2*n,n,True)
    def blade(x,y,z,angle,L,rise,width,bend,tint,group):
        # Ridged central vein, curled margin and a twisted, pointed tip.
        dx,dy=cos(angle),sin(angle)
        phase=u(0,2*pi)
        for i in range(11):
            t=i*.1
            radius=width*(.016+sin(t*pi)**.76)
            roll=.69*sin(t*4+phase)
            along=L*t
            twist=bend*sin(t*3.2)
            for k in (-1,0,1):
                off=twist+k*radius*cos(roll)
                lift=rise*(1.48*t-.48*t*t)+abs(k)*radius*.28+k*radius*sin(roll)
                if group==7: lift+=.18*L*sin(5*t+phase)+.08*L*t**7
                color=[a*(1.18 if k==0 else (.65+.18*k))*(.63+.38*t) for a in tint]
                points.append([x+dx*along-dy*off,y+dy*along+dx*off,z+lift,
                               -dx*rise+.3*k*dy,-dy*rise-.3*k*dx,z if group==6 else L,*color,group])
            if i: join(len(points)-6,3)

    for x,y,w,lean in [(-6.4,2.7,.53,-1.8),(-4.75,5,.31,1.25),(-8.9,.6,.61,1.3),
                        (-9.5,7,.5,2.1),(-3.6,8.1,.26,-1.2),(-7.8,9,.25,-2.2),
                        (8.6,8.4,.33,1.6),(6.8,10,.28,1.1),(5.9,10.5,.18,-1.9)]:
        def trunk(t):
            return x+lean*t+.24*sin(7*t+y),y+.46*sin(6*t+x),10*t-.26
        tube([(*trunk(i/24),w*(1.47-.86*(i/24)**.42)) for i in range(25)],(.15,.077,.033),n=12)
        for j in range(7):
            angle=u(-pi,pi)
            L=u(1,2.8)
            h=u(.22,.59)
            path=[]
            for i in range(14):
                t=i/13
                a,b,z=trunk(t*h)
                path.append((a+cos(angle)*L*(1-t)**2,b+sin(angle)*L*(1-t)**2,
                             z,w*(.25+.82*sin(pi*t)**.64)))
            tube(path,(.134,.067,.027),n=9,flat=.44)
        if x>0: continue
        # Hanging woody fingers and smaller forks grow down from the bank.
        for j in range(10):
            a,b,c=trunk(.85)
            dx,dy=u(-1.65,1.68),u(-1.9,.64)
            L=u(1.91,6.6)
            r=u(.041,.146)
            path=[]
            for i in range(19):
                t=i/18
                path.append((a+dx*(1-(1-t)**4)+.104*sin(t*10+j),
                             b+dy*t+.14*sin(t*8),c-L*t,r*(1.02-t)**.79))
            tube(path,(.172,.09,.034))
            for k in (5,10,14):
                a,b,c,r0=path[k]
                d,e=u(-.64,.64),u(.4,1.6)
                tube([(a+d*i/8+.036*sin(i),b+.04*i,c-e*i/8,r0*.4*(1.02-i/8))
                      for i in range(9)],(.168,.092,.041),n=5)

    # A sculpted right-hand shelf. The upper sill is exactly level at h=.20;
    # the eroded front drops down into the cutaway, exposing the rhizome zone.
    def terrace(x,y):
        edge=3.63+.68*sin(y*1.33)+.45*sin(y*3.3)
        ramp=min(1,max(0,(x-edge)/3.55))*min(1,max(0,(y-1.47-1.07*sin(x*2))/5.3))
        ramp=ramp*ramp*(3-2*ramp)
        return -.067+7.785*ramp+.87*ramp*(1-ramp)*(sin(x*8+y)+sin(y*9+x*2)+1.24*cos(x*4-y*3))
    for i in range(81):
        x=3+i*.111
        for j in range(86):
            y=-.44+j*.149
            z=terrace(x,y)
            normal=np.array([z-terrace(x+.04,y),z-terrace(x,y+.04),.04])
            normal/=np.linalg.norm(normal)
            points.append([x,y,z,*normal,.268,.128,.046,0])
        if i: join(len(points)-172,86)
    for x,y,height,n in [(-6,-1,1.52,28),(-3.2,2,1.31,22),(-4.7,5,1.94,28),
                         (3.86,.48,1.9,53),(5.4,3.5,2.94,74),(7.72,1.91,1.32,37),
                         (6.52,4.9,2.51,58),(8.1,5.6,2.32,52),(5.2,-2,1.18,29)]:
        for j in range(n):
            a,b=rng.gauss(x,.39),rng.gauss(y,.37)
            z=terrace(a,b) if x>0 else -.06
            angle=u(-pi,pi)
            if j%3==0 and z<.29:
                # Persistent exposed rootstock with tapering, curled tips.
                L=u(.31,1)
                tube([(a+cos(angle)*L*i/8,b+sin(angle)*L*i/8,
                       z+.036+.085*sin(i*.7)+.024*i/8,.046*(1-.91*i/8))
                      for i in range(9)],(.302,.157,.052),group=0,n=5)
            blade(a,b,z,angle,u(.32,1.27),height*u(.35,1.08),u(.038,.144),
                  u(-.16,.16),(u(.08,.16),u(.184,.303),u(.018,.059)),6)
    for i in range(530):
        x,y=u(-9.7,9.7),u(-4.7,8.4)
        if abs(x)<2.76 and rng.random()<.76: continue
        z=(terrace(x,y) if x>3 else -.084)+u(.052,.273)
        if z>.54: continue
        L=u(.145,.68)
        blade(x,y,z,u(-pi,pi),L,u(-.082,.087),L*u(.118,.274),.035,
              (u(.18,.49),u(.067,.187),.026),7)
    # Braids emerge from and re-enter the eroded wall.
    for j in range(63):
        a,b=u(4.8,10),u(2.3,7.5)
        L=u(.48,2.65)
        path=[]
        for i in range(18):
            t=i/17
            x=a-.36*t+.116*sin(8*t+j)
            y=b-L*t
            path.append((x,y-.096*sin(pi*t),terrace(x,y)+.165*sin(pi*t)-.028,.035*(1.08-t)))
        tube(path,(.29,.134,.038),group=0,n=6)
    # Splintered tip at the retained alluvial wood's fracture, and fine fibres.
    for i in range(62):
        a=u(-pi,pi)
        b,c=1+.231*cos(a),2.31+.283*sin(a)
        L=u(.26,1.53)
        r=u(.007,.053)
        tube([(-1.98+L*t,b+.06*t*cos(2*a),c+.36*L*t+.034*sin(t*6+a),r*(1.01-t))
              for t in np.linspace(0,1,9)],(.35,.161,.054),group=0,n=5)
    # One tiny triangle per suspended particle. Unit normals carry a deterministic
    # phase and a density threshold; the shader advects and filters whole triangles.
    for group,n in ((8,2700),(9,1400)):
        for _ in range(n):
            pos = [u(-8,8),u(-4,5),u(.34,7.8)]
            if group==9:
                pos = [rng.gauss(4.2,1.5),u(-2,3),rng.gauss(4.5,1)]
            phase = [u(0,6.28),u(0,1),u(0,1)]
            radius = u(.003,.014) if group==8 else u(.006,.017)
            base = len(points)
            for x,z in [(-1,-.65),(1,-.3),(0,1)]:
                points.append([pos[0]+x*radius,pos[1],pos[2]+z*radius,*phase,.58,.43,.15,group])
            triangles.extend([base,base+1,base+2])
    return np.asarray(points),np.asarray(triangles)
