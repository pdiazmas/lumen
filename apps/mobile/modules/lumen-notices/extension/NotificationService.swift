import LumenCryptoCore
import UserNotifications

/// iOS la arranca con cada aviso de un mensaje, con la app cerrada. Cambia el texto genérico por quién
/// escribe y qué, descifrado aquí (D-299). Lo que no se puede abrir se queda como venía.
final class NotificationService: UNNotificationServiceExtension {
  override func didReceive(
    _ request: UNNotificationRequest,
    withContentHandler show: @escaping (UNNotificationContent) -> Void
  ) {
    guard let content = request.content.mutableCopy() as? UNMutableNotificationContent else {
      return show(request.content)
    }
    guard let notice = open(request.content.userInfo["sealed"]) else {
      return replaceGeneric(request.content.threadIdentifier) { show(content) }
    }
    content.title = notice.title
    content.body = notice.body
    content.threadIdentifier = notice.href
    // Donde `expo-notifications` busca los datos de un aviso de fuera.
    content.userInfo = ["body": ["href": notice.href]]
    show(content)
  }

  private struct Notice: Decodable {
    let title: String
    let body: String
    let href: String
  }

  private func open(_ sealed: Any?) -> Notice? {
    guard let sealed = sealed as? String, let (vault, key) = try? NoticeVault.open(),
      let input = try? JSONSerialization.data(
        withJSONObject: ["key": key, "sealed": sealed, "vault": vault]),
      let opened = try? olmCall(method: "notice.open", input: String(decoding: input, as: UTF8.self))
    else { return nil }
    return try? JSONDecoder().decode(Notice.self, from: Data(opened.utf8))
  }

  /// De los que no dicen nada basta con el último.
  private func replaceGeneric(_ thread: String, then done: @escaping () -> Void) {
    let center = UNUserNotificationCenter.current()
    center.getDeliveredNotifications { delivered in
      let old = delivered.map(\.request).filter { $0.content.threadIdentifier == thread }
      center.removeDeliveredNotifications(withIdentifiers: old.map(\.identifier))
      done()
    }
  }
}
