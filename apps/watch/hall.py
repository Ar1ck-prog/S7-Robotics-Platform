from flask import request,Response
import subprocess,threading,time,hashlib
from settings import root
lock=threading.Lock()
worker=None
latest=(0,b'')
last=0
def stream():
    global latest,worker
    proc=None
    try:
        proc=subprocess.Popen([str(root/'hall')],stdout=subprocess.PIPE)
        previous=None
        while time.monotonic()-last<3:
            header=proc.stdout.read(4)
            if len(header)!=4:break
            size=int.from_bytes(header,'big')
            if not 0<size<3000000:break
            data=proc.stdout.read(size)
            if len(data)!=size:break
            digest=hashlib.sha256(data).digest()
            if digest!=previous:
                latest=time.monotonic(),data
                previous=digest
    finally:
        if proc:
            if proc.poll() is None:proc.terminate()
            proc.wait()
            proc.stdout.close()
        time.sleep(1)
        with lock:
            worker=None
            latest=(0,b'')
def frame():
    global worker,last
    if request.headers.get('X-Watch')!='1':return '',403
    with lock:
        last=time.monotonic()
        if worker is None:
            worker=threading.Thread(target=stream,daemon=True)
            worker.start()
        stamp,data=latest
    if not data or last-stamp>1.5 or request.args.get('prev')==str(stamp):return '',204
    return Response(data,mimetype='image/jpeg',headers={'X-Frame':str(stamp)})
