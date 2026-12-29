import ExpoModulesCore
import LumenCryptoCore

/// Puente entre @lumen/crypto y el núcleo en Rust (enlaces UniFFI en `generated/`). Los bytes
/// cruzan en base64. Olm va en segundo plano; las primitivas, en el acto, porque la API de
/// @lumen/crypto es síncrona.
public class LumenCryptoModule: Module {
  public func definition() -> ModuleDefinition {
    Name("LumenCrypto")

    AsyncFunction("olmCall") { (method: String, input: String) throws -> String in
      try Self.coded { try olmCall(method: method, input: input) }
    }

    Function("randomBytes") { (length: Int) throws -> String in
      try Self.coded { try randomBytes(length: UInt32(length)) }.base64EncodedString()
    }

    Function("aeadEncrypt") { (key: String, nonce: String, message: String, context: String) throws -> String in
      try Self.coded {
        try aeadEncrypt(
          key: Self.bytes(key), nonce: Self.bytes(nonce), message: Self.bytes(message),
          context: Self.bytes(context))
      }.base64EncodedString()
    }

    Function("aeadDecrypt") { (key: String, nonce: String, ciphertext: String, context: String) throws -> String in
      try Self.coded {
        try aeadDecrypt(
          key: Self.bytes(key), nonce: Self.bytes(nonce), ciphertext: Self.bytes(ciphertext),
          context: Self.bytes(context))
      }.base64EncodedString()
    }

    Function("generichash") { (length: Int, message: String, key: String?) throws -> String in
      try Self.coded {
        try generichash(length: UInt32(length), message: Self.bytes(message), key: key.map(Self.bytes))
      }.base64EncodedString()
    }

    Function("kdfDerive") { (length: Int, subkeyId: Double, context: String, key: String) throws -> String in
      try Self.coded {
        try kdfDerive(length: UInt32(length), subkeyId: UInt64(subkeyId), context: context, key: Self.bytes(key))
      }.base64EncodedString()
    }

    Function("pwhash") { (length: Int, password: String, salt: String, opslimit: Double, memlimit: Double) throws -> String in
      try Self.coded {
        try pwhash(
          length: UInt32(length), password: Self.bytes(password), salt: Self.bytes(salt),
          opslimit: UInt64(opslimit), memlimit: UInt64(memlimit))
      }.base64EncodedString()
    }

    Function("pwhashStr") { (password: String, opslimit: Double, memlimit: Double) throws -> String in
      try Self.coded {
        try pwhashStr(password: Self.bytes(password), opslimit: UInt64(opslimit), memlimit: UInt64(memlimit))
      }
    }

    Function("pwhashStrVerify") { (stored: String, password: String) -> Bool in
      pwhashStrVerify(stored: stored, password: Self.bytes(password))
    }

    Function("equal") { (a: String, b: String) -> Bool in
      equal(a: Self.bytes(a), b: Self.bytes(b))
    }

    Function("streamPushInit") { (key: String) throws -> [String: Any] in
      let start = try Self.coded { try streamPushInit(key: Self.bytes(key)) }
      return ["handle": Double(start.handle), "header": start.header.base64EncodedString()]
    }

    Function("streamPush") { (handle: Double, chunk: String, last: Bool) throws -> String in
      try Self.coded {
        try streamPush(handle: UInt64(handle), chunk: Self.bytes(chunk), last: last)
      }.base64EncodedString()
    }

    Function("streamPullInit") { (key: String, header: String) throws -> Double in
      Double(try Self.coded { try streamPullInit(key: Self.bytes(key), header: Self.bytes(header)) })
    }

    Function("streamPull") { (handle: Double, chunk: String) throws -> [String: Any] in
      let out = try Self.coded { try streamPull(handle: UInt64(handle), chunk: Self.bytes(chunk)) }
      return ["data": out.data.base64EncodedString(), "last": out.last]
    }

    Function("streamFree") { (handle: Double) in
      streamFree(handle: UInt64(handle))
    }
  }

  private static func bytes(_ value: String) -> Data {
    Data(base64Encoded: value) ?? Data()
  }

  /// Los errores del núcleo llegan a JavaScript con su código (`DUPLICATE_MESSAGE`…).
  private static func coded<T>(_ run: () throws -> T) throws -> T {
    do {
      return try run()
    } catch let error as CryptoError {
      throw CoreException(Self.code(error))
    }
  }

  private static func code(_ error: CryptoError) -> String {
    switch error {
    case .BadInput: return "BAD_INPUT"
    case .InvalidSignature: return "INVALID_SIGNATURE"
    case .DuplicateMessage: return "DUPLICATE_MESSAGE"
    case .InvalidMessage: return "INVALID_MESSAGE"
    case .UnknownMethod: return "UNKNOWN_METHOD"
    }
  }
}

/// El motivo es el código del núcleo; JavaScript lo lee del mensaje del error.
final class CoreException: GenericException<String> {
  override var reason: String { param }
}
