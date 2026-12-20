"""A1 photo-calibrated fish. Work in standard lengths, then pack in total lengths.
Cross sections below describe profile curves, NOT biological measurements.
No ontogenetic data is inferred: smaller stages use a scaled exemplar.
"""
from math import sin, cos, pi, sqrt, exp
import numpy as np

SPECIES = 'PN CM TA CH SF RM MA MF AO HM OB'.split()
# Half breadth; head end, mouth corner (x, vertical offset), iris radius;
# dorsal & ventral silhouettes at the stations X (fractions of maximum depth).
X = [0,.04,.12,.23,.36,.49,.62,.75,.86,.94,1]
PROFILE = {
'PN': (.095,.257,(.061,.008),.035,
 [ .04,.15,.30,.47,.56,.54,.45,.33,.25,.20,.20],
 [-.05,-.15,-.27,-.38,-.44,-.44,-.37,-.26,-.18,-.15,-.16]),
'CM': (.147,.287,(.044,-.021),.025,
 [.06,.18,.29,.43,.51,.55,.51,.39,.25,.174,.18],
 [-.06,-.19,-.31,-.43,-.48,-.45,-.39,-.28,-.17,-.14,-.15]),
'TA': (.063,.25,(.106,-.063),.038,
 [.024,.09,.15,.19,.21,.23,.23,.20,.13,.10,.11],
 [-.06,-.27,-.49,-.73,-.79,-.69,-.55,-.37,-.23,-.18,-.2]),
'CH': (.069,.31,(.062,-.01),.056,
 [.032,.13,.26,.39,.48,.51,.47,.34,.19,.14,.15],
 [-.04,-.15,-.3,-.43,-.51,-.48,-.36,-.24,-.15,-.12,-.13]),
'SF': (.082,.237,(.045,-.015),.032,
 [.05,.17,.31,.43,.5,.51,.46,.34,.24,.19,.21],
 [-.05,-.18,-.33,-.45,-.5,-.45,-.37,-.29,-.22,-.19,-.21]),
'RM': (.067,.201,(.044,-.013),.026,
 [.07,.22,.36,.45,.49,.48,.42,.32,.26,.22,.24],
 [-.08,-.24,-.4,-.49,-.51,-.47,-.38,-.30,-.24,-.21,-.23]),
'MA': (.083,.242,(.06,-.027),.043,
 [.04,.11,.21,.32,.41,.444,.399,.29,.16,.095,.104],
 [-.04,-.18,-.33,-.48,-.565,-.55,-.46,-.30,-.143,-.104,-.11]),
'MF': (.088,.31,(.061,-.014),.049,
 [.028,.105,.21,.36,.46,.525,.54,.5,.39,.30,.29],
 [-.035,-.12,-.24,-.398,-.51,-.47,-.38,-.23,-.094,-.022,-.018]),
'AO': (.142,.342,(.174,-.058),.039,
 [.053,.18,.326,.45,.52,.538,.50,.402,.26,.186,.205],
 [-.065,-.21,-.36,-.43,-.467,-.451,-.388,-.31,-.225,-.189,-.207]),
'HM': (.113,.31,(.194,-.05),.022,
 [.055,.149,.278,.4,.49,.535,.47,.365,.31,.29,.3],
 [-.081,-.241,-.348,-.435,-.514,-.471,-.401,-.32,-.29,-.262,-.27]),
'OB': (.059,.173,(.136,-.09),.027,
 [.013,.038,.078,.116,.136,.151,.158,.127,.066,-.006,-.10],
 [-.086,-.372,-.674,-.829,-.864,-.832,-.739,-.592,-.457,-.392,-.353])}

# (dorsal base end, sweep, height), same for anal; adipose height;
# caudal length, half span, center incursion, pectoral reach, pelvic reach.
FINS = {
 'PN': ((.61,.066,.198),(.915,.07,.092),.051,.254,.211,.156,.204,.152),
 'CM': ((.675,.092,.225),(.93,.062,.129),.077,.259,.252,.109,.189,.154),
 'TA': ((.77,.068,.135),(.94,.064,.069),.029,.25,.183,.142,.421,.122),
 'CH': ((.624,.076,.184),(.922,.102,.118),.034,.26,.201,.138,.24,.116),
 'SF': ((.602,.081,.162),(.93,.079,.086),.043,.239,.184,.129,.173,.144),
 'RM': ((.58,.078,.131),(.917,.061,.079),.032,.213,.162,.107,.159,.146),
 'MA': ((.69,.108,.211),(.946,.096,.143),.058,.25,.241,.147,.19,.143),
 'MF': ((.925,.13,.219),(.946,.122,.206),0,.234,.184,0,.226,.361),
 'AO': ((.917,.093,.16),(.929,.109,.139),0,.244,.189,0,.206,.143),
 'HM': ((.689,.087,.122),(.91,.081,.087),0,.213,.141,0,.153,.121),
 'OB': ((.991,.073,.069),(.995,.058,.066),0,.09,.079,0,.293,.112)}

# Linear albedos, from dorsal to flank to belly to unpigmented fin membrane.
PAINT = {
 'PN': ((.085,.116,.118),(.53,.565,.54),(.8,.773,.635),(.253,.242,.192)),
 'CM': ((.077,.094,.066),(.255,.295,.244),(.035,.035,.04),(.065,.071,.058)),
 'TA': ((.043,.085,.09),(.51,.645,.65),(.868,.836,.711),(.32,.333,.274)),
 'CH': ((.075,.143,.145),(.534,.654,.658),(.811,.795,.73),(.332,.327,.228)),
 'SF': ((.16,.193,.114),(.663,.643,.401),(.84,.767,.581),(.318,.247,.104)),
 'RM': ((.038,.062,.049),(.213,.276,.208),(.532,.505,.326),(.127,.143,.077)),
 'MA': ((.231,.238,.152),(.693,.675,.554),(.86,.807,.659),(.45,.373,.202)),
 'MF': ((.121,.128,.056),(.538,.515,.261),(.744,.671,.41),(.355,.308,.116)),
 'AO': ((.031,.028,.022),(.092,.071,.05),(.207,.128,.079),(.092,.071,.052)),
 'HM': ((.062,.054,.034),(.243,.208,.133),(.532,.451,.322),(.237,.19,.117)),
 'OB': ((.132,.168,.153),(.529,.606,.555),(.726,.727,.641),(.359,.322,.27))}

def smooth(x):
    t = min(1.,max(0.,x))
    return t*t*(3-2*t)

def spline(values):
    # Cubic Hermite with slope limiting at profile extrema
    d = np.diff(values)/np.diff(X)
    m = [d[0]]+[2*a*b/(a+b) if a*b>0 else 0 for a,b in zip(d,d[1:])]+[d[-1]]
    def at(x):
        i=next((i for i,b in enumerate(X[1:]) if x<=b),len(X)-2)
        w=X[i+1]-X[i]
        t=min(1,max(0,(x-X[i])/w))
        return (values[i]*(1-smooth(t))+values[i+1]*smooth(t)
                +w*t*(1-t)*(m[i]*(1-t)-m[i+1]*t))
    return at

def fish(code,reference,offset):
    width,gill,mouth,eye_radius,hi,lo = PROFILE[code]
    dorsal,anal,fat,length,span,fork,pec,vent = FINS[code]
    back,silver,belly,fin = np.array(PAINT[code])
    gill=reference['gill'][0]
    dorsal=(reference['dorsal_end'][0],*dorsal[1:])
    anal=(reference['anal_end'][0],*anal[1:])
    photo_length=reference['tail_tip'][0]-1
    fork*=photo_length/length
    length=photo_length
    h = float(reference['height'])
    ex,ez = reference['eye']
    dx,dz = reference['dorsal']
    ax,az = reference['anal']
    if not (.08<h<1 and 0<ex<.36 and .19<dx<.94 and .32<ax<.98):
        raise ValueError((code,'check side plate landmarks',reference))
    top,base=spline(hi),spline(lo)
    stations=np.linspace(0,1,81)
    scale=h/max(top(x)-base(x) for x in stations)
    # Fit the spine to both fin insertions. Suppress a sharp kink if close together.
    dfix=dz-top(dx)*scale
    afix=az-base(ax)*scale
    def section(x):
        f=smooth(x/min(dx,.32))
        blend=smooth(.5+(x-(dx+ax)*.5)/max(.31,ax-dx))
        shift=f*(dfix*(1-blend)+afix*blend)
        lift=reference['base'][1]-(top(1)+base(1))*scale*.5-afix
        shift+=lift*smooth((x-max(dx,ax))/(1-max(dx,ax)))
        return top(x)*scale+shift,base(x)*scale+shift
    def breadth(x):
        front=.12 if code not in ('AO','CM','HM') else .22
        rise=front+(1-front)*sqrt(smooth(x/(.215 if code=='HM' else .33)))
        taper=1-.81*smooth((x-.34)/.67)
        return width*rise*taper
    def side(x,z):
        a,b=section(x)
        t=max(-1,min(1,(2*z-a-b)/(a-b)))
        return breadth(x)*sqrt(1-t*t)*(1+min(0,t)*(.74 if code=='TA' else .09))
    def skin(x,z,t):
        c=silver+(back-silver)*smooth(max(0,t)**.76)+(belly-silver)*smooth(-t)
        line=sum(section(x))*.5
        y=z-line
        if code=='CM':
            border=.051-.38*(.42-x)+.12*sin(24*x)+.083*sin(59*x+6*t)
            c=c*(1-.82*smooth((border-t)/.27))
        elif code=='SF':
            for k in (.30,.467,.626,.771):
                c=c*(1-.932*smooth((.048-abs(x-k+.086*y+.006*sin(47*y+k*12)))/.019))

        elif code=='CH':
            if ((x-.349+.2*y)/.036)**2+((y-.027)/.075)**2<1: c*=.109
            if x>.31: c*=1-.49*exp(-(y/.011)**2)

        elif code=='MF':
            band=ez+(x-ex)*(.38 if x<ex else .52)
            c*=1-.897*smooth((.067-abs(z-band))/.027)
            if x>.32: c*=.92+.08*cos(52*x-7*y)

        elif code=='AO':
            mott=sin(23*x+4*sin(y*15))+sin(y*55-11*x)+.57*sin(63*x+32*y)
            c+=np.array([.266,.093,.026])*smooth((mott-1.04)*2)*smooth((x-.18)*7)
            c*=.86+.135*sin(57*x+3*sin(z*41)+cos(z*83))
            c+=np.array([.284,.073,.022])*smooth(-t)*smooth((mott-.17)*1.48)
        elif code=='HM' and x>gill:
            d=abs(y+.011*sin(47*x))
            c*=1-.811*smooth((cos(45*x-47*d)+.46*sin(112*x+84*y)+1.1-31*d)*2)
            c*=.84+.16*sin(81*x+sin(z*93)*2)
        elif code=='TA' and x>gill:
            c*=.89+.11*cos(154*y)
        elif code=='RM':
            c*=.74+.26*smooth(-t*6+.24)
        elif code=='MA':
            c+=np.array([.17,.076,.006])*exp(-((y-.09)*10)**2)
        elif code=='OB' and x>gill:
            row=round(y/.034)
            tile=(x/.058+.5*row)%1
            c*=.63+.62*tile-.51*smooth((tile+((y/.034-row)**2)-.82)*8)
        if code=='PN':
            c*=.85+.11*sin(y*185+sin(193*x))
        if x<gill:
            c*=.85+.15*cos((x-gill)*44+4*t)
        return c

    vertices,ix,marks=[],[],{}
    def dot(p,n,c,group=3):
        vertices.append([*p,*n,*c,group])
        return len(vertices)-1
    def connect(a,b,wrap=False):
        for i in range(len(a)-int(not wrap)):
            j=(i+1)%len(a)
            ix.extend((a[i],b[i],a[j],a[j],b[i],b[j]))
    # Main loft with a real keel on TA and flat frontal mouth cap.
    rings=[]
    for x in stations:
        high,low=section(x)
        ring=[]
        for k in range(40):
            angle=k*pi/20
            t=sin(angle)
            z=.5*(high+low+t*(high-low))
            y=side(x,z)*(1 if cos(angle)>0 else -1)
            ring.append(dot((x,y,z),(0,0,0),skin(x,z,t),4 if x>gill and code!='OB' else 3))
        if rings: connect(rings[-1],ring,True)
        rings.append(ring)
    for key,ring,x in [('snout',rings[0],0),('peduncle',rings[-1],1)]:
        center=dot((x,0,0 if not x else sum(section(x))*.5),(1 if x else -1,0,0),silver*.58)
        marks[key]=center
        for i in range(40): ix.extend([ring[i],ring[(i+1)%40],center])
    # Side eyes are concentric domes, the pupil pole on the measured axis.
    for s in (-1,1):
        r=min(eye_radius,.81*min(section(ex)[0]-ez,ez-section(ex)[1]))
        if r<.009: raise ValueError((code,'eye outside head',ex,ez,section(ex)))
        dark=np.array([.007,.009,.011])
        iris=np.array([.72,.493,.173]) if code not in ('CH','TA','OB','PN') else np.array([.67,.683,.6])
        pole=dot((ex,s*(side(ex,ez)+r*.5),ez),(0,s,0),dark)
        if s<0: marks['eye']=pole
        prev=[]
        for radius,color in [(.46,dark),(.53,dark),(.59,iris),(.83,iris),(.92,dark),(1.03,silver*.55)]:
            row=[]
            for k in range(24):
                a=k*pi/12
                x,z=ex+r*radius*cos(a),ez+r*radius*sin(a)
                col=color*(.81+.19*sin(a))
                if k==8 and radius==.46: col=np.ones(3)*1.8
                row.append(dot((x,s*(side(x,z)+r*(.508-.45*radius**2)),z),
                               (.65*radius*cos(a),s,.65*radius*sin(a)),col))
            if prev: connect(prev,row,True)
            else:
                for i in range(24): ix.extend((pole,row[i],row[(i+1)%24]))
            prev=row
        # Gill cover relief and paired upper/lower lip ridges.
        for part in ('operculum','jaw'):
            for i in range(19):
                t=i/18
                row=[]
                for k in range(4):
                    if part=='operculum':
                        x=gill-.065*(2*t-1)**2+(k-1.5)*.006
                        a,b=section(x)
                        z=b+(a-b)*(.094+.77*t)
                        c=silver*(.72,1.02,.17,.68)[k]
                    else:
                        x=mouth[0]*t
                        thick=.012 if code in ('PN','CM','AO','HM','OB') else .0065
                        z=mouth[1]*t**.75+thick*(k-1.5)*(.89-.7*t)
                        if code in ('HM','OB'): z-=.013*sin(pi*t)
                        if code=='PN': z+=.012*sin(pi*t)
                        c=(silver*.62+np.array([.144,.054,.034]))*(1.13,.08,.08,.94)[k]
                    y=side(x,z)+(.0025 if k in (0,3) else .0041)
                    row.append(dot((x,s*y,z),(0,s,(k-1.5)*.41),c))
                if i: connect(prev,row)
                prev=row
        # Opercular iridescence or caudal marks on a continuous surface patch.
        # Higher circumferential resolution than the underlying body sections.
        cx,rw,rh,cy={
            'AO':(.939,.047,.046,.034), 'MF':(.952,.044,.047,.016),
            'SF':(.95,.029,.03,.003), 'CH':(.95,.05,.03,.002)
        }.get(code,(gill-.058,.032,.019,-.029))
        cz=sum(section(cx))*.5+cy
        for j in range(6):
            row=[]
            radius=(.014,.49,.68,.74,.93,1)[j]
            for k in range(24):
                angle=k*pi/12
                x=cx+rw*radius*cos(angle)
                z=cz+rh*radius*sin(angle)
                c=skin(x,z,(z-cz)*2/h)
                if code in ('AO','MF','SF','CH'):
                    c*=.047 if j<5 else .31
                    if code=='AO' and j>=3: c=np.array([.785,.225,.036])*(1 if j<5 else .57)
                else:
                    c*=.96+.17*sin(angle)*radius
                row.append(dot((x,s*(side(x,z)+.002),z),(0,s,.29*sin(angle)),c))
            if j: connect(prev,row,True)
            prev=row
        # Turn the upper and lower lip over the snout cap. Sharply protruding
        # PN lip pads frame the oral disk; OB has an extended lower jaw.
        for i in range(21):
            a=i*pi/20
            row=[]
            for j in range(7):
                b=j*pi/3
                pad=.009 if code=='PN' else (.006 if code in ('CM','AO','HM') else .003)
                x=pad*(1.19-cos(b)-.17*sin(a))
                y=s*(breadth(0)*.92+pad*sin(b))*sin(a)
                z=(pad*sin(b)+.026*h)*cos(a)
                if code=='OB': x+=.003*(1+cos(a))
                lip=back*.42+silver*.45+np.array([.067,.018,.004])
                row.append(dot((x,y,z),(-cos(b),s*sin(a)*sin(b),cos(a)*sin(b)),lip*(.83+.44*sin(b))))
            if i: connect(prev,row)
            prev=row
    # Each membrane spans a curved fan of raised paired rays. The same 32
    # longitudinal sectors cover either an adipose fin, extra soft rays, or barbels.
    def fan(count,layers,point,tag='',s=1):
        for i in range(count+1):
            row=[]
            for j in range(layers+1):
                u,v=i/count,j/layers
                x,y,z=point(u,v)
                ridge=(i%2==0)
                c=fin*(1.24 if ridge else .76)*(.69+.51*v)
                if code=='MF' and tag=='pelvic' and i<2: c*=1.96
                if code=='AO': c*=.66
                if code=='PN' and tag=='tail' and sin(97*x+2*sin(z*62)+.48*sin(z*100))>.26 and i%3:
                    c*=.151
                if code=='HM' and cos(v*37+1.1*sin(24*u))>.06 and i%3:
                    c*=.21
                if code=='MF' and tag=='dorsal' and abs(z-ez-.52*(x-ex))<.053: c*=.106
                if code=='AO' and tag!='tail': c*=.63+.37*cos(u*26+sin(17*v))
                if tag=='fat' and code!='CM': c=fin*.9
                row.append(dot((x,y+s*(.0013*ridge*v),z),(.07,s,.27 if ridge else -.27),c))
            if i: connect(prev,row)
            elif tag in ('anal','dorsal'): marks[tag]=row[0]
            prev=row
    def caudal(u,v):
        t=2*u-1
        if fork:
            reach=length-fork*(1-abs(t)**1.28)-.011*smooth((abs(t)-.94)/.06)
            if abs(t)>.9: reach+=.005*sin((1-abs(t))*28.)
            if code=='CM': reach=length-fork*(1-abs(t)**1.1)-.061*smooth((abs(t)-.73)/.27)
            edge=span*t*(1.18-.18*t*t)
        elif code=='MF':
            reach=length*(1-.29*t*t)
            edge=span*t
        else:
            reach=length*(.065+.935*sqrt(1-.995*t*t))
            edge=span*t
        a,b=section(1)
        return .988+(reach+.012)*v, .006*sin(4*u)*v, (a+b)/2+t*(a-b)*.43*(1-v)+edge*v
    fan(48,12,caudal,'tail')
    for key,start,(end,sweep,rise),sign in [('dorsal',dx,dorsal,1),('anal',ax,anal,-1)]:
        end=min(.998,max(end,start+.052))
        def median(u,v):
            x=start+u*(end-start)
            z=section(x)[0 if sign>0 else 1]
            if code in ('AO','MF','OB'):
                peak=.85 if code=='MF' else .72
                bulge=exp(-((u-peak)/(.153 if code=='MF' else .225))**2)
                height=rise*(.42+.58*bulge)*(.62+.38*smooth(u*8))*(1-.69*smooth((u-.88)*8))
                reach=sweep*(.29+.95*u)
                if code=='MF':
                    spike=max(0,1-abs(u-.855)*4.5)
                    reach+=.219*spike
                    height+=.087*spike
                    reach*=1-.45*smooth((u-.86)/.14)
                if code=='AO': reach+=.035*bulge
            else:
                height=rise*(.72+.28*smooth(u*6))*(1-.856*smooth((u-.113)*1.38))
                if code in ('MA','CH') and sign<0:
                    height=rise*(.34+.61*(1-u)**3+.17*sin(pi*u))
                reach=sweep*(.94-.71*u+.37*sin(pi*u))
            return x+v*reach, .004*sin(4*u)*v, z+sign*(height*v-.004*(1-v))
        fan(48 if code in ('AO','MF','HM') else 32,6,median,key)
    if fat:
        start=max(dorsal[0]+.04,.813 if code=='CM' else .849)
        def adipose(u,v):
            x=start+.081*u
            return x+.049*v,0,section(x)[0]-.003+fat*v*(.25+.75*sin(pi*u)**.67)
        fan(32,6,adipose,'fat')
    if code=='OB':
        for s in (-1,1):
            def barbel(u,v):
                radius=.0046*(1-.86*u)
                return (.001-.094*u,s*(.006+.021*u)+radius*cos(v*2*pi),
                        -.003+(.033+s*.014)*u+.012*u*u+radius*sin(v*2*pi))
            fan(16,6,barbel,'chin',s)
    for s in (-1,1):
        for pectoral in (True,False):
            def paired(u,v):
                root=gill+.017 if pectoral else (.329 if code in ('MF','AO') else .506)
                x=root+.034*u
                a,b=section(x)
                z=b+(a-b)*(.39-.135*u if pectoral else .056-.038*u)
                y=side(x,z)-.002
                if pectoral:
                    reach=pec*(.96-.84*u+.158*sin(pi*u))
                    drop=.076+.067*sin(pi*u)-.046*u
                    if code in ('MA','CH','AO','MF'):
                        drop+=.061*(1-u)
                    if code in ('TA','OB'):
                        drop=(.012 if code=='TA' else -.004)+.063*u+.026*sin(pi*u)
                        reach=pec*(1-.78*u**.71)
                else:
                    reach=vent*(.96-.81*u+.12*sin(pi*u))
                    drop=.106-.094*u
                    if code=='MF':
                        drop=.038+.139*(1-u)**2+.155*(1-u)**28
                        reach=.041+.097*(1-u)+.239*(1-u)**26
                x+=reach*v
                z-=drop*v+.021*sin(pi*v)*(1-u)
                if code=='MF' and not pectoral: z-=.051*sin(pi*v)*(1-u)
                y=max(y+.066*v**.7,side(x,z)+.006*v)
                # Anchor the first ray row inside the trunk, not on its analytic
                # surface: the triangulated skin is a chord inside that surface.
                if v==0:
                    y=side(x,z)*.66
                return x,s*y,z
            fan(16,6,paired,'pectoral' if pectoral else 'pelvic',s)

    mesh=np.array(vertices,dtype=float)
    idx=np.array(ix,dtype=np.uint32)
    # Exact loft tangents, including changes in depth, camber and breadth.
    grid=mesh[:len(stations)*40,:3].reshape(-1,40,3)
    normals=np.cross(np.roll(grid,-1,axis=1)-np.roll(grid,1,axis=1),np.gradient(grid,axis=0))
    mesh[:grid.size//3,3:6]=normals.reshape(-1,3)
    mesh[:,3:6]/=np.linalg.norm(mesh[:,3:6],axis=1)[:,None]
    mesh[:,2]-=np.mean(section(.45))
    mesh[:,:3]/=mesh[:,0].max()
    mesh=mesh.astype('<f4')
    xyz=mesh[:,:3].astype(float)
    bound=np.sqrt((xyz[:,0]-.48)**2+(abs(xyz[:,1])+.145*xyz[:,0]**2)**2+xyz[:,2]**2)
    a,b,c=xyz[idx.reshape(-1,3)].transpose(1,0,2)
    area=np.linalg.norm(np.cross(b-a,c-a),axis=1)
    if not np.isfinite(mesh).all() or bound.max()>.65 or area.min()<1e-11:
        raise ValueError((code,'invalid mesh',bound.max(),area.min()))
    origin=xyz[marks['snout']]
    sl=xyz[marks['peduncle'],0]-origin[0]
    landmarks={k:xyz[marks[k]].tolist() for k in ('snout','peduncle')}
    for k in ('eye','dorsal','anal'):
        landmarks[k]=((xyz[marks[k]]-origin)[[0,2]]/sl).tolist()
        if np.linalg.norm(np.array(landmarks[k])-reference[k])>.06:
            raise ValueError((code,k,landmarks[k],reference[k]))
    heights=xyz[np.array(rings)[:,10],2]-xyz[np.array(rings)[:,30],2]
    imax=int(heights.argmax())
    marks.update(high=rings[imax][10],low=rings[imax][30])
    landmarks.update(height=float(heights.max()/sl),vertex={k:v+offset for k,v in marks.items()},
                     sweepRadius=float(bound.max()))
    return mesh,idx,landmarks
