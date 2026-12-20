import tempfile,os
_test=tempfile.TemporaryDirectory()
os.environ["WATCH_DATA"]=_test.name
os.environ["WATCH_PTZ"]="http://localhost.invalid/onvif"
import server as s
from pathlib import Path
with tempfile.TemporaryDirectory(dir=s.root) as tmp:
    assert s.root==Path(_test.name)
    c=s.app.test_client()
    base='http://'+s.host
    def post(path,body=b'',origin=base):
        return c.post('/'+path,base_url=base,data=body,headers={'Origin':origin,'X-Watch':'1'}).status_code
    def events():return c.get('/events',base_url=base)
    for route in ("/hall","/office"):
        assert c.get(route,base_url=base).status_code==401
    assert events().status_code==401
    assert post('clip/1')==401
    assert post('login',s.key.read_bytes(),'https://example.com')==403
    assert post('login',b'no')==401
    assert post('login',s.key.read_bytes())==200
    assert post('clip/1')==400
    assert post('clip/65')==400
    assert post('logout')==200 and events().status_code==401
    for t,score,fire in [(0,95,False),(1,80,False),(2,95,False),(3,95,False),(4,95,True),(5,95,False),(6,95,False),(7,95,False),(60,95,False)]:
        assert s.detect(1,score,90,t,'a')==fire
    assert not s.detect(2,99,90,61,'a')
    assert not s.detect(1,99,90,61,'b')
    print('Access, validation, threshold, cooldown, isolation PASS')
    from unittest.mock import patch
    assert post('ptz',b'up')==401
    assert post('login',s.key.read_bytes())==200
    assert post('ptz',b'up','http://127.0.0.1:5173')==403
    assert post('ptz',b'unknown')==400
    with patch.object(s.ptz,'soap') as call:
        assert post('ptz',b'left')==204
        assert [item.args[0] for item in call.call_args_list]==['ContinuousMove','Stop']
        assert 'PT0.35S' in call.call_args_list[0].args[1]
        call.side_effect=[ValueError(),None]
        assert post('ptz',b'right')==502 and call.call_args.args[0]=='Stop'
    print('PTZ access, bounds, automatic stop and error handling PASS')
