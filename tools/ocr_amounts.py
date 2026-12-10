import sys, json, subprocess, cv2, numpy as np, os
sys.path.insert(0, os.path.dirname(__file__))
from ocr_table import lines, groups
out={}
for path in sys.argv[1:]:
    img = cv2.imread(path, cv2.IMREAD_GRAYSCALE)
    th,h,v = lines(img)
    rows = groups(h.sum(1)/255, 600); cols = groups(v.sum(0)/255, 600)
    clean = 255 - cv2.subtract(th, cv2.dilate(cv2.add(h,v), np.ones((5,5),np.uint8)))
    c0,c1 = cols[-2], cols[-1]
    res={}
    for r0,r1 in zip(rows[:-1],rows[1:]):
        if r1-r0<25: continue
        crop = clean[r0+4:r1-3, c0+5:c1-4]
        if (crop<128).sum()<30: continue
        crop = cv2.resize(crop,None,fx=2,fy=2,interpolation=cv2.INTER_CUBIC)
        crop = cv2.copyMakeBorder(crop,30,30,30,30,cv2.BORDER_CONSTANT,value=255)
        fn='/tmp/amt_%d.png'%os.getpid(); cv2.imwrite(fn,crop)
        t = subprocess.run(['tesseract',fn,'-','--psm','7','-c','tessedit_char_whitelist=0123456789,'],capture_output=True,text=True).stdout.strip()
        res[int(r0)]=t
    out[os.path.basename(path)]=res
json.dump(out, sys.stdout)
