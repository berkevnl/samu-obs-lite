# Synthetic data only; fresh isolated browser, all proxy traffic mocked.
import sys; sys.stdout.reconfigure(encoding='utf-8')
import threading, functools, http.server
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
import os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
srv=http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Q,directory=ROOT))
threading.Thread(target=srv.serve_forever,daemon=True).start()
def grid(n, trailing=True, extra="", gid="grdGenel"):
    e="<th></th>" if trailing else ""; d="<td></td>" if trailing else ""
    rows="".join(f"<tr><td>TST{i}</td><td>Ders {i}</td><td>teorik:{i} uygulama:0</td>{d}</tr>" for i in range(n))
    return f'<table id="{gid}"><tr><th>Ders Kodu</th><th>Ders Adı</th><th>Devamsızlık</th>{e}</tr>{rows}{extra}</table>'
PAGER='<tr><td colspan="4"><select id="grdGenel_cmb_PageSelector"><option selected>1</option></select></td></tr>'
SEM=lambda s:'<select id="cmbDonemler">'+"".join(f'<option value="{v}"{" selected" if v==s else ""}>{l}</option>' for v,l in(("1","Güz"),("2","Bahar")))+"</select>"
INFO='<table id="x"><tr><th>Açıklama</th></tr><tr><td>Not</td></tr></table>'
state={}
def handle(route):
    r=route.request; path=urlparse(r.url).path; body="<p></p>"
    if path.endswith("index.aspx"): body='<span id="lblOgrenciAdSoyad">Test Kisi</span>'
    elif path.endswith("yoklama_durum.aspx"):
        s="2" if "cmbDonemler=2" in (r.post_data or "") else "1"
        body=SEM(s)+(state.get("att") or grid(9 if s=="2" else 8,extra=PAGER))
    elif path.endswith("ogr_danisman.aspx"): body=state["adv"]
    route.fulfill(status=200,body=body,headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"*","Access-Control-Expose-Headers":"*","Content-Type":"text/html; charset=utf-8","X-OBS-Final-Url":path})
res=[]
def check(n,ok,i=""): res.append(ok); print("PASS" if ok else "FAIL",n,i)
ADV='<span id="lblAdSoyad">Ornek Danisman</span><span id="lblFakAd">F</span><span id="lblBolum">B</span><span id="lblProgram">P</span>'
with sync_playwright() as p:
    b=p.chromium.launch(channel="chrome"); pg=b.new_page(); pg.set_default_timeout(5000); pg.set_default_navigation_timeout(20000); state["adv"]=ADV
    errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
    pg.route("http://127.0.0.1:8799/**",handle)
    pg.add_init_script("sessionStorage.setItem('obs_cookies','a=b');sessionStorage.setItem('obs_authenticated','1')")
    pg.goto(f"http://127.0.0.1:{srv.server_port}/"); pg.wait_for_selector("#category-hub:not(.hidden)")
    def op(k):
        pg.evaluate("k=>document.querySelector(`.category-card[data-category=${k}]`).click()",k); pg.wait_for_timeout(300)
    info=lambda:pg.evaluate("({count:document.querySelector('#module-count').innerText,rows:[...document.querySelectorAll('#module-content tbody tr')].map(r=>r.innerText.trim()),text:document.querySelector('#module-content').innerText})")
    op("attendance"); i=info(); check("1a Güz 8",i["count"]=="8 kayıt" and len(i["rows"])==8 and "Teorik: 1 | Uygulama: 0" in i["text"],(i["count"],len(i["rows"]),i["rows"][-1]))
    pg.select_option("#semester-select","2"); pg.wait_for_timeout(300); i=info(); check("1b Bahar 9",i["count"]=="9 kayıt" and len(i["rows"])==9,(i["count"],len(i["rows"]),i["rows"][-1]))
    for n,html,want,shown in [
      ("1c no pager",grid(8),"8 kayıt",8),("1d no trailing column",grid(8,False),"8 kayıt",8),
      ("1e total row stays visible, not counted",grid(8,extra='<tr><td colspan="2">Toplam</td><td>28</td><td></td></tr>'),"8 kayıt",9),
      ("1f second info table not counted",grid(8)+'<table id="x"><tr><th>Açıklama</th></tr><tr><td>Not</td></tr></table>',"8 kayıt",9),
      ("1g unknown headers fall back to rows",'<table id="y"><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>',"1 kayıt",1),
      ("1h no courses, only a total row",grid(0,extra='<tr><td colspan="2">Toplam</td><td>0</td><td></td></tr>'),"0 kayıt",1),
      ("1i no courses, only a note row",grid(0,False,'<tr><td colspan="3">Kayıt bulunamadı</td></tr>'),"0 kayıt",1),
      ("1j empty course table next to an info table",grid(0)+INFO,"0 kayıt",1),
      ("1k unknown headers, several rows",'<table id="y"><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr></table>',"2 kayıt",2),
      ("1l header and row widths differ",'<table id="z"><tr><th>Ders Kodu</th><th colspan="2">Devamsızlık</th></tr><tr><td>TST1</td><td>1</td><td>2</td></tr><tr><td>TST2</td><td>0</td><td>0</td></tr><tr><td>Toplam</td><td>1</td><td>2</td></tr></table>',"2 kayıt",3)]:
        state["att"]=html; op("attendance"); i=info(); check(n,i["count"]==want and len(i["rows"])==shown,(i["count"],len(i["rows"])))
    card="document.querySelector('.category-card[data-category=advisor]').innerText"
    t=pg.evaluate(card.replace("innerText","textContent")); check("4a card does not promise contact details","iletişim" not in t," ".join(t.split()))
    pg.click("[data-lang=en]"); t=pg.evaluate(card.replace("innerText","textContent")); check("4b English card","contact" not in t.lower() and "danışman" not in t.lower()," ".join(t.split())); pg.click("[data-lang=tr]")
    op("advisor"); i=info(); check("4c no empty contact rows","Ornek Danisman" in i["text"] and "Telefon" not in i["text"])
    state["adv"]=ADV+'<span id="lblTel">000</span><span id="lblEposta">test@example.invalid</span>'
    op("advisor"); i=info(); check("4d contact shown when OBS sends it","000" in i["text"] and "test@example.invalid" in i["text"])
    check("no page errors",not errs,errs); b.close()
print(sum(res),"/",len(res)); sys.exit(0 if all(res) else 1)
