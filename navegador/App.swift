// Mini app de pruebas: abre una dirección con el motor de Safari (WKWebView, el mismo que usan Chrome, Edge, Firefox…
// en iPhone) presentándose a la web como otro navegador (agente de usuario). Sirve para ver lo que la web enseña en cada
// navegador; los menús propios de cada navegador no están, porque son de su app.
// Se lanza con: xcrun simctl launch <udid> es.celaje.pruebas.navegador -ua "<agente>" -url "<dirección>" -tocar "<selector>"
import UIKit
import WebKit

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  var window: UIWindow?
  var web: WKWebView!

  func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
    let d = UserDefaults.standard
    let ua = d.string(forKey: "ua") ?? ""
    let url = d.string(forKey: "url") ?? "https://celaje.app/"
    let tocar = d.string(forKey: "tocar") ?? ""
    let cfg = WKWebViewConfiguration()
    // Después de cargar cada página: si se pide, tocar el primer elemento que coincida con alguno de los selectores
    // (separados por «;»), en cuanto aparezca y una sola vez por selector
    if !tocar.isEmpty {
      let sel = tocar.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "'", with: "\\'")
      let js = """
      (function () {
        const sels = '\(sel)'.split(';').map(s => s.trim()).filter(Boolean);
        const hechos = JSON.parse(sessionStorage.getItem('__tocados') || '[]');
        let n = 0;
        const t = setInterval(() => {
          if (++n > 60) return clearInterval(t);
          for (const s of sels) {
            if (hechos.includes(s)) continue;
            const e = document.querySelector(s);
            if (e && e.offsetParent !== null) { hechos.push(s); sessionStorage.setItem('__tocados', JSON.stringify(hechos)); setTimeout(() => e.click(), 1500); return; }
          }
        }, 500);
      })();
      """
      cfg.userContentController.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
    }
    web = WKWebView(frame: .zero, configuration: cfg)
    if !ua.isEmpty { web.customUserAgent = ua }
    if #available(iOS 16.4, *) { web.isInspectable = true }
    let vc = UIViewController()
    vc.view = web
    let w = UIWindow(frame: UIScreen.main.bounds)
    w.rootViewController = vc
    w.makeKeyAndVisible()
    window = w
    web.load(URLRequest(url: URL(string: url)!))
    return true
  }
}
