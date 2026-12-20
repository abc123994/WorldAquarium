#include <metal_stdlib>
using namespace metal;
struct Vertex { packed_float3 p,n,c; float group; };
struct Scene { float4 clock; float4 pulse; float4 eye; float4 right; float4 up; float4 forward; float4 viewport; float4 ecology; };
struct Pose { float4 xyzSize; float4 direction; };
struct Out { float4 clip [[position]]; float3 p,n,c; float2 skin; float group [[flat]]; };

float hash(float2 p) {
    float3 p3=fract(float3(p.xyx)*.1031);
    p3+=dot(p3,p3.yzx+33.33);
    return fract((p3.x+p3.y)*p3.z);
}
float noise(float2 p) {
    float2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+float2(1,0)),f.x),
               mix(hash(i+float2(0,1)),hash(i+1.),f.x),f.y);
}
float volume(float2 p) {
    return .55*noise(p)+.27*noise(p*2.17)+.13*noise(p*4.35)+.05*noise(p*9.1);
}
vertex Out river(uint id [[vertex_id]], uint instance [[instance_id]],
                 device const Vertex *v [[buffer(0)]], constant Scene &s [[buffer(1)]],
                 constant Pose *poses [[buffer(2)]]) {
    Out o; o.skin=float2(0.);
    float t=s.clock.x, aspect=s.clock.y;
    if (s.pulse.z < 0.0) { // full-screen water volume
        float2 q=float2(id==1?3.:-1.,id==2?3.:-1.);
        o.clip=float4(q,.99999,1); o.p=o.n=o.c=float3(0); o.group=-1;
        return o;
    }
    Vertex a=v[id];
    float3 p=a.p, n=a.n, c=a.c;
    float g=a.group;
    bool wet=s.clock.z>.49f*.20f;
    float immersion=saturate((s.clock.z-.098)/.392);
    if (g==1) {
        if(!wet) { o.clip=float4(0,0,-1,1); o.p=o.n=o.c=float3(0); o.group=g; return o; }
        p.x+=sin(p.y*1.3+t*.82+p.z*1.5)*(.03+.025*abs(7.6-p.z));
        p.z+=.05*sin(t*.77+p.x*2.)+s.clock.z;
    } else if (g==2) {
        p.x+=.34*sin(t*.36+p.z*2.4);
        p.z+=.24*sin(t*.58+p.y*2.3);
        c=float3(.86,.78,.44)*(.72+.28*sin(3.*p.x+t));
    } else if (g==5) {
        p.x+=.115*sin(p.z*.54+p.y*3.)+.021*p.z*cos(p.y*4.);

    } else if (g==6) {
        bool shelf=p.x>2.;
        float height=max(0.,p.z);
        float bend=shelf ? immersion : 1.;
        p.x+=min(height,2.)*bend*(.14*s.clock.z+.099*sin(t*.92+p.y*1.7+p.z*1.8));
        if(shelf) {
            if(!wet) { o.clip=float4(0,0,-1,1); o.p=o.n=o.c=float3(0); o.group=g; return o; }
            else p.z=n.z+(p.z-n.z)*(.13+.87*sqrt(immersion));
        }
        c*=mix(float3(.83,.69,.39),float3(.94,1.24,.78),s.ecology.y);
    } else if (g==7) {
        p.z+=.16*s.ecology.z+.04*sin(p.x*2.+p.y+t*.6);
        c*=.78+.45*s.ecology.z;
    } else if (g==8 || g==9) {
        float phase=n.x;
        float density=g==9 ? s.ecology.x : s.ecology.w;
        if(n.y>density) p.z=-30.;
        p.x+=.44*sin(phase+t*.55)+s.clock.z*.38;
        p.z+=.28*sin(t*.39+phase)+.038*sin(t*3.4+phase*2.);
        if(g==9) {
            p.z+=.11*sin(t*1.9+phase);
            c=float3(.86,.72,.36);
        }
        n=float3(0.,-.7,.7);
    } else if (g==3 || g==4) {
        Pose b=poses[instance];
        o.skin=p.xz;
        float wave=t*6.3+b.direction.w-p.x*5.8;
        n.x-=.145*(2.*p.x*sin(wave)-5.8*p.x*p.x*cos(wave))*n.y;
        p.y+=.145*p.x*p.x*sin(wave);
        if (s.pulse.w==2.) {
            // Upper and lower jaw spread locally. The prey tail enters first.
            float bite=max(0.,s.viewport.z-1.);
            float jaw=1.-smoothstep(.015,.125,p.x);
            p.z+=bite*jaw*.016*tanh(100.*(p.z-.035));
            if (s.viewport.z<0.) {
                float swallowed=s.viewport.w;
                float throat=smoothstep(.78,1.05,p.x+swallowed);
                p.yz*=1.-.87*throat;
            }
        }
        if(s.pulse.w==3.) {
            float openJaw=smoothstep(.72,.98,t)*(1.-smoothstep(1.12,1.32,t));
            p.z+=openJaw*(1.-smoothstep(.01,.15,p.x))*.031*tanh(100.*(p.z-.035));
        }
        p.x=.48-p.x;
        float3 u=normalize(b.direction.xyz), side=normalize(cross(float3(0,0,1),u)), up=cross(u,side);
        n=-u*n.x+side*n.y+up*n.z;
        p=b.xyzSize.xyz+(u*p.x+side*p.y+up*p.z)*b.xyzSize.w;
        if(s.pulse.w==3.) {
            float dip=smoothstep(.48,1.06,t)*(1.-smoothstep(1.22,2.43,t));
            p.x+=.39*smoothstep(.04,1.08,t)+.10*smoothstep(1.25,2.5,t);
            p.z-=dip*(.16+.16*p.x);
        }
    } else if (g==0 && p.z<.42) {
        p.z+=s.ecology.z*.13*(.5+.5*sin(p.x*3.+p.y*1.7));
        c=mix(c,float3(.20,.114,.044),s.ecology.w*.46);
        c*=mix(float3(1.),float3(.72,1.10,.65),s.ecology.y*.59);

    }
    float3 r=p-s.eye.xyz;
    float z=dot(r,s.forward.xyz);
    float2 q=float2(dot(r,s.right.xyz), dot(r,s.up.xyz)*aspect)/s.eye.w;
    o.clip=float4(q,(z-1.)*1.015,z);
    o.p=p; o.n=n; o.c=c; o.group=g;
    return o;
}
// Staggered crescent edges, evaluated before swimming in local skin coordinates.
// At distance resolve just the average, rather than temporal aliasing on small fish.
float3 fishLight(Out a,float3 n,float3 view) {
    float3 key=normalize(view*.82+float3(.26,0.,.63));
    float3 c=a.c*(.47+.63*saturate(dot(n,key)));
    if(a.group==4) {
        float2 grid=a.skin*float2(35.,45.);
        float resolve=1.-smoothstep(.22,1.,length(fwidth(grid)));
        float row=floor(grid.y);
        float2 d=fract(grid+float2(.5*row,0))-.5;
        float arc=d.x+d.y*d.y*.95;
        float edge=smoothstep(.242,.376,arc)*(1.-smoothstep(.376,.52,arc));
        float cold=pow(saturate(dot(n,normalize(view+float3(.15,0.,.37)))),13.);
        c*=1.+resolve*(.17*d.y-.39*edge+.082*(hash(floor(grid))-.5));
        c+=min(a.c*.44,float3(.085,.113,.128))*cold*(1.+resolve*.48*d.y);
    }
    return c;
}

fragment float4 water(Out a [[stage_in]], constant Scene &s [[buffer(1)]]) {
    float t=s.clock.x;
    float2 uv=float2(a.clip.x*s.viewport.x-1.,1.-a.clip.y*s.viewport.y);
    float3 n=a.n*rsqrt(max(dot(a.n,a.n),.00001));
    float3 toEye=s.eye.xyz-a.p;
    float distance=length(toEye);
    float3 view=toEye/max(distance,.001);
    if(s.pulse.w == -99.) return float4(fishLight(a,n,view),1.);
    float3 ray=normalize(s.forward.xyz+s.eye.w*(uv.x*s.right.xyz+uv.y*s.up.xyz/s.clock.y));
    float surface=7.62+s.clock.z;
    float h=saturate(.91+2.26*ray.z);
    float silt=s.ecology.w;
    float2 v=float2(uv.x*2.6+t*.027,h*2.4+t*.013);
    float patch=volume(v);
    float bay=exp(-4.3*uv.x*uv.x);
    float shafts=volume(float2(uv.x*5.-h*1.12+patch*2.,h*3.26+t*.071));
    float3 gold=float3(.91,.765,.39);
    float3 deep=float3(.026,.084,.077), jade=float3(.126,.349,.257);
    float3 fog=mix(deep,jade,saturate(h*.79+patch*.32));
    fog=mix(fog,float3(.217,.139,.046)*(.47+h+patch*.73),.19+silt*.39);
    fog+=gold*bay*(.074+.94*shafts*shafts)*(.2+.67*h*h);
    fog+=float3(.136,.084,.027)*(1.-h)*patch*s.ecology.z;
    // Horizon follows the water plane in the fixed camera and rotates in POV.
    float y=ray.z-(surface-s.eye.z)/24.;
    float2 w=float2(uv.x*4.,.21/max(.014,y+.028));
    float caustic=volume(w+float2(t*.29,t*.41));
    float surf=smoothstep(-.008,.008,y+.017*(caustic-.5));
    fog=mix(fog,fog*.46+gold*pow(caustic,4.)*2.21+float3(.052,.148,.115),surf);
    // Soft, broken canopy reflections beyond the open bay.
    float canopy=volume(float2(ray.x*17.+patch*.37,ray.z*11.));
    fog*=1.-(.22*canopy+.13*patch)*smoothstep(.06,.29,abs(ray.x));
    float3 col=fog;
    float bankMask=smoothstep(3.23,5.39,a.p.x+.38*sin(3.*a.p.y)+.17*a.p.z);
    float exposed=bankMask*(1.-smoothstep(.098,.21,s.clock.z))*(1.-smoothstep(9.,14.,a.p.y));
    if(a.group>=0) {
        float3 p=a.p;
        bool fish=a.group==3 || a.group==4;
        float2 coord=p.xz+float2(.54,.8)*p.y;
        float ripple=noise(2.3*coord+noise(coord+t*.42)+t*.19);
        float beams=.43+.6*shafts+.28*bay+.36*pow(saturate(1.-abs(2.*ripple-1.)),8.);
        if(fish) {
            col=fishLight(a,n,view)*(.74+.41*beams);
        }
        else if(a.group==2 || a.group>=8) {
            if(p.z>surface || (s.clock.z<=.098 && p.x>3.)) discard_fragment();
            col=a.c*(.44+.47*shafts);
        } else {
            float grain=volume(coord*float2(20.,6.));
            float light=.34+.94*saturate(dot(n,normalize(float3(.35,-.55,1.))));

            bool wood=a.group==5 || (a.group==0 && p.x<-.53 && p.z>.86);
            float3 albedo=a.c;
            if(wood) {
                float fibre=volume(float2(coord.x*17.-p.z*4.,coord.y*1.85)+grain*1.2);
                albedo*=.47+fibre*1.02;
                float film=smoothstep(.39,.77,grain+fibre*.32)*s.ecology.y;
                albedo=mix(albedo,float3(.086,.134,.028),film*saturate(n.z+.43));
            } else if(a.group==0) {
                albedo=mix(albedo,float3(.414,.201,.062),.49*exposed);
                light+=.22*exposed;
            }
            col=albedo*light*beams*(.55+.93*grain)*(.69+.59*noise(coord*128.));
            if(a.group==6 || a.group==1) col=albedo*(.58+grain)*(.42+beams*.56);
            if(p.z<.74) col*=1.-.54*exp(-.33*(p.x+5.)*(p.x+5.)-.49*(p.y-2.)*(p.y-2.));
        }
        // The fixed camera sits well in front of the river cutaway. Subtract
        // that empty space only; actual immersed POV uses the full ray length.
        float path=max(0.,distance-max(0.,-s.eye.y-5.5));
        float haze=1.-exp(-(.016+.027*silt)*path);
        if(fish) haze*=.71;
        haze*=1.-.64*exposed;
        haze+=.45*smoothstep(11.,18.,path)*(1.-exposed);
        col=mix(col,fog,saturate(haze));
    }
    if(s.pulse.w==3.) {
        // Project a small drifting food flake into the path of the snout.
        float2 d=float2(uv.x,uv.y/s.clock.y)*s.eye.w*3.4-float2(.518,.015-.22*min(t,1.));
        float fade=1.-smoothstep(1.04,1.18,t);
        float fleck=(1.-smoothstep(.021,.047,length(d*float2(.88,1.21))))*fade;
        col=mix(col,float3(2.3,1.36,.44),fleck);
        float age=max(0.,t-1.07);
        float ring=abs(length(d)-age*.39);
        col+=float3(.41,.67,.52)*exp(-ring*62.)*smoothstep(0.,.09,age)*(1.-smoothstep(.12,1.4,age));
    }
    if(s.pulse.w==2.) {
        float age=s.pulse.x-3.96;
        float2 delta=float2(uv.x*s.eye.w-0.30,uv.y*s.eye.w/s.clock.y);
        if(age>0. && age<1.65) {
            float ring=length(delta*float2(.85,1.16))-.22*age;
            col+=float3(.42,.66,.55)*exp(-abs(ring)*115.)*(1.-age/1.65)*.28;
            float2 cell=(delta-float2(.025*age,.057*age))*36.;
            float glint=step(.91,hash(floor(cell)))*(1.-smoothstep(.03,.15,length(fract(cell)-.5)));
            col+=glint*.49*exp(-6.*length(delta))*(1.-age/1.65);
        }
        col*=1.-.24*smoothstep(.53,1.3,length(uv));
    }
    col*=mix(float3(1.),float3(.092,.191,.296),s.clock.w);
    col*=1.12-.185*dot(uv,uv);
    col=max(col,0.);
    return float4(col/(.86+col),1.);
}
