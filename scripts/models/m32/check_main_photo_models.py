"""在实际 GLB 上只调整相机角度和一个统一的缩放值，核对新主图的外形。"""
from pathlib import Path
import argparse
import json
import subprocess
import cv2
import numpy as np
from scipy.optimize import differential_evolution
from numba import njit
from PIL import Image

ROOT=Path(__file__).resolve().parents[3]
WORK=ROOT/'data-import/local/M32.2'
CASES=[('03-05','pet-coated-triangular-cups',101),('04-03','pet-coated-square-cups',104)]


@njit
def silhouette(points, triangles, height, width):
    out=np.zeros((height,width),np.uint8)
    for face in triangles:
        tri=points[face]
        x0=max(0,int(np.ceil(np.min(tri[:,0]))))
        x1=min(width-1,int(np.floor(np.max(tri[:,0]))))
        for x in range(x0,x1+1):
            top,bottom=1e9,-1e9
            for j in range(3):
                a,b=tri[j],tri[(j+1)%3]
                if min(a[0],b[0])<=x<=max(a[0],b[0]) and abs(a[0]-b[0])>.0001:
                    y=a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0])
                    top=min(top,y)
                    bottom=max(bottom,y)
            if bottom>=top:
                for y in range(max(0,int(np.ceil(top))),min(height-1,int(np.floor(bottom)))+1):out[y,x]=1
    return out


def measure(photo,slug,row,run):
    stem=f'{photo}-r{run}'
    variants=json.loads((ROOT/'data/product-specs/catalog'/(slug+'.json')).read_text('utf8'))['variants']
    glb=next(v['url'] for v in variants if v['row']==row)
    mesh=WORK/(str(row)+'-actual.json')
    subprocess.run(['node',str(ROOT/'scripts/models/m32/read-review-mesh.mjs'),str(ROOT/'public'/glb.lstrip('/')),str(mesh)],check=True)
    mesh=json.loads(mesh.read_text('utf8')); v=np.asarray(mesh['v']); faces=np.asarray(mesh['f'])
    v=v-(v.max(axis=0)+v.min(axis=0))/2
    checks=json.loads((WORK/(stem+'-checks.json')).read_text('utf8'))
    target=np.array(Image.open(WORK/(stem+'-measure.png')))>127
    h,w=target.shape
    scale=214/max(w,h);tw,th=round(w*scale),round(h*scale)
    observed=np.zeros((th+24,tw+24),np.uint8)
    observed[12:12+th,12:12+tw]=cv2.resize(target.astype('uint8'),(tw,th),interpolation=cv2.INTER_AREA)
    def project(params):
        az,el,roll,zoom,dx,dy,distance=params
        az,el,roll=np.radians([az,el,roll])
        along=v[:,0]*np.cos(az)+v[:,1]*np.sin(az)
        xx=-v[:,0]*np.sin(az)+v[:,1]*np.cos(az)
        yy=along*np.sin(el)-v[:,2]*np.cos(el)
        camera_dist=distance*np.ptp(v,axis=0).max()
        perspective=camera_dist/(camera_dist-(along*np.cos(el)+v[:,2]*np.sin(el)))
        xx=xx*perspective; yy=yy*perspective
        pos=np.column_stack((xx*np.cos(roll)-yy*np.sin(roll),xx*np.sin(roll)+yy*np.cos(roll)))
        # 同一镜头同时投影所有顶点，只整体缩放。
        lo=pos.min(axis=0); hi=pos.max(axis=0)
        return (pos-(lo+hi)/2)*(tw/(hi[0]-lo[0])*zoom)+[12+tw/2+dx,12+th/2+dy]
    def raster(params):
        return silhouette(project(params),faces,*observed.shape)
    def iou(out):return float(np.count_nonzero(out&observed)/np.count_nonzero(out|observed))
    def cost(params):return -iou(raster(params))
    # 用同一视角中能辨出的正面朝向，保留正反两种朝向来核查。
    orientations=([-90,90] if row==101 else [0,90,180,-90])
    best=None
    for az in orientations:
        limits=[(az-18,az+18),(23,37),(-5,5),(.94,1.07),(-4,4),(-5,5),(2.4,18)]
        result=differential_evolution(cost,limits,seed=32,popsize=5,maxiter=19,tol=.0004,polish=False)
        shape=raster(result.x); n=iou(shape)
        if best is None or n>best[0]:best=(n,result.x.tolist(),shape)
    n,params,shape=best
    source=Image.open(WORK/(stem+'.webp')).convert('RGB')
    crop=source.crop(tuple(checks['box'])).resize((tw*3,th*3),Image.Resampling.LANCZOS)
    display=np.full((observed.shape[0]*3,observed.shape[1]*3,3),255,dtype='uint8');display[36:36+th*3,36:36+tw*3]=np.asarray(crop)
    for mask,color in [(observed,(22,112,207)),(shape,(207,55,28))]:
        con,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE);cv2.drawContours(display,[c*3 for c in con],-1,color,2,cv2.LINE_AA)
    Image.fromarray(display).save(WORK/(stem+'-model.jpg'),quality=92)
    return dict(id=photo,attempt=run,row=row,model=glb,iou=round(n,4),yaw=round(params[0],2),elevation=round(params[1],2),roll=round(params[2],2),distanceInWidths=round(params[6],2))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--run',type=int,default=1)
    parser.add_argument('ids',nargs='*')
    args=parser.parse_args()
    for case in CASES:
        if args.ids and case[0] not in args.ids: continue
        result=measure(*case,args.run)
        (WORK/(case[0]+'-r'+str(args.run)+'-model.json')).write_text(json.dumps(result,indent=2),encoding='utf8')
        print(result,flush=True)
