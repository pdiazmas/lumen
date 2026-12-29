import CryptoKit
import Foundation
import Security

/// Lo que la app deja a la extensión de avisos para que diga quién escribe y qué (D-298): una copia de
/// solo lectura, cifrada, en la carpeta que comparten. Este archivo va en las dos. Solo existe con la
/// cuenta de desarrollador de Apple, que es la que da esa carpeta.
enum NoticeVault {
  private static let keyBytes = 32
  private static let service = "app.lumen.notices.vault"

  static var group: String? {
    Bundle.main.object(forInfoDictionaryKey: "LumenAppGroup") as? String
  }

  /// Con la que el servidor cierra lo que manda a este móvil. Es otra que la que cifra la copia.
  static func pushKey() throws -> String {
    Data(try keys().suffix(keyBytes)).base64EncodedString()
  }

  static func keep(_ json: String) throws {
    let sealed = try AES.GCM.seal(Data(json.utf8), using: fileKey(keys()))
    // Legible con el móvil bloqueado, que es cuando hace falta, y nunca antes del primer desbloqueo.
    try sealed.combined?.write(
      to: file(), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
  }

  /// La copia y la llave de los avisos, para abrir uno.
  static func open() throws -> (vault: Any, key: String) {
    guard let saved = try savedKeys() else { throw Failure.missing }
    let box = try AES.GCM.SealedBox(combined: Data(contentsOf: file()))
    let json = try AES.GCM.open(box, using: fileKey(saved))
    return (try JSONSerialization.jsonObject(with: json), try pushKey())
  }

  static func drop() {
    guard group != nil else { return }
    if let url = try? file() { try? FileManager.default.removeItem(at: url) }
    SecItemDelete(query as CFDictionary)
  }

  // MARK: - Dónde está

  private enum Failure: Error { case missing }

  private static func file() throws -> URL {
    guard let group,
      let folder = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    else { throw Failure.missing }
    return folder.appendingPathComponent("avisos")
  }

  private static func fileKey(_ keys: Data) -> SymmetricKey {
    SymmetricKey(data: keys.prefix(keyBytes))
  }

  private static var query: [CFString: Any] {
    [
      kSecClass: kSecClassGenericPassword,
      kSecAttrService: service,
      kSecAttrAccount: "keys",
      kSecAttrAccessGroup: group ?? "",
    ]
  }

  private static func keys() throws -> Data {
    if let saved = try savedKeys() { return saved }
    var fresh = Data(count: keyBytes * 2)
    let made = fresh.withUnsafeMutableBytes {
      SecRandomCopyBytes(kSecRandomDefault, keyBytes * 2, $0.baseAddress!)
    }
    try check(made)
    var item = query
    item[kSecValueData] = fresh
    item[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    try check(SecItemAdd(item as CFDictionary, nil))
    return fresh
  }

  private static func savedKeys() throws -> Data? {
    var search = query
    search[kSecReturnData] = true
    var found: CFTypeRef?
    let status = SecItemCopyMatching(search as CFDictionary, &found)
    if status == errSecItemNotFound { return nil }
    try check(status)
    return found as? Data
  }

  private static func check(_ status: OSStatus) throws {
    guard status == errSecSuccess else {
      throw NSError(domain: NSOSStatusErrorDomain, code: Int(status))
    }
  }
}
