import sys, json, subprocess, cv2, numpy as np, os
def lines(img):
    th = cv2.adaptiveThreshold(img,255,cv2.ADAPTIVE_THRESH_MEAN_C,cv2.THRESH_BINARY_INV,25,15)
    h = cv2.morphologyEx(th, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT,(300,1)))
    v = cv2.morphologyEx(th, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT,(1,200)))
    return th,h,v
def groups(proj, thr):
    idx = np.where(proj>thr)[0]
    out=[]; 
    for i in idx:
        if out and i-out[-1][1]<=3: out[-1][1]=i
        else: out.append([i,i])
    return [ (a+b)//2 for a,b in out]
def run(path):
    img = cv2.imread(path, cv2.IMREAD_GRAYSCALE)
    th,h,v = lines(img)
    rows = groups(h.sum(1)/255, 600)
    cols = groups(v.sum(0)/255, 600)
    clean = 255 - cv2.subtract(th, cv2.dilate(cv2.add(h,v), np.ones((5,5),np.uint8)))
    res=[]
    for r0,r1 in zip(rows[:-1],rows[1:]):
        if r1-r0<25: continue
        cells=[]
        for c0,c1 in zip(cols[:-1],cols[1:]):
            if c1-c0<60: continue
            crop = clean[r0+4:r1-3, c0+5:c1-4]
            if (crop<128).sum()<30: cells.append(''); continue
            crop = cv2.copyMakeBorder(crop,20,20,20,20,cv2.BORDER_CONSTANT,value=255)
            fn='/tmp/cell_%d.png'%os.getpid(); cv2.imwrite(fn,crop)
            psm = '7' if (r1-r0) < 80 else '6'
            t = ' '.join(subprocess.run(['tesseract',fn,'-','--psm',psm],capture_output=True,text=True).stdout.split())
            cells.append(t)
        res.append({'y':int(r0),'cells':cells})
    return {'rows':len(rows),'cols':[int(c) for c in cols],'data':res}
if __name__=='__main__':
    out={}
    for p in sys.argv[1:]:
        out[os.path.basename(p)]=run(p)
        print(p, file=sys.stderr)
    json.dump(out, sys.stdout, indent=0)
