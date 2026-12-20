"""Short, bounded ONVIF moves for the center camera only."""
from threading import Lock, Event
from xml.etree import ElementTree as ET
import requests
from flask import request

import os
from xml.sax.saxutils import escape
endpoint = os.environ.get('WATCH_PTZ','')
profile = escape(os.environ.get('WATCH_PROFILE','PROFILE_000'))
namespace = 'http://www.onvif.org/ver20/ptz/wsdl'
directions = {'left':(-.35,0,0),'right':(.35,0,0),'up':(0,.35,0),
              'down':(0,-.35,0),'in':(0,0,.25),'out':(0,0,-.25)}
moving = Lock()
cancel = Event()

def soap(action, body):
    envelope = f'''<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"
    xmlns:p="{namespace}" xmlns:t="http://www.onvif.org/ver10/schema">
    <s:Body><p:{action}><p:ProfileToken>{profile}</p:ProfileToken>{body}</p:{action}></s:Body></s:Envelope>'''
    with requests.Session() as client:
        client.trust_env=False
        response=client.post(endpoint,data=envelope,timeout=(1,1.5),allow_redirects=False,
            headers={'Content-Type':f'application/soap+xml; charset=utf-8; action="{namespace}/{action}"'})
    response.raise_for_status()
    if ET.fromstring(response.content).find('.//{*}'+action+'Response') is None:
        raise ValueError('Unexpected PTZ response')

def stop():
    soap('Stop','<p:PanTilt>true</p:PanTilt><p:Zoom>true</p:Zoom>')

def control():
    if not endpoint:return "",503
    cmd=request.get_data()
    if len(cmd)>5 or not cmd.isascii():return '',400
    cmd=cmd.decode()
    try:
        if cmd=='stop':
            cancel.set()
            stop()
            return '',204
        if cmd not in directions:return '',400
        if not moving.acquire(False):return '',409
        try:
            cancel.clear()
            x,y,z=directions[cmd]
            velocity=f'<t:Zoom x="{z}"/>' if z else f'<t:PanTilt x="{x}" y="{y}"/>'
            try:
                soap('ContinuousMove',f'<p:Velocity>{velocity}</p:Velocity><p:Timeout>PT0.35S</p:Timeout>')
                cancel.wait(.25)
            finally:
                stop()
        finally:
            moving.release()
        return '',204
    except (requests.RequestException,ET.ParseError,ValueError):
        return '',502
