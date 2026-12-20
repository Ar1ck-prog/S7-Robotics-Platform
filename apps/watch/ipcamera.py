import io,threading,time,av
from flask import Response,request
import os
URL=os.environ.get('WATCH_RTSP','')
guard=threading.Lock()
worker=None
last_request=0
latest=(0,b'')
def capture():
    global latest,worker
    while True:
        with guard:
            if time.monotonic()-last_request>5:
                latest=(0,b'')
                worker=None
                return
        try:
            with av.open(URL,options={'rtsp_transport':'tcp','allowed_media_types':'video','timeout':'5000000','analyzeduration':'400000','probesize':'100000'},timeout=(7,5)) as stream:
                for frame in stream.decode(video=0):
                    now=time.monotonic()
                    if now-last_request>5:break
                    if now-latest[0]<0.06:continue
                    out=io.BytesIO()
                    frame.reformat(width=1280,height=720,format='rgb24').to_image().save(out,'JPEG',quality=82)
                    latest=(now,out.getvalue())
        except Exception as e:
            print('RTSP',type(e).__name__,flush=True)
            time.sleep(2)
def frame():
    global last_request,worker
    if not URL:return "",503
    if request.headers.get('X-Watch')!='1':return '',403
    with guard:
        last_request=time.monotonic()
        if worker is None:
            worker=threading.Thread(target=capture,daemon=True)
            worker.start()
        stamp,data=latest
    if not data or time.monotonic()-stamp>2:return '',204
    if str(stamp)==request.args.get('prev'):return '',204
    return Response(data,mimetype='image/jpeg',headers={'X-Frame':str(stamp)})
