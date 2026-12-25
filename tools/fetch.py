import subprocess,os,time,sys
W,E,S,N=-43.530,-43.420,-23.045,-22.985
def fetch(w,s,e,n,depth=0):
    fn=f"osm/t_{w:.4f}_{s:.4f}_{e:.4f}_{n:.4f}.osm"
    if os.path.exists(fn) and os.path.getsize(fn)>300: return [fn]
    for attempt in range(3):
        r=subprocess.run(["curl","-sS","-m","180","-A","caminho-praia-build/1.0","-o",fn,"-w","%{http_code}",
          f"https://api.openstreetmap.org/api/0.6/map?bbox={w:.4f},{s:.4f},{e:.4f},{n:.4f}"],capture_output=True,text=True)
        code=r.stdout.strip()
        print(fn,code,os.path.getsize(fn) if os.path.exists(fn) else 0,flush=True)
        if code=="200": time.sleep(1); return [fn]
        if code=="400" and depth<3:
            os.remove(fn); mx=(w+e)/2; my=(s+n)/2
            out=[]
            for a,b,c,d in [(w,s,mx,my),(mx,s,e,my),(w,my,mx,n),(mx,my,e,n)]: out+=fetch(a,b,c,d,depth+1)
            return out
        time.sleep(5)
    print("FAILED",fn); return []
files=[]
nx,ny=5,4
for i in range(nx):
    for j in range(ny):
        w=W+(E-W)*i/nx; e=W+(E-W)*(i+1)/nx; s=S+(N-S)*j/ny; n=S+(N-S)*(j+1)/ny
        files+=fetch(w,s,e,n)
open("osm/files.txt","w").write("\n".join(files))
print(len(files))
