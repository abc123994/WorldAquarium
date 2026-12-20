// Build a metric clearance field from the very same indexed triangles Metal draws.
// Grid spacing 1/8 unit. Conservative swept bounds include waving roots and rising litter.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <fstream>
#include <vector>
#include <iostream>
using namespace std;
using V = float __attribute__((ext_vector_type(3)));
struct Vertex {float x,y,z,n[3],c[3],g;};
constexpr int W=193,H=113,D=81,N=W*H*D;
static vector<float> field(N,1e5);
static V pos(Vertex v){
    if(v.g==5) v.x+=.115f*sin(v.z*.54f+v.y*3.f)+.021f*v.z*cos(v.y*4.f);
    return V{v.x,v.y,v.z};
}
static float length(V a){return sqrt(a.x*a.x+a.y*a.y+a.z*a.z);}
void mark(V p,int group){
    int x=lround((p.x+12)*8),y=lround((p.y+6)*8),z=lround((p.z+1)*8);
    if(y<0||y>=H)return;
    int spread=group==1 ? int(ceil(8*(.03+.025*abs(7.6-p.z)))) : 0;
    int lift=group==1 ? 5 : group==7 ? 2 : group==0&&p.z<.42 ? 2 : 0;
    for(int k=max(0,z-(group==1||group==7));k<=min(D-1,z+lift);k++)
        for(int i=max(0,x-spread);i<=min(W-1,x+spread);i++)
            field[(k*H+y)*W+i]=0;
}
// Exact squared Euclidean distance transform, separable lower envelope of parabolas.
void edt(int offset,int stride,int len){
    int v[W],k=0;float z[W+1],f[W];
    for(int i=0;i<len;i++)f[i]=field[offset+i*stride];
    v[0]=0;z[0]=-1e9;z[1]=1e9;
    for(int q=1;q<len;q++){
        float s;
        while(true){
            int j=v[k];s=((f[q]+q*q)-(f[j]+j*j))/(2.f*(q-j));
            if(s>z[k])break;
            --k;
        }
        ++k;v[k]=q;z[k]=s;z[k+1]=1e9;
    }
    k=0;
    for(int q=0;q<len;q++){
        while(z[k+1]<q)k++;
        int dx=q-v[k];field[offset+q*stride]=dx*dx+f[v[k]];
    }
}
int main(int argc,char**argv){
    if(argc!=2)return 1;
    ifstream vs(".build/river.vtx",ios::binary|ios::ate),is(".build/river.idx",ios::binary);
    if(!vs||!is)return 2;
    vector<Vertex> vertices(vs.tellg()/sizeof(Vertex));vs.seekg(0);
    vs.read((char*)vertices.data(),vertices.size()*sizeof(Vertex));
    uint32_t ids[3]; int tris=0;
    for(int i=0;i<stoi(argv[1]);i+=3){
        if(!is.read((char*)ids,12))return 3;
        int g=vertices.at(ids[0]).g;
        if(g!=0&&g!=1&&g!=5&&g!=7)continue;
        V a=pos(vertices.at(ids[0])), b=pos(vertices.at(ids[1])), c=pos(vertices.at(ids[2]));
        int m=max(1,int(ceil(max({length(a-b),length(c-b),length(c-a)})/.065f)));
        for(int j=0;j<=m;j++)for(int k=0;k<=m-j;k++)mark(a+(b-a)*(float(j)/m)+(c-a)*(float(k)/m),g);
        ++tris;
    }
    for(int k=0;k<D;k++)for(int j=0;j<H;j++)edt((k*H+j)*W,1,W);
    for(int k=0;k<D;k++)for(int i=0;i<W;i++)edt(k*H*W+i,W,H);
    for(int j=0;j<H;j++)for(int i=0;i<W;i++)edt(j*W+i,W*H,D);
    for(float& v:field)v=sqrt(v)/8;
    ofstream out(".build/river.clearance",ios::binary);
    out.write((char*)field.data(),field.size()*sizeof(float));
    cout<<"Clearance: "<<tris<<" hard/swept triangles, "<<N<<" voxels\n";
    return !out;
}
