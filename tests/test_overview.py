# Student card: headings and menu links ("Dönem Ortalamaları", "Bölüm Ders Programı") must not be read as values.
import sys; sys.stdout.reconfigure(encoding='utf-8')
import functools, http.server, os, threading
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
CASES = [
    ("6a heading is not a term", "<h3><span>Dönem Ortalamaları</span></h3>", ""),
    ("6b real term after the heading", "<span>Dönem Ortalamaları</span><p>Aktif Dönem: 2026-2027 Güz</p>", "2026-2027 Güz"),
    ("6c term in a table row", "<table><tr><td>Dönem</td><td>2026-2027 Bahar</td></tr></table>", "2026-2027 Bahar"),
    ("6d term in the next element", "<div><b>Dönem</b><i>Güz Dönemi</i></div>", "Güz Dönemi"),
    ("6e table heading with an average", "<table><tr><td>Dönem</td><td>Ortalama</td></tr></table>", ""),
    ("6f selected semester wins", '<span>Dönem Ortalamaları</span><select id="cmbDonemler"><option value="1" selected>2026-2027 Güz</option></select>', "2026-2027 Güz"),
]
res = []
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome"); pg = b.new_page()
    pg.route("**/blank", lambda r: r.fulfill(content_type="text/html", body="<p></p>"))
    pg.goto(f"http://127.0.0.1:{srv.server_port}/blank")
    for name, html, want in CASES:
        got = pg.evaluate("async html => (await import('/parser.js')).parseStudentOverviewHtml(html).activeTerm", html)
        res.append(got == want); print("PASS" if got == want else "FAIL", name, repr(got))
    for name, html, want in [
        ("6g menu link is not a department", '<a href="#"><span>Bölüm Ders Programı</span></a>', ""),
        ("6h real program after the menu link", "<li>Bölüm Ders Programı</li><p>Program: Yazılım Mühendisliği</p>", "Yazılım Mühendisliği"),
        ("6j any other menu link", "<a><span>Bölüm Birinciliği Adaylığı</span></a><li>Program Adaylığı</li>", ""),
        ("6k value in the next element", "<div><b>Bölüm</b><i>Tarih</i></div>", "Tarih"),
        ("6i department in a table row", "<table><tr><td>Bölüm</td><td>Tarih</td></tr></table>", "Tarih"),
    ]:
        got = pg.evaluate("async html => (await import('/parser.js')).parseStudentOverviewHtml(html).learningInfo", html)
        res.append(got == want); print("PASS" if got == want else "FAIL", name, repr(got))
    b.close()
print(sum(res), "/", len(res)); sys.exit(0 if all(res) else 1)
