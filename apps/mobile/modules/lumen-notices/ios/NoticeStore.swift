import Foundation
import Security

/// Lo que hace falta para preguntar sin abrir la app. La llave va en el llavero, legible con el móvil
/// bloqueado: solo dice si hay algo nuevo. Lo demás, en las preferencias, que se borran con la app.
enum NoticeStore {
  private static let defaults = UserDefaults.standard
  private static let query: [CFString: Any] = [
    kSecClass: kSecClassGenericPassword,
    kSecAttrService: "app.lumen.notices",
    kSecAttrAccount: "key",
  ]

  /// De qué cuenta e idioma es el buzón; sin él, no se pregunta nada.
  static var owner: String? { defaults.string(forKey: "notices.owner") }

  static var request: URLRequest? {
    guard owner != nil, let address = defaults.string(forKey: "notices.url"),
      var parts = URLComponents(string: address), let key = readKey()
    else { return nil }
    parts.queryItems = [URLQueryItem(name: "after", value: after)]
    guard let url = parts.url else { return nil }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData)
    request.setValue(key, forHTTPHeaderField: "x-lumen-notices")
    return request
  }

  /// Desde cuándo es nuevo: al dejar la app o el último aviso enseñado. En ISO se compara como texto.
  static var after: String {
    get { defaults.string(forKey: "notices.after") ?? iso(Date()) }
    set { defaults.set(newValue, forKey: "notices.after") }
  }

  /// La última vez que el servidor contestó, para enseñarla en los ajustes.
  static var checkedAt: Date? {
    get { defaults.object(forKey: "notices.checkedAt") as? Date }
    set { defaults.set(newValue, forKey: "notices.checkedAt") }
  }

  static func open(url: String, key: String, owner: String) throws {
    clear()
    var item = query
    item[kSecValueData] = Data(key.utf8)
    item[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    let status = SecItemAdd(item as CFDictionary, nil)
    guard status == errSecSuccess else {
      throw NSError(domain: NSOSStatusErrorDomain, code: Int(status))
    }
    defaults.set(url, forKey: "notices.url")
    after = iso(Date())
    defaults.set(owner, forKey: "notices.owner")
  }

  static func clear() {
    SecItemDelete(query as CFDictionary)
    for name in ["owner", "url", "after", "checkedAt"] {
      defaults.removeObject(forKey: "notices.\(name)")
    }
  }

  static func iso(_ date: Date) -> String {
    let format = ISO8601DateFormatter()
    format.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return format.string(from: date)
  }

  private static func readKey() -> String? {
    var search = query
    search[kSecReturnData] = true
    var found: CFTypeRef?
    guard SecItemCopyMatching(search as CFDictionary, &found) == errSecSuccess,
      let data = found as? Data
    else { return nil }
    return String(data: data, encoding: .utf8)
  }
}
