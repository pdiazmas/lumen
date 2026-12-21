import ExpoModulesCore
import LibSignalClient

/// Interfaz `SignalEngine` (packages/crypto/src/signal/engine.ts) sobre libsignal oficial.
/// El estado vive en memoria; cada operación devuelve los registros cambiados para que la app
/// los guarde en su base de datos cifrada. Los bytes cruzan el puente en base64.
public class LumenSignalModule: Module {
  private static let safetyNumberIterations = 5200
  private static let safetyNumberVersion = 2
  private var store: SnapshotStore?
  private var address: ProtocolAddress?
  private let context = NullContext()

  public func definition() -> ModuleDefinition {
    Name("LumenSignal")

    AsyncFunction("createIdentity") { () -> [String: Any] in
      let pair = IdentityKeyPair.generate()
      return [
        "registrationId": Int(UInt32.random(in: 1...16380)),
        "publicKey": pair.identityKey.serialize().base64EncodedString(),
        "identityKeyPair": pair.serialize().base64EncodedString(),
      ]
    }

    AsyncFunction("open") { (state: [String: Any]) in
      let identity = state["identity"] as? [String: Any] ?? [:]
      let address = state["address"] as? [String: Any] ?? [:]
      let pair = try IdentityKeyPair(bytes: try Self.bytes(identity["identityKeyPair"]))
      var records: [String: Data] = [:]
      for (key, value) in state["records"] as? [String: String] ?? [:] {
        records[key] = Data(base64Encoded: value)
      }
      self.store = SnapshotStore(
        identity: pair,
        registrationId: UInt32(identity["registrationId"] as? Int ?? 0),
        records: records
      )
      self.address = try Self.address(address)
    }

    AsyncFunction("generatePreKeys") { (startId: Int, count: Int) -> [String: Any] in
      try self.track { store in
        try (startId..<(startId + count)).map { id -> [String: Any] in
          let key = PrivateKey.generate()
          try store.storePreKey(try PreKeyRecord(id: UInt32(id), privateKey: key), id: UInt32(id), context: self.context)
          return ["keyId": id, "publicKey": key.publicKey.serialize().base64EncodedString()]
        }
      }
    }

    AsyncFunction("generateSignedPreKey") { (keyId: Int) -> [String: Any] in
      try self.track { store in
        let key = PrivateKey.generate()
        let signature = store.identity.privateKey.generateSignature(message: key.publicKey.serialize())
        let record = try SignedPreKeyRecord(
          id: UInt32(keyId), timestamp: UInt64(Date().timeIntervalSince1970 * 1000),
          privateKey: key, signature: signature)
        try store.storeSignedPreKey(record, id: UInt32(keyId), context: self.context)
        return [
          "keyId": keyId,
          "publicKey": key.publicKey.serialize().base64EncodedString(),
          "signature": signature.base64EncodedString(),
        ]
      }
    }

    AsyncFunction("generateKyberPreKeys") { (startId: Int, count: Int, lastResort: Bool) -> [String: Any] in
      try self.track { store in
        try (startId..<(startId + count)).map { id -> [String: Any] in
          let pair = KEMKeyPair.generate()
          let publicKey = pair.publicKey.serialize()
          let signature = store.identity.privateKey.generateSignature(message: publicKey)
          let record = try KyberPreKeyRecord(
            id: UInt32(id), timestamp: UInt64(Date().timeIntervalSince1970 * 1000),
            keyPair: pair, signature: signature)
          store.putKyber(record, id: UInt32(id), lastResort: lastResort)
          return [
            "keyId": id,
            "publicKey": publicKey.base64EncodedString(),
            "signature": signature.base64EncodedString(),
          ]
        }
      }
    }

    AsyncFunction("hasSession") { (remote: [String: Any]) -> Bool in
      let session = try self.requireStore().loadSession(for: try Self.address(remote), context: self.context)
      return session?.hasCurrentState ?? false
    }

    AsyncFunction("processBundle") { (remote: [String: Any], b: [String: Any]) -> [String: Any] in
      try self.track { store in
        let signed = b["signedPreKey"] as? [String: Any] ?? [:]
        let kyber = b["kyberPreKey"] as? [String: Any] ?? [:]
        let identity = try IdentityKey(bytes: try Self.bytes(b["identityKey"]))
        let registrationId = UInt32(b["registrationId"] as? Int ?? 0)
        let deviceId = UInt32(b["deviceId"] as? Int ?? 0)
        let signedKey = try PublicKey(try Self.bytes(signed["publicKey"]))
        let signedSignature = try Self.bytes(signed["signature"])
        let kyberKey = try KEMPublicKey(try Self.bytes(kyber["publicKey"]))
        let kyberSignature = try Self.bytes(kyber["signature"])
        let bundle: PreKeyBundle
        if let pre = b["preKey"] as? [String: Any] {
          bundle = try PreKeyBundle(
            registrationId: registrationId, deviceId: deviceId,
            prekeyId: UInt32(pre["keyId"] as? Int ?? 0), prekey: try PublicKey(try Self.bytes(pre["publicKey"])),
            signedPrekeyId: UInt32(signed["keyId"] as? Int ?? 0), signedPrekey: signedKey,
            signedPrekeySignature: signedSignature, identity: identity,
            kyberPrekeyId: UInt32(kyber["keyId"] as? Int ?? 0), kyberPrekey: kyberKey,
            kyberPrekeySignature: kyberSignature)
        } else {
          bundle = try PreKeyBundle(
            registrationId: registrationId, deviceId: deviceId,
            signedPrekeyId: UInt32(signed["keyId"] as? Int ?? 0), signedPrekey: signedKey,
            signedPrekeySignature: signedSignature, identity: identity,
            kyberPrekeyId: UInt32(kyber["keyId"] as? Int ?? 0), kyberPrekey: kyberKey,
            kyberPrekeySignature: kyberSignature)
        }
        try Self.mapErrors {
          try LibSignalClient.processPreKeyBundle(
            bundle, for: try Self.address(remote), ourAddress: try self.requireAddress(),
            sessionStore: store, identityStore: store, context: self.context)
        }
        return NSNull()
      }
    }

    AsyncFunction("encrypt") { (remote: [String: Any], plaintext: String) -> [String: Any] in
      try self.track { store in
        let message = try Self.mapErrors {
          try signalEncrypt(
            message: try Self.bytes(plaintext), for: try Self.address(remote),
            localAddress: try self.requireAddress(), sessionStore: store, identityStore: store,
            context: self.context)
        }
        return [
          "type": message.messageType == .preKey ? "prekey" : "whisper",
          "body": message.serialize().base64EncodedString(),
        ]
      }
    }

    AsyncFunction("decrypt") { (remote: [String: Any], envelope: [String: Any]) -> [String: Any] in
      try self.track { store in
        let from = try Self.address(remote)
        let body = try Self.bytes(envelope["body"])
        let plaintext: Data = try Self.mapErrors {
          if envelope["type"] as? String == "prekey" {
            return try signalDecryptPreKey(
              message: try PreKeySignalMessage(bytes: body), from: from,
              localAddress: try self.requireAddress(), sessionStore: store, identityStore: store,
              preKeyStore: store, signedPreKeyStore: store, kyberPreKeyStore: store,
              context: self.context)
          }
          return try signalDecrypt(
            message: try SignalMessage(bytes: body), from: from, to: try self.requireAddress(),
            sessionStore: store, identityStore: store, context: self.context)
        }
        return plaintext.base64EncodedString()
      }
    }

    AsyncFunction("trustIdentity") { (remote: [String: Any], identityKey: String) -> [String: Any] in
      try self.track { store in
        _ = try store.saveIdentity(
          try IdentityKey(bytes: try Self.bytes(identityKey)), for: try Self.address(remote),
          context: self.context)
        return NSNull()
      }
    }

    AsyncFunction("safetyNumber") { (remoteName: String, remoteIdentityKey: String) -> [String: Any] in
      let fingerprint = try self.fingerprint(remoteName, remoteIdentityKey)
      return [
        "displayable": fingerprint.displayable.formatted,
        "scannable": fingerprint.scannable.encoding.base64EncodedString(),
      ]
    }

    AsyncFunction("matchesScanned") { (remoteName: String, remoteIdentityKey: String, scanned: String) -> Bool in
      let fingerprint = try self.fingerprint(remoteName, remoteIdentityKey)
      return (try? fingerprint.scannable.compare(againstEncoding: try Self.bytes(scanned))) ?? false
    }
  }

  private func fingerprint(_ remoteName: String, _ remoteIdentityKey: String) throws -> Fingerprint {
    let store = try requireStore()
    return try NumericFingerprintGenerator(iterations: Self.safetyNumberIterations).create(
      version: Self.safetyNumberVersion,
      localIdentifier: Data(try requireAddress().name.utf8),
      localKey: store.identity.publicKey,
      remoteIdentifier: Data(remoteName.utf8),
      remoteKey: try PublicKey(try Self.bytes(remoteIdentityKey)))
  }

  private func track(_ run: (SnapshotStore) throws -> Any) throws -> [String: Any] {
    let store = try requireStore()
    _ = store.takeChanges()
    let result = try run(store)
    var changes: [String: Any] = [:]
    for (key, value) in store.takeChanges() {
      changes[key] = value.map { $0.base64EncodedString() } ?? NSNull()
    }
    return ["result": result, "changes": changes]
  }

  private func requireStore() throws -> SnapshotStore {
    guard let store else { throw Exception(name: "NotOpen", description: "Motor Signal sin abrir", code: "NOT_OPEN") }
    return store
  }

  private func requireAddress() throws -> ProtocolAddress {
    guard let address else { throw Exception(name: "NotOpen", description: "Motor Signal sin abrir", code: "NOT_OPEN") }
    return address
  }

  private static func address(_ value: [String: Any]) throws -> ProtocolAddress {
    try ProtocolAddress(name: value["name"] as? String ?? "", deviceId: UInt32(value["deviceId"] as? Int ?? 0))
  }

  private static func bytes(_ value: Any?) throws -> Data {
    guard let text = value as? String, let data = Data(base64Encoded: text) else {
      throw Exception(name: "INVALID_MESSAGE", description: "base64 no válido", code: "INVALID_MESSAGE")
    }
    return data
  }

  /// Los errores llegan a JS con el código que distingue la app (SignalErrorCode).
  private static func mapErrors<T>(_ run: () throws -> T) throws -> T {
    do {
      return try run()
    } catch SignalError.untrustedIdentity {
      throw Exception(name: "UNTRUSTED_IDENTITY", description: "UNTRUSTED_IDENTITY", code: "UNTRUSTED_IDENTITY")
    } catch SignalError.duplicatedMessage {
      throw Exception(name: "DUPLICATE_MESSAGE", description: "DUPLICATE_MESSAGE", code: "DUPLICATE_MESSAGE")
    } catch {
      throw Exception(name: "INVALID_MESSAGE", description: "INVALID_MESSAGE", code: "INVALID_MESSAGE")
    }
  }
}
