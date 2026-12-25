# Reloading with an open session must not flash the login screen; every other case must still end on it.
import sys; sys.stdout.reconfigure(encoding='utf-8')
import functools, http.server, os, threading
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{srv.server_port}/"
HOME = '<span id="lblOgrenciAdSoyad">Test Kisi</span>'
LOGIN = '<input id="txtParamT01"><input id="txtSecCode">'
SESSION = "sessionStorage.setItem('obs_cookies','a=b');sessionStorage.setItem('obs_authenticated','1');"
# Records whether the login screen was ever painted, from the very first frame.
WATCH = "window.sawLogin=false;(function f(){const e=document.getElementById('login-section');if(e&&e.getClientRects().length)window.sawLogin=true;requestAnimationFrame(f)})();"
res = []
def check(n, ok, info=""): res.append(ok); print("PASS" if ok else "FAIL", n, info)
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    def open_page(session, home=HOME, offline=False, lang="tr"):
        ctx = b.new_context(); ctx.add_cookies([{"name": "samu_lang", "value": lang, "url": BASE}])
        pg = ctx.new_page(); pg.set_default_timeout(5000); held = []
        def handle(route):
            path = urlparse(route.request.url).path
            h = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Expose-Headers": "*", "Content-Type": "text/html; charset=utf-8", "X-OBS-Final-Url": path}
            if route.request.method == "OPTIONS": return route.fulfill(status=204, headers=h)
            if path.endswith("index.aspx") and not held: held.append((route, h)); return
            if offline: return route.abort()
            route.fulfill(status=200, headers=h, body=LOGIN if path.endswith("login.aspx") else "<p></p>")
        pg.route("http://127.0.0.1:8799/**", handle)
        pg.add_init_script((SESSION if session else "") + WATCH)
        pg.goto(BASE); pg.wait_for_timeout(500)
        def finish():
            route, h = held[0]
            route.abort() if offline else route.fulfill(status=200, headers=h, body=home)
            pg.wait_for_timeout(500)
        return pg, finish
    login = lambda pg: pg.is_visible("#login-section")
    loading = lambda pg: pg.locator("#session-loading").is_visible()

    pg, finish = open_page(True)
    check("7a loading shown while the session is checked", loading(pg) and not login(pg))
    finish()
    check("7b dashboard opens, login never painted", pg.is_visible("#dashboard-section") and not pg.evaluate("sawLogin") and not loading(pg))
    pg.click("#logout-btn"); pg.wait_for_timeout(200)
    check("7c login shown after logging out", login(pg) and not loading(pg))
    pg, finish = open_page(True, lang="en")
    check("7d loading text is translated", pg.locator("#session-loading").count() == 1 and "Loading" in pg.inner_text("#session-loading")); finish()
    pg, finish = open_page(True, home=LOGIN); finish()
    check("7e expired session ends on login with a message", login(pg) and not loading(pg) and "süresi doldu" in pg.inner_text("#login-error"))
    pg, finish = open_page(True, offline=True); finish()
    check("7f failed connection ends on login with a message", login(pg) and not loading(pg) and pg.is_visible("#login-error"))
    pg, _ = open_page(False)
    check("7g login shown at once without a session", login(pg) and not loading(pg))
    b.close()
print(sum(res), "/", len(res)); sys.exit(0 if all(res) else 1)
