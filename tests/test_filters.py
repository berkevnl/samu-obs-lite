# Synthetic department timetable with term/program/class; changing program resets class, like OBS.
import sys; sys.stdout.reconfigure(encoding='utf-8')
import threading, functools, http.server
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright
import os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
srv=http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Q,directory=ROOT))
threading.Thread(target=srv.serve_forever,daemon=True).start()
st={}
def sel(i,vals,cur): return f'<select id="{i}" name="{i}">'+"".join(f'<option value="{v}"{" selected" if v==cur else ""}>{i}{v}</option>' for v in vals)+"</select>"
def pagehtml(t,p,c):
    les=st.get("body","") if (t,p,c)==st.get("empty") else f'<table id="grd0"><tr><th>Saat</th><th>K</th><th>A</th><th>D</th><th>H</th></tr><tr><td>09:00-10:00</td><td>X (1)</td><td>DERS-{t}-{p}-{c}</td><td>D</td><td>H</td></tr></table>'
    return f'<form><input type="hidden" name="__VIEWSTATE" value="{t}|{p}|{c}"></form>'+sel("cmbDonemler","12",t)+sel("cmbProgram","12",p)+sel("cmbSinif","1234",c)+les
def handle(route):
    r=route.request; path=urlparse(r.url).path; code,body=200,"<p></p>"
    if path.endswith("index.aspx"): body='<a href="/oibs/std/start.aspx?gkm=dep">Bölüm Ders Programı</a>'
    elif path.endswith("start.aspx"):
        st["ready"]=True; st["gets"]+=1; body=pagehtml("1","1","1")
    elif path.endswith("time_table_dep.aspx"):
        st["posts"]+=1
        if st["fail"]>0:
            st["fail"]-=1; st["ready"]=False
        if not st["ready"]: code,body=500,"<h1>Hata</h1>"
        else:
            q={k:v[0] for k,v in parse_qs(r.post_data or "").items()}
            t,p,c=q["__VIEWSTATE"].split("|"); np=q.get("cmbProgram",p)
            c="1" if np!=p or q["__EVENTTARGET"]=="cmbProgram" else q.get("cmbSinif",c)
            body=pagehtml(q.get("cmbDonemler",t),np,c)
            if st.get("broken",0)>0: st["broken"]-=1; body=st["page"]
    route.fulfill(status=code,body=body,headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"*","Access-Control-Expose-Headers":"*","Content-Type":"text/html; charset=utf-8","X-OBS-Final-Url":path})
res=[]
def check(n,ok,i=""): res.append(ok); print("PASS" if ok else "FAIL",n,i)
with sync_playwright() as p:
    b=p.chromium.launch(channel="chrome")
    def start(**k):
        st.clear(); st.update(ready=False,fail=0,posts=0,gets=0,**k)
        pg=b.new_context().new_page(); pg.set_default_timeout(5000); pg.set_default_navigation_timeout(20000); pg.route("http://127.0.0.1:8799/**",handle)
        pg.add_init_script("sessionStorage.setItem('obs_cookies','a=b');sessionStorage.setItem('obs_authenticated','1')")
        pg.goto(f"http://127.0.0.1:{srv.server_port}/"); pg.wait_for_selector("#category-hub:not(.hidden)"); pg.wait_for_timeout(300)
        pg.evaluate("document.querySelector('.category-card[data-category=departmentSchedule]').click()"); pg.wait_for_function("document.querySelector('#module-content').innerText.includes('DERS-1-1-1')")
        return pg
    def pick(pg,s,v): pg.select_option(s,v); pg.wait_for_timeout(500)
    T="#semester-select"; P="[data-filter-name=cmbProgram]"; C="[data-filter-name=cmbSinif]"
    def state(pg): return pg.evaluate("([t,p,c])=>({sel:[t,p,c].map(s=>document.querySelector(s)?.value).join('-'),text:document.querySelector('#module-content').innerText.match(/DERS-[\\d-]+/)?.[0]||'',banner:document.querySelector('#status-banner').innerText})",[T,P,C])
    def expect(n,pg,want):
        s=state(pg); check(n,s["sel"]==want and s["text"]=="DERS-"+want and not s["banner"],s)
    PART=(sys.argv[1:] or ["all"])[0]
    if PART in ("all","selection"):
        pg=start(); pick(pg,T,"2"); pick(pg,P,"2"); pick(pg,C,"3"); expect("5a normal selection",pg,"2-2-3")
        st["fail"]=1; pick(pg,C,"4"); expect("5b class kept after an error",pg,"2-2-4")
        st["fail"]=1; pick(pg,T,"1"); expect("5c term change kept, program/class kept",pg,"1-2-4")
        pick(pg,T,"2"); st["fail"]=1; pick(pg,P,"1"); expect("5d program kept (class resets as in OBS)",pg,"2-1-1")
        pick(pg,C,"2"); before=st["posts"]; st["fail"]=99; pick(pg,C,"3"); s=state(pg)
        check("5e lasting error: message, bounded retries, selection kept","hata" in s["banner"] and st["posts"]-before==2 and s["sel"]=="2-1-3" and s["text"]=="",s)
        st["fail"]=0; st["ready"]=True; pick(pg,C,"4"); expect("5f works again after a lasting error",pg,"2-1-4")
    if PART in ("all","empty"):
        # A class without lessons is a valid answer; only unreadable content is a warning.
        HEAD='<tr><th>Saat</th><th>K</th><th>A</th><th>D</th><th>H</th></tr>'
        EMPTY="haftalık ders programı bulunamadı"
        def empty_case(n,body,warn):
            pg=start(empty=("1","1","3"),body=body); before=st["posts"]; pick(pg,C,"3"); s=state(pg)
            text=pg.evaluate("document.querySelector('#module-content').innerText")
            check(n,s["sel"]=="1-1-3" and s["text"]=="" and EMPTY in text and bool(s["banner"])==warn and st["posts"]-before==1,s)
            return pg
        pg=empty_case("5g empty class, no day tables: no warning","",False)
        pick(pg,C,"4"); expect("5h lessons shown after an empty class",pg,"1-1-4")
        empty_case("5i empty class, header-only day table: no warning",f'<table id="grd0">{HEAD}</table>',False)
        empty_case("5j empty class, 'no records' row: no warning",f'<table id="grd0">{HEAD}<tr><td colspan="5">Kayıt bulunamadı</td></tr></table>',False)
        empty_case("5k unreadable rows keep the warning",f'<table id="grd0">{HEAD}<tr><td>09:00</td><td>X</td></tr></table>',True)
    if PART in ("all","broken"):
        # Pages without the real program/class selectors must never pass as an empty timetable.
        FORM='<form><input type="hidden" name="__VIEWSTATE" value="9|9|9"></form>'
        OTHER=FORM+sel("cmbDil","12","1")
        pg=start(page=OTHER,broken=1); pick(pg,C,"3"); expect("5l unrelated select once: retried, selection kept",pg,"1-1-3")
        pg=start(page=OTHER,broken=99); pick(pg,C,"3"); s=state(pg)
        check("5m unrelated select, lasting: error, not empty","döndürmedi" in s["banner"] and s["sel"]=="1-1-3" and st["posts"]==2,s)
        st["broken"]=0; pick(pg,C,"4"); expect("5n works again after the broken page",pg,"1-1-4")
        pg=start(page=FORM+sel("cmbProgram","12","1")+sel("cmbDil","12","1"),broken=99); pick(pg,C,"3"); s=state(pg)
        check("5o class selector missing: warning, not empty",bool(s["banner"]),s)
        pg=start(page=FORM+sel("cmbProgram","","")+sel("cmbSinif","",""),broken=99); pick(pg,C,"3"); s=state(pg)
        check("5p selectors without options: warning, not empty",bool(s["banner"]),s)
    b.close()
print(sum(res),"/",len(res)); sys.exit(0 if all(res) else 1)
