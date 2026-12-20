import os,secrets,sqlite3,time,threading,urllib.request,urllib.parse

from datetime import datetime
from flask import Flask,request,session,abort,send_file
os.umask(0o077)
from settings import root
key=root/'admin.txt'
if not key.exists():key.write_text(secrets.token_urlsafe(24))
app=Flask(__name__,static_folder=None)
app.secret_key=secrets.token_bytes(32)
app.config.update(SESSION_COOKIE_NAME='watch_admin',SESSION_COOKIE_SAMESITE='Strict',MAX_CONTENT_LENGTH=2500000,PERMANENT_SESSION_LIFETIME=28800)
host='127.0.0.1:8741'
sessions={}
def db():
    c=sqlite3.connect(root/'events.db')
    c.row_factory=sqlite3.Row
    return c
with db() as c:c.execute("create table if not exists events(id integer primary key, cam integer, stamp text, score real, verdict text default '', tg text)")
@app.before_request
def guard():
    if request.host!=host:abort(403)
    if request.method=='POST' and (request.headers.get('Origin')!='http://'+host or request.headers.get('X-Watch')!='1'):abort(403)
    if request.path not in ('/','/login') and sessions.get(session.get('admin'),0)<=time.time():abort(401)
@app.after_request
def headers(r):
    r.headers.update({'Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors http://127.0.0.1:5173; form-action 'self'",'Permissions-Policy':'camera=(self), microphone=()'})
    return r
@app.get('/')
def home():return send_file('panel.html' if sessions.get(session.get('admin'),0)>time.time() else 'login.html')
@app.post('/login')
def login():
    if not secrets.compare_digest(request.data,key.read_bytes().strip()):abort(401)
    session['admin']=secrets.token_urlsafe(32)
    sessions[session['admin']]=time.time()+28800
    session.permanent=True
    return 'ok'
@app.post('/logout')
def logout():
    sessions.pop(session.get('admin'),None)
    session.clear()
    return 'ok'
@app.get('/events')
def events():
    with db() as c:return [dict(r) for r in c.execute("select * from events order by id desc")]
@app.post('/review/<int:i>')
def review(i):
    v=request.data.decode()
    if v not in ('Подтверждено','Ложная тревога'):abort(400)
    with db() as c:c.execute("update events set verdict=? where id=? and verdict='' ",(v,i))
    return 'ok'
token=os.getenv('TG_TOKEN')
chat=os.getenv('TG_CHAT_ID')
def notify(i,cam,t):
    try:
        data=urllib.parse.urlencode(dict(chat_id=chat,text=f'Возможная драка · Камера {cam} · {t}. Требуется проверка.')).encode()
        with urllib.request.urlopen('https://api.telegram.org/bot'+token+'/sendMessage',data,timeout=8) as r:r.read()
        status='доставлено в Telegram'
    except Exception:status='ошибка Telegram'
    with db() as c:c.execute('update events set tg=? where id=?',(status,i))
lock=threading.Lock()
history={}
def detect(cam,score,limit,now,run):
    previous,count,last,old=history.get(cam,(-100,0,-100,run))
    count=(count if now-previous<5 and old==run else 0)+1 if score>=limit else 0
    fire=count>=3 and now-last>=45
    history[cam]=(now,0 if fire else count,now if fire else last,run)
    return fire
@app.post('/clip/<int:cam>')
def clip(cam):
    limit=request.args.get('limit',90,type=int)
    if not 1<=cam<=64 or not 75<=limit<=99 or len(request.data)!=16*224*224*3:abort(400)
    with lock:
        score=predict(request.data)
        fire=detect(cam,score,limit,time.monotonic(),request.args.get('run'))
        if fire:
            t=datetime.now().astimezone().isoformat(timespec='seconds')
            with db() as c:
                i=c.execute('insert into events(cam,stamp,score,tg) values(?,?,?,?)',(cam,t,score,'отправка' if token and chat else '')).lastrowid
            if token and chat:threading.Thread(target=notify,args=(i,cam,t),daemon=True).start()
    return dict(score=round(score,1),fire=fire,device=device)
def load():
    global torch,model,device,mean,std
    import torch
    from transformers import VideoMAEForVideoClassification
    torch.set_num_threads(4)
    device='mps' if torch.backends.mps.is_available() else 'cpu'
    model=VideoMAEForVideoClassification.from_pretrained(str(root/'model'),local_files_only=True,use_safetensors=True).eval().to(device)
    assert model.config.id2label[0]=='Fight'
    mean=torch.tensor([.485,.456,.406],device=device)
    std=torch.tensor([.229,.224,.225],device=device)
    print('VideoMAE',device,flush=True)
def predict(data):
    with torch.inference_mode():
        x=torch.frombuffer(bytearray(data),dtype=torch.uint8).reshape(1,16,224,224,3).to(device)
        return 100*model(((x/255.-mean)/std).permute(0,1,4,2,3)).logits.softmax(-1)[0,0].item()
import ptz
app.add_url_rule("/ptz","ptz",ptz.control,methods=["POST"])
import hall
app.add_url_rule("/hall","hall",hall.frame)
from ipcamera import frame
app.add_url_rule('/office','office',frame)
if __name__=='__main__':
    from waitress import serve
    load()
    serve(app,host='127.0.0.1',port=8741,max_request_body_size=2500000,inbuf_overflow=3000000)
