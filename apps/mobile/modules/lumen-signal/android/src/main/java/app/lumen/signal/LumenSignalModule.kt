package app.lumen.signal

import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.signal.libsignal.protocol.DuplicateMessageException
import org.signal.libsignal.protocol.IdentityKey
import org.signal.libsignal.protocol.IdentityKeyPair
import org.signal.libsignal.protocol.SessionBuilder
import org.signal.libsignal.protocol.SessionCipher
import org.signal.libsignal.protocol.SignalProtocolAddress
import org.signal.libsignal.protocol.UntrustedIdentityException
import org.signal.libsignal.protocol.ecc.ECKeyPair
import org.signal.libsignal.protocol.ecc.ECPublicKey
import org.signal.libsignal.protocol.fingerprint.Fingerprint
import org.signal.libsignal.protocol.fingerprint.NumericFingerprintGenerator
import org.signal.libsignal.protocol.kem.KEMKeyPair
import org.signal.libsignal.protocol.kem.KEMKeyType
import org.signal.libsignal.protocol.kem.KEMPublicKey
import org.signal.libsignal.protocol.message.CiphertextMessage
import org.signal.libsignal.protocol.message.PreKeySignalMessage
import org.signal.libsignal.protocol.message.SignalMessage
import org.signal.libsignal.protocol.state.KyberPreKeyRecord
import org.signal.libsignal.protocol.state.PreKeyBundle
import org.signal.libsignal.protocol.state.PreKeyRecord
import org.signal.libsignal.protocol.state.SignedPreKeyRecord
import java.security.SecureRandom
import java.util.Base64

private typealias Json = Map<String, Any?>

/**
 * Interfaz `SignalEngine` (packages/crypto/src/signal/engine.ts) sobre libsignal oficial.
 * El estado vive en memoria; cada operación devuelve los registros cambiados para que la app
 * los guarde en su base de datos cifrada. Los bytes cruzan el puente en base64.
 */
class LumenSignalModule : Module() {
  private var store: SnapshotStore? = null
  private var local: SignalProtocolAddress? = null

  override fun definition() = ModuleDefinition {
    Name("LumenSignal")

    AsyncFunction("createIdentity") {
      val pair = IdentityKeyPair.generate()
      mapOf(
        "registrationId" to SecureRandom().nextInt(16380) + 1,
        "publicKey" to pair.publicKey.serialize().b64(),
        "identityKeyPair" to pair.serialize().b64(),
      )
    }

    AsyncFunction("open") { state: Json ->
      val identity = state.obj("identity")
      val records = state.obj("records").mapValues { (_, v) -> (v as String).unb64() }.toMutableMap()
      store = SnapshotStore(IdentityKeyPair(identity.bytes("identityKeyPair")), identity.int("registrationId"), records)
      local = address(state.obj("address"))
    }

    AsyncFunction("generatePreKeys") { startId: Int, count: Int ->
      track { store ->
        (startId until startId + count).map { id ->
          val pair = ECKeyPair.generate()
          store.storePreKey(id, PreKeyRecord(id, pair))
          mapOf("keyId" to id, "publicKey" to pair.publicKey.serialize().b64())
        }
      }
    }

    AsyncFunction("generateSignedPreKey") { keyId: Int ->
      track { store ->
        val pair = ECKeyPair.generate()
        val signature = store.identity.privateKey.calculateSignature(pair.publicKey.serialize())
        store.storeSignedPreKey(keyId, SignedPreKeyRecord(keyId, System.currentTimeMillis(), pair, signature))
        mapOf("keyId" to keyId, "publicKey" to pair.publicKey.serialize().b64(), "signature" to signature.b64())
      }
    }

    AsyncFunction("generateKyberPreKeys") { startId: Int, count: Int, lastResort: Boolean ->
      track { store ->
        (startId until startId + count).map { id ->
          val pair = KEMKeyPair.generate(KEMKeyType.KYBER_1024)
          val publicKey = pair.publicKey.serialize()
          val signature = store.identity.privateKey.calculateSignature(publicKey)
          store.putKyber(id, KyberPreKeyRecord(id, System.currentTimeMillis(), pair, signature), lastResort)
          mapOf("keyId" to id, "publicKey" to publicKey.b64(), "signature" to signature.b64())
        }
      }
    }

    AsyncFunction("hasSession") { remote: Json ->
      val store = requireStore()
      val address = address(remote)
      store.containsSession(address) && store.loadSession(address).hasSenderChain()
    }

    AsyncFunction("processBundle") { remote: Json, bundle: Json ->
      track { store ->
        val signed = bundle.obj("signedPreKey")
        val kyber = bundle.obj("kyberPreKey")
        val pre = bundle["preKey"] as Json?
        val preKeyBundle = PreKeyBundle(
          bundle.int("registrationId"),
          bundle.int("deviceId"),
          pre?.int("keyId") ?: PreKeyBundle.NULL_PRE_KEY_ID,
          pre?.let { ECPublicKey(it.bytes("publicKey")) },
          signed.int("keyId"),
          ECPublicKey(signed.bytes("publicKey")),
          signed.bytes("signature"),
          IdentityKey(bundle.bytes("identityKey")),
          kyber.int("keyId"),
          KEMPublicKey(kyber.bytes("publicKey")),
          kyber.bytes("signature"),
        )
        mapErrors { SessionBuilder(store, address(remote), requireLocal()).process(preKeyBundle) }
        null
      }
    }

    AsyncFunction("encrypt") { remote: Json, plaintext: String ->
      track { store ->
        val message = mapErrors { SessionCipher(store, requireLocal(), address(remote)).encrypt(plaintext.unb64()) }
        mapOf(
          "type" to if (message.type == CiphertextMessage.PREKEY_TYPE) "prekey" else "whisper",
          "body" to message.serialize().b64(),
        )
      }
    }

    AsyncFunction("decrypt") { remote: Json, envelope: Json ->
      track { store ->
        val cipher = SessionCipher(store, requireLocal(), address(remote))
        val body = envelope.bytes("body")
        mapErrors {
          if (envelope["type"] == "prekey") cipher.decrypt(PreKeySignalMessage(body)) else cipher.decrypt(SignalMessage(body))
        }.b64()
      }
    }

    AsyncFunction("trustIdentity") { remote: Json, identityKey: String ->
      track { store ->
        store.saveIdentity(address(remote), IdentityKey(identityKey.unb64()))
        null
      }
    }

    AsyncFunction("safetyNumber") { remoteName: String, remoteIdentityKey: String ->
      val fingerprint = fingerprint(remoteName, remoteIdentityKey)
      mapOf(
        "displayable" to fingerprint.displayableFingerprint.displayText,
        "scannable" to fingerprint.scannableFingerprint.serialized.b64(),
      )
    }

    AsyncFunction("matchesScanned") { remoteName: String, remoteIdentityKey: String, scanned: String ->
      runCatching { fingerprint(remoteName, remoteIdentityKey).scannableFingerprint.compareTo(scanned.unb64()) }
        .getOrDefault(false)
    }
  }

  private fun fingerprint(remoteName: String, remoteIdentityKey: String): Fingerprint =
    NumericFingerprintGenerator(SAFETY_NUMBER_ITERATIONS).createFor(
      SAFETY_NUMBER_VERSION,
      requireLocal().name.toByteArray(),
      requireStore().identity.publicKey,
      remoteName.toByteArray(),
      IdentityKey(remoteIdentityKey.unb64()),
    )

  private fun track(run: (SnapshotStore) -> Any?): Json {
    val store = requireStore()
    store.takeChanges()
    val result = run(store)
    return mapOf("result" to result, "changes" to store.takeChanges().mapValues { (_, v) -> v?.b64() })
  }

  private fun requireStore() = store ?: throw NotOpenException()

  private fun requireLocal() = local ?: throw NotOpenException()

  private companion object {
    const val SAFETY_NUMBER_ITERATIONS = 5200
    const val SAFETY_NUMBER_VERSION = 2

    fun address(value: Json) = SignalProtocolAddress(value["name"] as String, value.int("deviceId"))

    /** Los errores llegan a JS con el código que distingue la app (SignalErrorCode). */
    fun <T> mapErrors(run: () -> T): T =
      try {
        run()
      } catch (e: UntrustedIdentityException) {
        throw SignalCodedException("UNTRUSTED_IDENTITY", e)
      } catch (e: DuplicateMessageException) {
        throw SignalCodedException("DUPLICATE_MESSAGE", e)
      } catch (e: Exception) {
        throw SignalCodedException("INVALID_MESSAGE", e)
      }
  }
}

private class NotOpenException : CodedException("NOT_OPEN", "Motor Signal sin abrir", null)

private class SignalCodedException(code: String, cause: Throwable) : CodedException(code, code, cause)

@Suppress("UNCHECKED_CAST")
private fun Json.obj(key: String) = this[key] as Json

private fun Json.int(key: String) = (this[key] as Number).toInt()

private fun Json.bytes(key: String) = (this[key] as String).unb64()

private fun ByteArray.b64(): String = Base64.getEncoder().encodeToString(this)

private fun String.unb64(): ByteArray = Base64.getDecoder().decode(this)
