import Foundation
import LibSignalClient

/// Almacenes de libsignal sobre un mapa clave-valor, con registro de cambios.
/// Mismas claves y mismo comportamiento que `NodeSignalEngine` (packages/crypto/src/signal).
/// Confianza en el primer uso: una identidad nueva de un contacto se rechaza hasta aceptarla.
final class SnapshotStore: IdentityKeyStore, PreKeyStore, SignedPreKeyStore, KyberPreKeyStore, SessionStore {
  let identity: IdentityKeyPair
  private let registrationId: UInt32
  private var records: [String: Data]
  private(set) var changes: [String: Data?] = [:]

  init(identity: IdentityKeyPair, registrationId: UInt32, records: [String: Data]) {
    self.identity = identity
    self.registrationId = registrationId
    self.records = records
  }

  func takeChanges() -> [String: Data?] {
    defer { changes = [:] }
    return changes
  }

  private func set(_ key: String, _ value: Data) {
    records[key] = value
    changes[key] = value
  }

  private func remove(_ key: String) {
    records[key] = nil
    changes[key] = .some(nil)
  }

  private func require(_ key: String) throws -> Data {
    guard let value = records[key] else { throw SignalError.invalidKeyIdentifier(key) }
    return value
  }

  static func addressKey(_ a: ProtocolAddress) -> String { "\(a.name).\(a.deviceId)" }

  // IdentityKeyStore
  func identityKeyPair(context: StoreContext) throws -> IdentityKeyPair { identity }
  func localRegistrationId(context: StoreContext) throws -> UInt32 { registrationId }

  func saveIdentity(_ key: IdentityKey, for address: ProtocolAddress, context: StoreContext) throws -> IdentityChange {
    let name = "identity:\(Self.addressKey(address))"
    let serialized = key.serialize()
    let previous = records[name]
    if previous == serialized { return .newOrUnchanged }
    set(name, serialized)
    return previous == nil ? .newOrUnchanged : .replacedExisting
  }

  func isTrustedIdentity(_ key: IdentityKey, for address: ProtocolAddress, direction: Direction, context: StoreContext) throws -> Bool {
    guard let previous = records["identity:\(Self.addressKey(address))"] else { return true }
    return previous == key.serialize()
  }

  func identity(for address: ProtocolAddress, context: StoreContext) throws -> IdentityKey? {
    try records["identity:\(Self.addressKey(address))"].map { try IdentityKey(bytes: $0) }
  }

  // SessionStore
  func loadSession(for address: ProtocolAddress, context: StoreContext) throws -> SessionRecord? {
    try records["session:\(Self.addressKey(address))"].map { try SessionRecord(bytes: $0) }
  }

  func loadExistingSessions(for addresses: [ProtocolAddress], context: StoreContext) throws -> [SessionRecord] {
    try addresses.map { try SessionRecord(bytes: try require("session:\(Self.addressKey($0))")) }
  }

  func storeSession(_ record: SessionRecord, for address: ProtocolAddress, context: StoreContext) throws {
    set("session:\(Self.addressKey(address))", record.serialize())
  }

  // PreKeyStore
  func loadPreKey(id: UInt32, context: StoreContext) throws -> PreKeyRecord {
    try PreKeyRecord(bytes: try require("prekey:\(id)"))
  }
  func storePreKey(_ record: PreKeyRecord, id: UInt32, context: StoreContext) throws {
    set("prekey:\(id)", record.serialize())
  }
  func removePreKey(id: UInt32, context: StoreContext) throws { remove("prekey:\(id)") }

  // SignedPreKeyStore
  func loadSignedPreKey(id: UInt32, context: StoreContext) throws -> SignedPreKeyRecord {
    try SignedPreKeyRecord(bytes: try require("signed:\(id)"))
  }
  func storeSignedPreKey(_ record: SignedPreKeyRecord, id: UInt32, context: StoreContext) throws {
    set("signed:\(id)", record.serialize())
  }

  // KyberPreKeyStore
  func putKyber(_ record: KyberPreKeyRecord, id: UInt32, lastResort: Bool) {
    set(lastResort ? "kyberlr:\(id)" : "kyber:\(id)", record.serialize())
  }
  func loadKyberPreKey(id: UInt32, context: StoreContext) throws -> KyberPreKeyRecord {
    try KyberPreKeyRecord(bytes: try records["kyber:\(id)"] ?? require("kyberlr:\(id)"))
  }
  func storeKyberPreKey(_ record: KyberPreKeyRecord, id: UInt32, context: StoreContext) throws {
    putKyber(record, id: id, lastResort: false)
  }
  func markKyberPreKeyUsed(id: UInt32, signedPreKeyId: UInt32, baseKey: PublicKey, context: StoreContext) throws {
    if records["kyber:\(id)"] != nil {
      remove("kyber:\(id)")
      return
    }
    let used = "kyberbase:\(id):\(signedPreKeyId):\(baseKey.serialize().base64EncodedString())"
    if records[used] != nil { throw SignalError.duplicatedMessage("base key reused") }
    set(used, Data([1]))
  }
}
