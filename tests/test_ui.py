# Mock OBS: start.aspx only works if no other request interleaves with the menu flow.
import sys; sys.stdout.reconfigure(encoding='utf-8')
import time, threading, functools, http.server
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
import os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{srv.server_port}/"
HOME = '<a href="/oibs/std/start.aspx?gkm=dep">Bölüm Ders Programı</a><span id="lblOgrenciAdSoyad">Test Kisi</span>'
DEP = '<form><input type="hidden" name="__VIEWSTATE" value="x"></form><select id="cmbProgram" name="cmbProgram"><option value="1" selected>P</option></select><select id="cmbSinif" name="cmbSinif"><option value="1" selected>1</option></select>'
LESSON = '<table id="grd0"><tr><th>Saat</th><th>Kod</th><th>Ad</th><th>Derslik</th><th>Hoca</th></tr><tr><td>09:00-10:00</td><td>AB1 (1)</td><td>Ders A</td><td>D1</td><td>H</td></tr></table>'
ATT = '<select id="cmbDonemler"><option value="1" selected>D1</option><option value="2">D2</option></select><table id="grd"><tr><th>Ders Kodu</th><th>Ders</th></tr><tr><td>C1</td><td>YOKLAMA</td></tr></table>'
CAL = '<table id="grdT"><tr><th>Takvim Adı</th></tr><tr><td>TAKVIM-ICERIK</td></tr></table>'
st = {}
def reset(**k):
    st.clear(); st.update(overview_until=0, dep_fail=0, dep_empty=False, dep_hits=0, delay={}, inflight=0); st.update(k)
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    def page_for(slow_overview):
        ctx = b.new_context(); pg = ctx.new_page(); pg.set_default_timeout(5000); pg.set_default_navigation_timeout(20000)
        held = []
        def handle(route):
            path = urlparse(route.request.url).path
            h = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"*","Access-Control-Expose-Headers":"*","Content-Type":"text/html; charset=utf-8"}
            if route.request.method == "OPTIONS": return route.fulfill(status=204, headers=h)
            code, body = 200, "<p></p>"
            if path.endswith("index.aspx"): body = HOME
            elif path.endswith("start.aspx") or path.endswith("time_table_dep.aspx"):
                st["dep_hits"] += 1
                busy = slow_overview and not st.get("released")
                if path.endswith("dep.aspx") and route.request.method == "GET": code, body = 500, "<h1>Hata</h1>"
                elif busy or st["dep_hits"] <= st["dep_fail"]: code, body = 500, "<h1>Hata</h1>"
                else: body = DEP + ("" if st["dep_empty"] else LESSON)
            elif path.endswith("ders_yoklama_durum.aspx"): body = ATT
            elif path.endswith("akademik_takvim.aspx"): body = CAL
            elif path.endswith("not_listesi_op.aspx") and slow_overview and not st.get("released"):
                held.append((route, h)); return
            h["X-OBS-Final-Url"] = path
            if path in st["delay"]: held.append((route, h, body)); return
            route.fulfill(status=code, headers=h, body=body)
        pg.route("http://127.0.0.1:8799/**", handle)
        pg.add_init_script("sessionStorage.setItem('obs_cookies','a=b');sessionStorage.setItem('obs_authenticated','1')")
        pg.goto(BASE); pg.wait_for_selector("#category-hub:not(.hidden)")
        return pg, held
    res = []
    def check(n, ok, info=""): res.append(ok); print("PASS" if ok else "FAIL", n, info)
    opencat = lambda pg, k: pg.evaluate("k=>document.querySelector(`.category-card[data-category=${k}]`).click()", k)
    txt = lambda pg, s: pg.evaluate("s=>document.querySelector(s).innerText", s)
    vis = lambda pg, s: pg.evaluate("s=>!document.querySelector(s).classList.contains('hidden')", s)

    if (sys.argv[1:] or ['transitions'])[0]=='transitions':
        reset(); pg, held = page_for(False); pg.wait_for_timeout(500)
        opencat(pg, "calendar"); pg.wait_for_function("document.querySelector('#module-content').innerText.includes('TAKVIM')")
        A = "/oibs/std/ders_yoklama_durum.aspx"; st["delay"][A] = 1
        opencat(pg, "attendance"); pg.wait_for_timeout(300)
        check("2a old content gone while new page loads", "TAKVIM" not in txt(pg, "#module-content") and vis(pg, "#module-loading"))
        pg.click("[data-lang=en]"); pg.wait_for_timeout(100)
        check("2b language switch does not bring old content back", "TAKVIM" not in txt(pg, "#module-content")); pg.click("[data-lang=tr]")
        # leave the pending page, open another slow one, then let the old one finish
        C = "/oibs/std/st_akademik_takvim.aspx"; st["delay"][C] = 1
        opencat(pg, "calendar"); pg.wait_for_timeout(200)
        r, h, body = held.pop(0); r.fulfill(status=200, headers=h, body=body); pg.wait_for_timeout(300)
        check("2c stale response keeps new page loading", vis(pg, "#module-loading") and "YOKLAMA" not in txt(pg, "#module-content"))
        r, h, body = held.pop(0); r.fulfill(status=200, headers=h, body=body); pg.wait_for_timeout(300)
        check("2d new content shown, loading closed", "TAKVIM" in txt(pg, "#module-content") and not vis(pg, "#module-loading"))
        st["delay"].clear(); opencat(pg, "attendance"); pg.wait_for_timeout(300); st["delay"][A] = 1
        pg.select_option("#semester-select", "2"); pg.wait_for_timeout(200)
        check("2e term change keeps dimmed content", "YOKLAMA" in txt(pg, "#module-content"))
    else:
        reset(); pg, held = page_for(True); opencat(pg, "departmentSchedule"); pg.wait_for_timeout(500)
        st["released"] = True
        for r, h in held: r.fulfill(status=200, headers=h, body="<p></p>")
        pg.wait_for_timeout(1000)
        check("3a opened while overview still loading", "Ders A" in txt(pg, "#module-content"), repr(txt(pg, "#status-banner")))
        reset(dep_fail=1); pg, _ = page_for(False); pg.wait_for_timeout(500); opencat(pg, "departmentSchedule"); pg.wait_for_timeout(1000)
        check("3b one OBS error is retried", "Ders A" in txt(pg, "#module-content"), repr(txt(pg, "#status-banner")))
        reset(dep_fail=99); pg, _ = page_for(False); pg.wait_for_timeout(500); opencat(pg, "departmentSchedule"); pg.wait_for_timeout(1000)
        check("3c lasting OBS error is not shown as 0 lessons", "0 ders" not in txt(pg, "#module-count") and "hata" in txt(pg, "#status-banner").lower() and st["dep_hits"] <= 3, repr(txt(pg, "#status-banner")) + f" hits={st['dep_hits']}")
        reset(dep_empty=True); pg, _ = page_for(False); pg.wait_for_timeout(500); opencat(pg, "departmentSchedule"); pg.wait_for_timeout(1000)
        check("3d truly empty timetable says empty, without a warning", "bulunamadı" in txt(pg, "#module-content") and not vis(pg, "#status-banner"))
    b.close()
print(sum(res), "/", len(res)); sys.exit(0 if all(res) else 1)
