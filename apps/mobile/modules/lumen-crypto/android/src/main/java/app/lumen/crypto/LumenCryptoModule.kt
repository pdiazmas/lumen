package app.lumen.crypto

import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.Base64
import uniffi.lumen_crypto.CryptoException
import uniffi.lumen_crypto.aeadDecrypt
import uniffi.lumen_crypto.aeadEncrypt
import uniffi.lumen_crypto.equal
import uniffi.lumen_crypto.generichash
import uniffi.lumen_crypto.kdfDerive
import uniffi.lumen_crypto.olmCall
import uniffi.lumen_crypto.pwhash
import uniffi.lumen_crypto.pwhashStr
import uniffi.lumen_crypto.pwhashStrVerify
import uniffi.lumen_crypto.randomBytes
import uniffi.lumen_crypto.streamFree
import uniffi.lumen_crypto.streamPull
import uniffi.lumen_crypto.streamPullInit
import uniffi.lumen_crypto.streamPush
import uniffi.lumen_crypto.streamPushInit

/**
 * Puente entre @lumen/crypto y el núcleo en Rust (enlaces UniFFI generados al compilar). Los
 * bytes cruzan en base64. Olm va en segundo plano; las primitivas, en el acto, porque la API de
 * @lumen/crypto es síncrona.
 */
class LumenCryptoModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("LumenCrypto")

    AsyncFunction("olmCall") { method: String, input: String -> coded { olmCall(method, input) } }

    Function("randomBytes") { length: Int -> b64(coded { randomBytes(length.toUInt()) }) }

    Function("aeadEncrypt") { key: String, nonce: String, message: String, context: String ->
      b64(coded { aeadEncrypt(bytes(key), bytes(nonce), bytes(message), bytes(context)) })
    }

    Function("aeadDecrypt") { key: String, nonce: String, ciphertext: String, context: String ->
      b64(coded { aeadDecrypt(bytes(key), bytes(nonce), bytes(ciphertext), bytes(context)) })
    }

    Function("generichash") { length: Int, message: String, key: String? ->
      b64(coded { generichash(length.toUInt(), bytes(message), key?.let(::bytes)) })
    }

    Function("kdfDerive") { length: Int, subkeyId: Double, context: String, key: String ->
      b64(coded { kdfDerive(length.toUInt(), subkeyId.toLong().toULong(), context, bytes(key)) })
    }

    Function("pwhash") { length: Int, password: String, salt: String, opslimit: Double, memlimit: Double ->
      b64(
        coded {
          pwhash(
            length.toUInt(), bytes(password), bytes(salt),
            opslimit.toLong().toULong(), memlimit.toLong().toULong(),
          )
        },
      )
    }

    Function("pwhashStr") { password: String, opslimit: Double, memlimit: Double ->
      coded { pwhashStr(bytes(password), opslimit.toLong().toULong(), memlimit.toLong().toULong()) }
    }

    Function("pwhashStrVerify") { stored: String, password: String ->
      pwhashStrVerify(stored, bytes(password))
    }

    Function("equal") { a: String, b: String -> equal(bytes(a), bytes(b)) }

    Function("streamPushInit") { key: String ->
      val start = coded { streamPushInit(bytes(key)) }
      mapOf("handle" to start.handle.toDouble(), "header" to b64(start.header))
    }

    Function("streamPush") { handle: Double, chunk: String, last: Boolean ->
      b64(coded { streamPush(handle.toLong().toULong(), bytes(chunk), last) })
    }

    Function("streamPullInit") { key: String, header: String ->
      coded { streamPullInit(bytes(key), bytes(header)) }.toDouble()
    }

    Function("streamPull") { handle: Double, chunk: String ->
      val out = coded { streamPull(handle.toLong().toULong(), bytes(chunk)) }
      mapOf("data" to b64(out.data), "last" to out.last)
    }

    Function("streamFree") { handle: Double -> streamFree(handle.toLong().toULong()) }
  }

  private fun bytes(value: String): ByteArray = Base64.getDecoder().decode(value)

  private fun b64(value: ByteArray): String = Base64.getEncoder().encodeToString(value)

  /** Los errores del núcleo llegan a JavaScript con su código en el mensaje (`DUPLICATE_MESSAGE`…). */
  private inline fun <T> coded(run: () -> T): T =
    try {
      run()
    } catch (error: CryptoException) {
      throw CoreException(code(error))
    }

  private fun code(error: CryptoException): String =
    when (error) {
      is CryptoException.BadInput -> "BAD_INPUT"
      is CryptoException.InvalidSignature -> "INVALID_SIGNATURE"
      is CryptoException.DuplicateMessage -> "DUPLICATE_MESSAGE"
      is CryptoException.InvalidMessage -> "INVALID_MESSAGE"
      is CryptoException.UnknownMethod -> "UNKNOWN_METHOD"
    }
}

private class CoreException(code: String) : CodedException(code)
