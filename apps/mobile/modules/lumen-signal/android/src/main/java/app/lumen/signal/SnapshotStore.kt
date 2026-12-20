package app.lumen.signal

import org.signal.libsignal.protocol.IdentityKey
import org.signal.libsignal.protocol.IdentityKeyPair
import org.signal.libsignal.protocol.InvalidKeyIdException
import org.signal.libsignal.protocol.NoSessionException
import org.signal.libsignal.protocol.ReusedBaseKeyException
import org.signal.libsignal.protocol.SignalProtocolAddress
import org.signal.libsignal.protocol.ecc.ECPublicKey
import org.signal.libsignal.protocol.state.IdentityKeyStore
import org.signal.libsignal.protocol.state.IdentityKeyStore.Direction
import org.signal.libsignal.protocol.state.IdentityKeyStore.IdentityChange
import org.signal.libsignal.protocol.state.KyberPreKeyRecord
import org.signal.libsignal.protocol.state.PreKeyRecord
import org.signal.libsignal.protocol.state.SessionRecord
import org.signal.libsignal.protocol.state.SignalProtocolStore
import org.signal.libsignal.protocol.state.SignedPreKeyRecord
import java.util.Base64

/**
 * Almacenes de libsignal sobre un mapa clave-valor, con registro de cambios.
 * Mismas claves y mismo comportamiento que `NodeSignalEngine` (packages/crypto/src/signal).
 * Confianza en el primer uso: una identidad nueva de un contacto se rechaza hasta aceptarla.
 */
internal class SnapshotStore(
  val identity: IdentityKeyPair,
  private val registrationId: Int,
  private val records: MutableMap<String, ByteArray>,
) : SignalProtocolStore {
  private var changes = mutableMapOf<String, ByteArray?>()

  fun takeChanges(): Map<String, ByteArray?> = changes.also { changes = mutableMapOf() }

  private fun set(key: String, value: ByteArray) {
    records[key] = value
    changes[key] = value
  }

  private fun remove(key: String) {
    records.remove(key)
    changes[key] = null
  }

  private fun require(key: String, id: Int): ByteArray = records[key] ?: throw InvalidKeyIdException("No such record: $id")

  private fun addressKey(a: SignalProtocolAddress) = "${a.name}.${a.deviceId}"

  private fun identityKey(a: SignalProtocolAddress) = "identity:${addressKey(a)}"

  private fun sessionKey(a: SignalProtocolAddress) = "session:${addressKey(a)}"

  // IdentityKeyStore
  override fun getIdentityKeyPair(): IdentityKeyPair = identity

  override fun getLocalRegistrationId(): Int = registrationId

  override fun saveIdentity(address: SignalProtocolAddress, identityKey: IdentityKey): IdentityChange {
    val serialized = identityKey.serialize()
    val previous = records[identityKey(address)]
    if (previous != null && previous.contentEquals(serialized)) return IdentityChange.NEW_OR_UNCHANGED
    set(identityKey(address), serialized)
    return if (previous == null) IdentityChange.NEW_OR_UNCHANGED else IdentityChange.REPLACED_EXISTING
  }

  override fun isTrustedIdentity(address: SignalProtocolAddress, identityKey: IdentityKey, direction: Direction): Boolean =
    records[identityKey(address)]?.contentEquals(identityKey.serialize()) ?: true

  override fun getIdentity(address: SignalProtocolAddress): IdentityKey? = records[identityKey(address)]?.let(::IdentityKey)

  // SessionStore
  override fun loadSession(address: SignalProtocolAddress): SessionRecord =
    records[sessionKey(address)]?.let(::SessionRecord) ?: SessionRecord()

  override fun loadExistingSessions(addresses: List<SignalProtocolAddress>): List<SessionRecord> =
    addresses.map { SessionRecord(records[sessionKey(it)] ?: throw NoSessionException("no session for $it")) }

  override fun getSubDeviceSessions(name: String): List<Int> =
    records.keys.filter { it.startsWith("session:$name.") }.map { it.substringAfterLast('.').toInt() }

  override fun storeSession(address: SignalProtocolAddress, record: SessionRecord) = set(sessionKey(address), record.serialize())

  override fun containsSession(address: SignalProtocolAddress): Boolean = records.containsKey(sessionKey(address))

  override fun deleteSession(address: SignalProtocolAddress) = remove(sessionKey(address))

  override fun deleteAllSessions(name: String) = getSubDeviceSessions(name).forEach { remove("session:$name.$it") }

  // PreKeyStore
  override fun loadPreKey(preKeyId: Int): PreKeyRecord = PreKeyRecord(require("prekey:$preKeyId", preKeyId))

  override fun storePreKey(preKeyId: Int, record: PreKeyRecord) = set("prekey:$preKeyId", record.serialize())

  override fun containsPreKey(preKeyId: Int): Boolean = records.containsKey("prekey:$preKeyId")

  override fun removePreKey(preKeyId: Int) = remove("prekey:$preKeyId")

  // SignedPreKeyStore
  override fun loadSignedPreKey(signedPreKeyId: Int): SignedPreKeyRecord =
    SignedPreKeyRecord(require("signed:$signedPreKeyId", signedPreKeyId))

  override fun loadSignedPreKeys(): List<SignedPreKeyRecord> =
    records.filterKeys { it.startsWith("signed:") }.values.map(::SignedPreKeyRecord)

  override fun storeSignedPreKey(signedPreKeyId: Int, record: SignedPreKeyRecord) =
    set("signed:$signedPreKeyId", record.serialize())

  override fun containsSignedPreKey(signedPreKeyId: Int): Boolean = records.containsKey("signed:$signedPreKeyId")

  override fun removeSignedPreKey(signedPreKeyId: Int) = remove("signed:$signedPreKeyId")

  // KyberPreKeyStore
  fun putKyber(id: Int, record: KyberPreKeyRecord, lastResort: Boolean) =
    set(if (lastResort) "kyberlr:$id" else "kyber:$id", record.serialize())

  override fun loadKyberPreKey(kyberPreKeyId: Int): KyberPreKeyRecord =
    KyberPreKeyRecord(records["kyber:$kyberPreKeyId"] ?: require("kyberlr:$kyberPreKeyId", kyberPreKeyId))

  override fun loadKyberPreKeys(): List<KyberPreKeyRecord> =
    records.filterKeys { it.startsWith("kyber:") || it.startsWith("kyberlr:") }.values.map(::KyberPreKeyRecord)

  override fun storeKyberPreKey(kyberPreKeyId: Int, record: KyberPreKeyRecord) = putKyber(kyberPreKeyId, record, false)

  override fun containsKyberPreKey(kyberPreKeyId: Int): Boolean =
    records.containsKey("kyber:$kyberPreKeyId") || records.containsKey("kyberlr:$kyberPreKeyId")

  override fun markKyberPreKeyUsed(kyberPreKeyId: Int, signedPreKeyId: Int, baseKey: ECPublicKey) {
    if (records.containsKey("kyber:$kyberPreKeyId")) return remove("kyber:$kyberPreKeyId")
    val base = Base64.getEncoder().encodeToString(baseKey.serialize())
    val used = "kyberbase:$kyberPreKeyId:$signedPreKeyId:$base"
    if (records.containsKey(used)) throw ReusedBaseKeyException("base key reused")
    set(used, byteArrayOf(1))
  }
}
