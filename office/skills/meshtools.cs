// The heavy work behind hidden.py, simplify.py and preview.py. C# 5, so the compiler inside Windows can build it.
using System; using System.Collections.Generic; using System.Drawing; using System.Drawing.Imaging; using System.IO; using System.Threading; using System.Threading.Tasks;

public struct V {
 public float x,y,z; public V(float a,float b,float c){x=a;y=b;z=c;}
 public static V operator+(V a,V b){return new V(a.x+b.x,a.y+b.y,a.z+b.z);} public static V operator-(V a,V b){return new V(a.x-b.x,a.y-b.y,a.z-b.z);}
 public static V operator*(V a,float s){return new V(a.x*s,a.y*s,a.z*s);} public static V operator*(V a,V b){return new V(a.x*b.x,a.y*b.y,a.z*b.z);}
 public static float D(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;} public static V C(V a,V b){return new V(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x);}
 public float L(){return (float)Math.Sqrt(x*x+y*y+z*z);} public V N(){float l=L();return l>0?this*(1/l):this;} public float this[int i]{get{return i==0?x:i==1?y:z;}}
}

public class Bvh {
 public V[] p; int[] order,left,cnt; float[] lo,hi; V[] cen; int nn; public int nt;
 public bool[] skip;                                   // never blocks a shadow ray (glass)
 public bool[] two;                                    // seen from both sides
 public Bvh(V[] pts){p=pts;nt=p.Length/3;order=new int[nt];cen=new V[nt];for(int i=0;i<nt;i++){order[i]=i;cen[i]=(p[i*3]+p[i*3+1]+p[i*3+2])*(1/3f);}lo=new float[nt*6+6];hi=new float[nt*6+6];left=new int[nt*2+2];cnt=new int[nt*2+2];nn=1;if(nt>0)Split(0,0,nt);}
 void Split(int nd,int s,int c){float[] a={1e9f,1e9f,1e9f},b={-1e9f,-1e9f,-1e9f},cl={1e9f,1e9f,1e9f},ch={-1e9f,-1e9f,-1e9f};
  for(int i=s;i<s+c;i++){int t=order[i];for(int k=0;k<3;k++){for(int j=0;j<3;j++){float v=p[t*3+j][k];if(v<a[k])a[k]=v;if(v>b[k])b[k]=v;}float w=cen[t][k];if(w<cl[k])cl[k]=w;if(w>ch[k])ch[k]=w;}}
  for(int k=0;k<3;k++){lo[nd*3+k]=a[k]-1e-5f;hi[nd*3+k]=b[k]+1e-5f;}
  if(c<=4){left[nd]=s;cnt[nd]=c;return;}
  int ax=0;for(int k=1;k<3;k++)if(ch[k]-cl[k]>ch[ax]-cl[ax])ax=k;
  int B=12,best=-1,m;float bc=1e30f,k0=cl[ax],k1=ch[ax]-cl[ax];
  if(k1>1e-7f){var bn=new int[B];var bl=new float[B,3];var bh=new float[B,3];for(int i=0;i<B;i++)for(int k=0;k<3;k++){bl[i,k]=1e9f;bh[i,k]=-1e9f;}
   for(int i=s;i<s+c;i++){int t=order[i],q=Math.Min(B-1,(int)((cen[t][ax]-k0)/k1*B));bn[q]++;for(int k=0;k<3;k++)for(int j=0;j<3;j++){float v=p[t*3+j][k];if(v<bl[q,k])bl[q,k]=v;if(v>bh[q,k])bh[q,k]=v;}}
   for(int sp=1;sp<B;sp++){float co=0;for(int side=0;side<2;side++){float[] l={1e9f,1e9f,1e9f},h={-1e9f,-1e9f,-1e9f};int n=0;for(int q=side==0?0:sp;q<(side==0?sp:B);q++){n+=bn[q];for(int k=0;k<3;k++){l[k]=Math.Min(l[k],bl[q,k]);h[k]=Math.Max(h[k],bh[q,k]);}}
     if(n==0){co=1e30f;break;}float dx=h[0]-l[0],dy=h[1]-l[1],dz=h[2]-l[2];co+=n*(dx*dy+dy*dz+dz*dx);}if(co<bc){bc=co;best=sp;}}}
  if(best>0){int i=s,j=s+c-1;while(i<=j){int q=Math.Min(B-1,(int)((cen[order[i]][ax]-k0)/k1*B));if(q<best)i++;else{int t=order[i];order[i]=order[j];order[j]=t;j--;}}m=i-s;}else m=c/2;
  if(m==0||m==c)m=c/2;int L=nn;nn+=2;left[nd]=L;cnt[nd]=0;Split(L,s,m);Split(L+1,s+m,c-m);}
 [ThreadStatic] static int[] st;
 /// mode 0: nearest hit. mode 1: any hit, glass lets through. front: faces seen from behind do not count
 public bool Hit(V o,V d,float tmax,int mode,bool front,out float T,out int tri,out float U,out float W){
  if(st==null)st=new int[256];T=tmax;tri=-1;U=W=0;if(nt==0)return false;float ix=1/(d.x==0?1e-9f:d.x),iy=1/(d.y==0?1e-9f:d.y),iz=1/(d.z==0?1e-9f:d.z);int sp=0;st[sp++]=0;
  while(sp>0){int nd=st[--sp],k=nd*3;float a=(lo[k]-o.x)*ix,b=(hi[k]-o.x)*ix,t0=Math.Min(a,b),t1=Math.Max(a,b);a=(lo[k+1]-o.y)*iy;b=(hi[k+1]-o.y)*iy;t0=Math.Max(t0,Math.Min(a,b));t1=Math.Min(t1,Math.Max(a,b));a=(lo[k+2]-o.z)*iz;b=(hi[k+2]-o.z)*iz;t0=Math.Max(t0,Math.Min(a,b));t1=Math.Min(t1,Math.Max(a,b));
   if(t1<Math.Max(t0,0)||t0>T)continue;
   if(cnt[nd]>0){for(int i=left[nd];i<left[nd]+cnt[nd];i++){int t=order[i];if(mode==1&&skip!=null&&skip[t])continue;float tt,u,v;if(!Tri(t,o,d,front,out tt,out u,out v))continue;if(tt>1e-5f&&tt<T){T=tt;tri=t;U=u;W=v;if(mode==1)return true;}}}
   else{int l=left[nd],q=l*3,r=q+3;if(d.x*(lo[r]+hi[r]-lo[q]-hi[q])+d.y*(lo[r+1]+hi[r+1]-lo[q+1]-hi[q+1])+d.z*(lo[r+2]+hi[r+2]-lo[q+2]-hi[q+2])>0){st[sp++]=l+1;st[sp++]=l;}else{st[sp++]=l;st[sp++]=l+1;}}}
  return tri>=0;}
 public bool Tri(int t,V o,V d,bool front,out float tt,out float u,out float v){tt=u=v=0;V e1=p[t*3+1]-p[t*3],e2=p[t*3+2]-p[t*3],h=V.C(d,e2);float det=V.D(e1,h);if(det>-1e-14f&&det<1e-14f)return false;if(front&&det<0&&!(two!=null&&two[t]))return false;
  float inv=1/det;V s=o-p[t*3];u=V.D(s,h)*inv;if(u<0||u>1)return false;V q=V.C(s,e1);v=V.D(d,q)*inv;if(v<0||u+v>1)return false;tt=V.D(e2,q)*inv;return true;}
}

/// Which triangles can ever be seen? Every triangle is looked at from many eyes in many poses.
public static class Hidden {
 public static void Run(string fin,string fout,int check){
  int nt,ni;V[] loc;byte[] flag;int[] tri,mat;byte[] vis;long leaks=0,rays=0;
  using(var b=new BinaryReader(new BufferedStream(File.OpenRead(fin),1<<20))){
   nt=b.ReadInt32();loc=new V[nt*3];flag=new byte[nt];vis=new byte[nt];for(int i=0;i<nt;i++){for(int k=0;k<3;k++)loc[i*3+k]=R(b);flag[i]=b.ReadByte();}
   ni=b.ReadInt32();tri=new int[ni];mat=new int[ni];for(int i=0;i<ni;i++){tri[i]=b.ReadInt32();mat[i]=b.ReadInt32();}
   int np=b.ReadInt32();
   for(int po=0;po<np;po++){int nm=b.ReadInt32();var M=new float[nm*12];for(int i=0;i<M.Length;i++)M[i]=b.ReadSingle();int nc=b.ReadInt32();var cam=new V[nc];for(int i=0;i<nc;i++)cam[i]=R(b);
    var w=new V[ni*3];Parallel.For(0,ni,i=>{int m=mat[i]*12;for(int k=0;k<3;k++){V v=loc[tri[i]*3+k];w[i*3+k]=new V(M[m]*v.x+M[m+1]*v.y+M[m+2]*v.z+M[m+3],M[m+4]*v.x+M[m+5]*v.y+M[m+6]*v.z+M[m+7],M[m+8]*v.x+M[m+9]*v.y+M[m+10]*v.z+M[m+11]);}
     float dt=M[m]*(M[m+5]*M[m+10]-M[m+6]*M[m+9])-M[m+1]*(M[m+4]*M[m+10]-M[m+6]*M[m+8])+M[m+2]*(M[m+4]*M[m+9]-M[m+5]*M[m+8]);if(dt<0){V t=w[i*3+1];w[i*3+1]=w[i*3+2];w[i*3+2]=t;}});
    var bv=new Bvh(w);bv.skip=new bool[ni];bv.two=new bool[ni];for(int i=0;i<ni;i++){bv.skip[i]=(flag[tri[i]]&1)>0;bv.two[i]=(flag[tri[i]]&2)>0;}
    Parallel.For(0,ni,i=>{int t=tri[i];if(vis[t]>0)return;V a=w[i*3],e1=w[i*3+1]-a,e2=w[i*3+2]-a,n=V.C(e1,e2);float ar=n.L()*.5f;if(ar<1e-12f)return;int k=Math.Max(1,Math.Min(8,(int)(Math.Sqrt(ar)/.02)));var r=new Random(i*31+po);int last=-1,off=r.Next(nc);
     for(int c=0;c<nc;c++){V o=cam[(int)(((long)c*7919+off)%nc)];if(V.D(n,o-a)<=0&&!bv.two[i])continue;
      for(int s=0;s<k;s++){float u=(float)r.NextDouble(),v=(float)r.NextDouble();if(u+v>1){u=1-u;v=1-v;}u=.02f+u*.94f;v=.02f+v*.94f;V q=a+e1*u+e2*v,d=q-o;float l=d.L(),T,x,y;int h;d=d*(1/l);
       if(last>=0&&bv.Tri(last,o,d,true,out T,out x,out y)&&T>1e-5f&&T<l-2e-4f)continue;
       if(bv.Hit(o,d,l-2e-4f,1,true,out T,out h,out x,out y)){last=h;continue;}
       vis[t]=1;return;}}});
    // second look with other rays: whatever a player would hit first must be marked
    V lo=new V(1e9f,1e9f,1e9f),hi=new V(-1e9f,-1e9f,-1e9f);foreach(V v in w){lo=new V(Math.Min(lo.x,v.x),Math.Min(lo.y,v.y),Math.Min(lo.z,v.z));hi=new V(Math.Max(hi.x,v.x),Math.Max(hi.y,v.y),Math.Max(hi.z,v.z));}
    if(check>0)Parallel.For(0,nc,c=>{var r=new Random(c*977+po);int bad=0;for(int s=0;s<check;s++){V o=cam[c],q;if(s%2==0){int i=r.Next(ni);q=(w[i*3]+w[i*3+1]+w[i*3+2])*(1/3f);}else q=new V(lo.x+(hi.x-lo.x)*(float)r.NextDouble(),lo.y+(hi.y-lo.y)*(float)r.NextDouble(),lo.z+(hi.z-lo.z)*(float)r.NextDouble());V d=(q-o).N();
      for(int g=0;g<12;g++){float T,x,y;int h;if(!bv.Hit(o,d,1e9f,0,true,out T,out h,out x,out y))break;if(vis[tri[h]]==0){vis[tri[h]]=2;bad++;}if(!bv.skip[h])break;o=o+d*(T+1e-5f);}}
      Interlocked.Add(ref leaks,bad);Interlocked.Add(ref rays,check);});
   }}
  File.WriteAllBytes(fout,vis);int sn=0;foreach(byte v in vis)if(v>0)sn++;Console.WriteLine(sn+" of "+nt+" triangles can be seen; the second look added "+leaks+" with "+rays+" rays");
 }
 static V R(BinaryReader b){return new V(b.ReadSingle(),b.ReadSingle(),b.ReadSingle());}
}

/// Takes points away as long as surface and shading stay within a tolerance. Points never move, so normals stay exact.
public class Simplify {
 V[] pos,nor;float[] tol;double[] uv;int[] pv;                      // per input point: position group
 List<int>[] at;int[] tp,ta;bool[] dead,lockd;float[] eg,en;int[] stamp;float tn;
 class Item{public int u,v,s;public float c;}
 public static void Run(string fin,string fout,float degrees){
  using(var b=new BinaryReader(new BufferedStream(File.OpenRead(fin),1<<20)))using(var o=new BinaryWriter(new BufferedStream(File.Create(fout),1<<20))){
   int nm=b.ReadInt32();var jobs=new Simplify[nm];for(int i=0;i<nm;i++)jobs[i]=new Simplify(b,degrees);
   Parallel.For(0,nm,new ParallelOptions{MaxDegreeOfParallelism=Environment.ProcessorCount},i=>jobs[i].Go());
   foreach(var s in jobs){int n=0;for(int t=0;t<s.dead.Length;t++)if(!s.dead[t])n++;o.Write(n);for(int t=0;t<s.dead.Length;t++)if(!s.dead[t]){o.Write(t);for(int k=0;k<3;k++){o.Write(s.tp[t*3+k]);o.Write(s.ta[t*3+k]);}}}}
 }
 Simplify(BinaryReader b,float deg){tn=deg;int n=b.ReadInt32(),m=b.ReadInt32();pos=new V[n];nor=new V[n];uv=new double[n];tol=new float[n];pv=new int[n];var d=new Dictionary<V,int>();var fu=new float[n];var fv=new float[n];
  for(int i=0;i<n;i++){pos[i]=new V(b.ReadSingle(),b.ReadSingle(),b.ReadSingle());nor[i]=new V(b.ReadSingle(),b.ReadSingle(),b.ReadSingle());fu[i]=b.ReadSingle();fv[i]=b.ReadSingle();uv[i]=Math.Round(fu[i]*8192)*100000+Math.Round(fv[i]*8192);tol[i]=b.ReadSingle();int k;if(!d.TryGetValue(pos[i],out k)){k=i;d[pos[i]]=i;}pv[i]=k;}
  ta=new int[m*3];tp=new int[m*3];dead=new bool[m];at=new List<int>[n];lockd=new bool[n];eg=new float[n];en=new float[n];stamp=new int[n];
  for(int t=0;t<m;t++){for(int k=0;k<3;k++){ta[t*3+k]=b.ReadInt32();tp[t*3+k]=pv[ta[t*3+k]];}int A=tp[t*3],B=tp[t*3+1],C=tp[t*3+2];if(A==B||B==C||A==C){dead[t]=true;continue;}
   for(int k=0;k<3;k++){int q=tp[t*3+k];if(at[q]==null)at[q]=new List<int>(6);at[q].Add(t);}
   if(uv[ta[t*3]]!=uv[ta[t*3+1]]||uv[ta[t*3]]!=uv[ta[t*3+2]])lockd[A]=lockd[B]=lockd[C]=true;}}   // a picture lies on it: hands off
 void Go(){var h=new Heap();for(int u=0;u<pos.Length;u++)if(at[u]!=null)Push(h,u);Item it;var ring=new HashSet<int>();
  while((it=h.Pop())!=null){if(it.s!=stamp[it.u]||at[it.u]==null)continue;float dg,dn;if(Cost(it.u,it.v,out dg,out dn)>1)continue;int u=it.u,v=it.v;
   var gone=new List<int>();foreach(int t in at[u]){if(Has(t,v)){gone.Add(t);continue;}int k=Corner(t,u);int q=Attr(v,ta[t*3+k]);if(!Carry(u,v,ta[t*3+k],q))ta[t*3+k]=q;tp[t*3+k]=v;at[v].Add(t);}
   foreach(int t in gone){dead[t]=true;for(int k=0;k<3;k++){int q=tp[t*3+k];if(q!=u)at[q].Remove(t);}}
   at[u]=null;eg[v]=Math.Max(eg[v],eg[u]+dg);en[v]=Math.Max(en[v],en[u]+dn);ring.Clear();ring.Add(v);foreach(int t in at[v])for(int k=0;k<3;k++)ring.Add(tp[t*3+k]);foreach(int q in ring)if(at[q]!=null&&at[q].Count>0)Push(h,q);}}
 bool Has(int t,int v){return tp[t*3]==v||tp[t*3+1]==v||tp[t*3+2]==v;} int Corner(int t,int u){return tp[t*3]==u?0:tp[t*3+1]==u?1:2;}
 void Push(Heap h,int u){stamp[u]++;if(lockd[u]||at[u]==null)return;float best=1.0001f;int bv=-1;var seen=new HashSet<int>();foreach(int t in at[u])for(int k=0;k<3;k++){int v=tp[t*3+k];if(v==u||!seen.Add(v))continue;float a,b,c=Cost(u,v,out a,out b);if(c<best){best=c;bv=v;}}
  if(bv>=0)h.Push(new Item{u=u,v=bv,s=stamp[u],c=best});}
 int Attr(int v,int a){int b=-1;float bd=-2;foreach(int t in at[v]){int q=ta[t*3+Corner(t,v)];if(uv[q]!=uv[a])continue;float d=V.D(nor[q],nor[a]);if(d>bd){bd=d;b=q;}}return b;}
 /// a step smaller than the tolerance (a tiny bevel) may become a hard edge: the corner then keeps its own shading direction
 bool Carry(int u,int v,int a,int q){return q<0||Ang(nor[a],nor[q])>tn*1.5f&&(pos[u]-pos[v]).L()<=2.5f*Math.Min(tol[u],tol[v]);}
 float Cost(int u,int v,out float dg,out float dn){dg=dn=0;var U=at[u];int shared=0,border=0,other=-1;var nb=new List<int>(12);var nc=new List<int>(12);
  foreach(int t in U)for(int k=0;k<3;k++){int q=tp[t*3+k];if(q==u)continue;int i=nb.IndexOf(q);if(i<0){nb.Add(q);nc.Add(1);}else nc[i]++;}
  bool ub=false;for(int i=0;i<nb.Count;i++){if(nc[i]>2)return 9;if(nc[i]==1){border++;ub=true;if(nb[i]!=v)other=nb[i];}if(nb[i]==v)shared=nc[i];}
  if(ub&&(border!=2||shared!=1))return 9;
  int common=0;var seen=new HashSet<int>();foreach(int t in at[v])for(int k=0;k<3;k++){int q=tp[t*3+k];if(q!=v&&q!=u&&seen.Add(q)&&nb.Contains(q))common++;}if(common!=shared)return 9;
  V pu=pos[u],pw=pos[v];float lim=Math.Min(tol[u],tol[v]);if(lim<=0)return 9;
  if(ub){V s=pos[other]-pw;float q=V.D(pu-pw,s)/Math.Max(1e-20f,V.D(s,s));q=Math.Max(0,Math.Min(1,q));dg=(pw+s*q-pu).L();}
  int n=0;var T=new V[U.Count*3];var N=new V[U.Count*3];var W=new int[U.Count];float minNew=1,minOld=1;
  foreach(int t in U){int k=Corner(t,u);int a=ta[t*3+k];V p1=pos[tp[t*3+(k+1)%3]],p2=pos[tp[t*3+(k+2)%3]];V on=V.C(p1-pu,p2-pu);float qo=Q(pu,p1,p2,on);minOld=Math.Min(minOld,qo);if(Has(t,v))continue;
   int na=Attr(v,a);if(Carry(u,v,a,na)){if(na<0&&(pu-pw).L()>2.5f*lim)return 9;na=a;}V nn=V.C(p1-pw,p2-pw);float ol=on.L(),nl=nn.L();if(nl<1e-12f)return 9;if(ol>1e-10f&&V.D(on,nn)<.35f*ol*nl)return 9;
   V n1=nor[ta[t*3+(k+1)%3]],n2=nor[ta[t*3+(k+2)%3]],n0=nor[na];if(V.D(nn,n0)<.25f*nl||V.D(nn,n1)<.25f*nl||V.D(nn,n2)<.25f*nl){if(!(V.D(on,nor[a])<.25f*ol||V.D(on,n1)<.25f*ol||V.D(on,n2)<.25f*ol))return 9;}
   T[n*3]=pw;T[n*3+1]=p1;T[n*3+2]=p2;N[n*3]=n0;N[n*3+1]=n1;N[n*3+2]=n2;W[n]=a;n++;minNew=Math.Min(minNew,Q(pw,p1,p2,nn));}
  if(n==0)return 9;if(minNew<.02f&&minNew<minOld*.6f)return 9;
  // how far is the old surface from the new one, and how much does the shading turn
  var done=new List<int>(4);
  foreach(int t in U){int a=ta[t*3+Corner(t,u)];if(done.Contains(a))continue;done.Add(a);float bd=1e9f;V bn=nor[a];for(int i=0;i<n;i++)if(W[i]==a){float s,r;float d=Near(pu,T[i*3],T[i*3+1],T[i*3+2],out s,out r);if(d<bd){bd=d;bn=N[i*3]*(1-s-r)+N[i*3+1]*s+N[i*3+2]*r;}}
   if(bd<1e8f){dg=Math.Max(dg,bd);dn=Math.Max(dn,Ang(bn.N(),nor[a]));}}
  foreach(int q in nb)if(q!=v){V m=(pu+pos[q])*.5f;float bd=1e9f,s,r;for(int i=0;i<n;i++)bd=Math.Min(bd,Near(m,T[i*3],T[i*3+1],T[i*3+2],out s,out r));dg=Math.Max(dg,bd);}
  float g=(dg+eg[u])/lim,e=(dn+en[u])/tn;return Math.Max(g,e)+.02f*(1-minNew);}
 static float Ang(V a,V b){float d=V.D(a,b);return d>=1?0:(float)(Math.Acos(Math.Max(-1,d))*57.29578);}
 static float Q(V a,V b,V c,V n){float s=V.D(b-a,b-a)+V.D(c-b,c-b)+V.D(a-c,a-c);return s<=0?0:3.4641f*n.L()/s;}
 static float Near(V p,V a,V b,V c,out float s,out float r){V ab=b-a,ac=c-a,ap=p-a;float d1=V.D(ab,ap),d2=V.D(ac,ap);if(d1<=0&&d2<=0){s=r=0;return ap.L();}V bp=p-b;float d3=V.D(ab,bp),d4=V.D(ac,bp);if(d3>=0&&d4<=d3){s=1;r=0;return bp.L();}
  float vc=d1*d4-d3*d2;if(vc<=0&&d1>=0&&d3<=0){s=d1/Math.Max(1e-20f,d1-d3);r=0;return (a+ab*s-p).L();}V cp=p-c;float d5=V.D(ab,cp),d6=V.D(ac,cp);if(d6>=0&&d5<=d6){s=0;r=1;return cp.L();}
  float vb=d5*d2-d1*d6;if(vb<=0&&d2>=0&&d6<=0){r=d2/Math.Max(1e-20f,d2-d6);s=0;return (a+ac*r-p).L();}float va=d3*d6-d5*d4;if(va<=0&&d4-d3>=0&&d5-d6>=0){r=(d4-d3)/Math.Max(1e-20f,(d4-d3)+(d5-d6));s=1-r;return (b+(c-b)*r-p).L();}
  float q=1/(va+vb+vc);s=vb*q;r=vc*q;return (a+ab*s+ac*r-p).L();}
 class Heap{List<Item> a=new List<Item>();public void Push(Item x){a.Add(x);int i=a.Count-1;while(i>0){int p=(i-1)/2;if(a[p].c<=a[i].c)break;var t=a[p];a[p]=a[i];a[i]=t;i=p;}}
  public Item Pop(){if(a.Count==0)return null;var r=a[0];int n=a.Count-1;a[0]=a[n];a.RemoveAt(n);int i=0;while(true){int l=2*i+1,m=i;if(l<n&&a[l].c<a[m].c)m=l;if(l+1<n&&a[l+1].c<a[m].c)m=l+1;if(m==i)break;var t=a[m];a[m]=a[i];a[i]=t;i=m;}return r;}}
}

/// Preview pictures: soft light, reflections, glass, textures. Y up, as in a GLB.
public class Render {
 V[] n;float[] uv;int[] tm;V[] mc,me;float[] mm,mr,ma;Tex[] tc,tr,te;Bvh b;static bool Inside;static float Exposure;static int Wire;float pix;
 class Tex{public int w,h;public byte[] d;public Tex(byte[] f){using(var bm=new Bitmap(new MemoryStream(f))){w=bm.Width;h=bm.Height;var l=bm.LockBits(new Rectangle(0,0,w,h),ImageLockMode.ReadOnly,PixelFormat.Format32bppArgb);d=new byte[w*h*4];System.Runtime.InteropServices.Marshal.Copy(l.Scan0,d,0,d.Length);bm.UnlockBits(l);}}
  V P(int x,int y,bool s){x=((x%w)+w)%w;y=((y%h)+h)%h;int i=(y*w+x)*4;return new V(F(d[i+2],s),F(d[i+1],s),F(d[i],s));}
  static float F(byte v,bool s){float a=v/255f;return !s?a:a<=.04045f?a/12.92f:(float)Math.Pow((a+.055f)/1.055f,2.4);}
  public V At(float u,float v,bool s){float x=u*w-.5f,y=v*h-.5f;int i=(int)Math.Floor(x),j=(int)Math.Floor(y);x-=i;y-=j;return (P(i,j,s)*(1-x)+P(i+1,j,s)*x)*(1-y)+(P(i,j+1,s)*(1-x)+P(i+1,j+1,s)*x)*y;}}
 static V R(BinaryReader b){return new V(b.ReadSingle(),b.ReadSingle(),b.ReadSingle());}
 public Render(string f){using(var r=new BinaryReader(new BufferedStream(File.OpenRead(f),1<<20))){int nx=r.ReadInt32();var tx=new Tex[nx];for(int i=0;i<nx;i++)tx[i]=new Tex(r.ReadBytes(r.ReadInt32()));int k=r.ReadInt32();mc=new V[k+1];me=new V[k+1];mm=new float[k+1];mr=new float[k+1];ma=new float[k+1];tc=new Tex[k+1];tr=new Tex[k+1];te=new Tex[k+1];
  for(int i=0;i<k;i++){mc[i]=R(r);ma[i]=r.ReadSingle();mm[i]=r.ReadSingle();mr[i]=r.ReadSingle();me[i]=R(r);int a=r.ReadInt32(),c=r.ReadInt32(),e=r.ReadInt32();if(a>=0)tc[i]=tx[a];if(c>=0)tr[i]=tx[c];if(e>=0)te[i]=tx[e];}mc[k]=new V(.30f,.31f,.33f);ma[k]=1;mr[k]=.9f;
  int nt=r.ReadInt32();float g0=r.ReadSingle();var p=new V[nt*3+6];n=new V[nt*3+6];uv=new float[nt*6+12];tm=new int[nt+2];for(int i=0;i<nt;i++){tm[i]=r.ReadInt32();for(int j=0;j<3;j++){p[i*3+j]=R(r);n[i*3+j]=R(r);uv[i*6+j*2]=r.ReadSingle();uv[i*6+j*2+1]=r.ReadSingle();}}
  float g=30;V[] q={new V(-g,g0,-g),new V(g,g0,g),new V(g,g0,-g),new V(-g,g0,-g),new V(-g,g0,g),new V(g,g0,g)};for(int j=0;j<6;j++){p[nt*3+j]=q[j];n[nt*3+j]=new V(0,1,0);}tm[nt]=tm[nt+1]=k;b=new Bvh(p);b.skip=new bool[nt+2];for(int i=0;i<nt;i++)b.skip[i]=ma[tm[i]]<1;}}
 static V Sun=new V(.55f,.95f,.45f).N();
 static float Sm(float x,float e,float w){float t=(x-e)/w*.5f+.5f;if(t<0)t=0;if(t>1)t=1;return t*t*(3-2*t);}
 static V Sky(V d,float ro){float t=Math.Max(0,d.y);V c=new V(.42f,.47f,.55f)*(1-t)+new V(.62f,.70f,.82f)*t;float g=Sm(d.y,0,.01f+ro*.9f);c=new V(.30f,.31f,.33f)*(1-g)+c*g;float w=.02f+ro*.5f,s=Sm(d.y,.55f,w)*Sm(.86f-d.y,0,w)*Sm(Math.Abs(d.x),.12f,w);c=c+new V(.35f,.35f,.35f)*s;float hz=(float)Math.Exp(-Math.Abs(d.y-.10f)/(.05f+ro*.4f));return c+new V(.18f,.18f,.18f)*hz*(.3f+.7f*Sm(d.y,0,.01f+ro*.9f));}
 V Trace(V o,V d,int depth,Random r){float T,u,w;int t;bool cull=!Inside||true;if(!b.Hit(o,d,1e9f,0,depth==0&&cull,out T,out t,out u,out w))return depth==0?new V(.60f,.65f,.72f)*(1-Math.Max(0,d.y)*.5f):Sky(d,0);
  int m=tm[t];V P0=b.p[t*3],E1=b.p[t*3+1]-P0,E2=b.p[t*3+2]-P0,gN=V.C(E1,E2);float ar=gN.L();gN=gN*(1/ar);if(V.D(gN,d)>0)gN=gN*-1;V N=(n[t*3]*(1-u-w)+n[t*3+1]*u+n[t*3+2]*w).N();if(V.D(N,gN)<0)N=N*-1;V P=o+d*T;float cs=Math.Max(0,-V.D(N,d)),F=(float)Math.Pow(1-cs,5);
  if(Wire>0&&depth==0&&tc.Length>m+1){float z=T*pix;float e=Math.Min(u*ar/E2.L(),Math.Min(w*ar/E1.L(),(1-u-w)*ar/(E2-E1).L()));float li=.25f+.75f*Math.Abs(V.D(N,d));V c=(ma[m]<1?new V(.35f,.55f,.70f):new V(.72f,.74f,.77f))*li;float k=Math.Max(0,Math.Min(1,1.2f-e/z));return c*(1-k)+new V(.02f,.03f,.06f)*k;}
  float U=uv[t*6]*(1-u-w)+uv[t*6+2]*u+uv[t*6+4]*w,Y=uv[t*6+1]*(1-u-w)+uv[t*6+3]*u+uv[t*6+5]*w;V bc=mc[m],em=me[m];float met=mm[m],ro=mr[m];if(tc[m]!=null)bc=bc*tc[m].At(U,Y,true);if(tr[m]!=null){V q=tr[m].At(U,Y,false);ro*=q.y;met*=q.z;}if(te[m]!=null)em=em*te[m].At(U,Y,true);
  if(ma[m]<1){float re=.04f+.96f*F;V back=depth<9?Trace(P+d*2e-4f,d,depth+1,r):new V(0,0,0);V tr_=back*(new V(1,1,1)*(1-ma[m]*.55f)+bc*(ma[m]*.25f));V rf=Sky((d+N*(2*cs)).N(),0);return tr_*(1-re)+rf*re*(Inside?.35f:1f);}
  V diff=new V(0,0,0),o2=P+gN*2e-4f;int S=depth==0?5:2;
  for(int i=0;i<S;i++){V h=Hemi(N,r);if(V.D(h,gN)<=0)continue;float a,x,c;int q;if(!b.Hit(o2,h,1e9f,1,false,out a,out q,out x,out c))diff=diff+Sky(h,1)*(1f/S);else diff=diff+(new V(1,1,1)*(Inside?.115f:.045f))*(1f/S);}
  V sj=(Sun+new V((float)r.NextDouble()-.5f,(float)r.NextDouble()-.5f,(float)r.NextDouble()-.5f)*.12f).N();float sl=V.D(N,sj);if(sl>0){float a,x,c;int q;if(!b.Hit(P+gN*5e-3f+sj*6e-3f,sj,1e9f,1,false,out a,out q,out x,out c))diff=diff+new V(1.5f,1.42f,1.3f)*sl;}
  V col=bc*diff*(1-met)+em,f0=new V(.04f,.04f,.04f)*(1-met)+bc*met;float fr=F*(1-ro)*(1-ro*.5f);V ks=f0+(new V(1,1,1)-f0)*fr;
  if(depth<3&&(ro<.5f||met>.5f)){V j=new V((float)r.NextDouble()-.5f,(float)r.NextDouble()-.5f,(float)r.NextDouble()-.5f)*(ro*ro*1.6f);V rd=(d+N*(2*V.D(N,d*-1))+j).N();if(V.D(rd,gN)<0)rd=(rd-gN*(1.02f*V.D(rd,gN))).N();col=col+Trace(o2,rd,depth+1+(depth>0?1:0),r)*ks;if(Inside&&ro>.35f)col=col+Sky(rd,ro)*ks*.4f;}
  else col=col+Sky(d+N*(2*cs),ro)*ks*.9f*(Inside?.4f:1f);
  return col;}
 static V Hemi(V N,Random r){double z=2*r.NextDouble()-1,a=6.28318*r.NextDouble(),s=Math.Sqrt(1-z*z);return (N+new V((float)(s*Math.Cos(a)),(float)(s*Math.Sin(a)),(float)z)*.999f).N();}
 static byte B8(float v){v*=Exposure;v=v*(2.51f*v+.03f)/(v*(2.43f*v+.59f)+.14f);v=Math.Max(0,Math.Min(1,v));return (byte)(255*Math.Pow(v,1/2.2)+.5);}
 /// c: eye, target, field of view, inside 0/1, exposure
 public void Shot(string f,float[] c,int W,int H,int spp,int wire){V e=new V(c[0],c[1],c[2]),t=new V(c[3],c[4],c[5]);Inside=c.Length>7&&c[7]>0;Exposure=c.Length>8&&c[8]>0?c[8]:1.35f;Wire=wire;V fw=(t-e).N(),rt=V.C(fw,new V(0,1,0)).N(),up=V.C(rt,fw);float k=(float)Math.Tan(c[6]*Math.PI/360);pix=2*k/H;var px=new byte[W*H*4];
  Parallel.For(0,H,y=>{var r=new Random(y*7919+13);for(int x=0;x<W;x++){float A=0,G=0,B=0;for(int s=0;s<spp;s++){float sx=(x+(float)((s%2+r.NextDouble())/2)-W/2f)/(H/2f)*k,sy=-(y+(float)((s/2%2+r.NextDouble())/2)-H/2f)/(H/2f)*k;V q=Trace(e,(fw+rt*sx+up*sy).N(),0,r);A+=Math.Min(4,q.x);G+=Math.Min(4,q.y);B+=Math.Min(4,q.z);}int i=(y*W+x)*4;px[i]=B8(B/spp);px[i+1]=B8(G/spp);px[i+2]=B8(A/spp);px[i+3]=255;}});
  using(var bm=new Bitmap(W,H,PixelFormat.Format32bppArgb)){var l=bm.LockBits(new Rectangle(0,0,W,H),ImageLockMode.WriteOnly,PixelFormat.Format32bppArgb);System.Runtime.InteropServices.Marshal.Copy(px,0,l.Scan0,px.Length);bm.UnlockBits(l);bm.Save(f,ImageFormat.Png);}}
}

public static class Program {
 static float F(string s){return float.Parse(s,System.Globalization.CultureInfo.InvariantCulture);}
 public static int Main(string[] a){
  if(a[0]=="hidden")Hidden.Run(a[1],a[2],int.Parse(a[3]));
  else if(a[0]=="simplify")Simplify.Run(a[1],a[2],F(a[3]));
  else if(a[0]=="render"){var r=new Render(a[1]);int W=int.Parse(a[2]),H=int.Parse(a[3]),S=int.Parse(a[4]),wi=int.Parse(a[5]);for(int i=6;i+1<a.Length;i+=2){var q=a[i+1].Split(',');var c=new float[q.Length];for(int k=0;k<c.Length;k++)c[k]=F(q[k]);r.Shot(a[i],c,W,H,S,wi);}}
  return 0;}
}
