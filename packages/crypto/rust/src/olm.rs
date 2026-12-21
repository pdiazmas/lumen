//! Sesiones cifradas de extremo a extremo con Olm (doble trinquete sobre 3DH), implementación
//! vodozemac. El estado (cuenta y sesiones) entra y sale serializado en cada llamada: quien lo
//! usa lo guarda cifrado en el dispositivo y nada vive aquí entre llamadas.
use serde::{Deserialize, Serialize};
use vodozemac::olm::{
    Account, AccountPickle, DecryptionError, OlmMessage, Session, SessionConfig, SessionPickle,
};
use vodozemac::{Curve25519PublicKey, Ed25519PublicKey, Ed25519Signature};

use crate::b64;
use crate::error::{CryptoError, Result};

/// Lo que se firma de cada clave publicada: así el servidor no puede colar una clave suya.
const KEY_SIGNING_CONTEXT: &[u8] = b"lumen-olm-key-v1";

/// Mensajes inicial y normal, como los nombra el protocolo de LUMEN.
const PREKEY: &str = "prekey";
const MESSAGE: &str = "message";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NewAccount {
    pub account: String,
    pub identity_key: String,
    pub signing_key: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SignedKey {
    pub key_id: String,
    pub public_key: String,
    pub signature: String,
}

#[derive(Serialize)]
pub struct AccountKeys {
    pub account: String,
    pub keys: Vec<SignedKey>,
}

#[derive(Serialize)]
pub struct Encrypted {
    pub session: String,
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub body: String,
}

#[derive(Serialize)]
pub struct Decrypted {
    pub session: String,
    pub plaintext: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Inbound {
    pub account: String,
    pub session: String,
    pub plaintext: String,
    /// Identidad de quien escribe, sacada del propio mensaje: el llamante la compara con la que
    /// ya conocía (confianza en el primer uso) antes de guardar nada.
    pub identity_key: String,
}

pub fn new_account() -> Result<NewAccount> {
    let account = Account::new();
    Ok(NewAccount {
        identity_key: b64::encode(account.curve25519_key().as_bytes()),
        signing_key: b64::encode(account.ed25519_key().as_bytes()),
        account: save_account(&account)?,
    })
}

/// Claves de un solo uso nuevas, firmadas y marcadas como publicadas.
pub fn one_time_keys(account: &str, count: usize) -> Result<AccountKeys> {
    if count == 0 || count > 100 {
        return Err(CryptoError::BadInput);
    }
    let mut account = load_account(account)?;
    let created = account.generate_one_time_keys(count).created;
    let keys = account
        .one_time_keys()
        .into_iter()
        .filter(|(_, key)| created.contains(key))
        .map(|(id, key)| sign_key(&account, id.to_base64(), &key))
        .collect();
    account.mark_keys_as_published();
    Ok(AccountKeys {
        account: save_account(&account)?,
        keys,
    })
}

/// Clave de reserva para cuando se agotan las de un solo uso. Rota en cada llamada; la anterior
/// sigue valiendo hasta la siguiente rotación, para los mensajes que ya estén en camino.
pub fn fallback_key(account: &str) -> Result<AccountKeys> {
    let mut account = load_account(account)?;
    account.generate_fallback_key();
    let keys = account
        .fallback_key()
        .into_iter()
        .map(|(id, key)| sign_key(&account, id.to_base64(), &key))
        .collect();
    account.mark_keys_as_published();
    Ok(AccountKeys {
        account: save_account(&account)?,
        keys,
    })
}

/// Abre sesión con un dispositivo a partir de sus claves publicadas, tras comprobar que la clave
/// de un solo uso la firmó su identidad.
pub fn outbound(
    account: &str,
    identity_key: &str,
    signing_key: &str,
    one_time_key: &SignedKey,
) -> Result<String> {
    let account = load_account(account)?;
    let identity = curve_key(identity_key)?;
    let signer = Ed25519PublicKey::from_slice(&b64::decode_array(signing_key)?)
        .map_err(|_| CryptoError::BadInput)?;
    let key = curve_key(&one_time_key.public_key)?;
    let signature = Ed25519Signature::from_slice(&b64::decode(&one_time_key.signature)?)
        .map_err(|_| CryptoError::BadInput)?;
    signer
        .verify(&signed_bytes(&key), &signature)
        .map_err(|_| CryptoError::InvalidSignature)?;
    let session = account
        .create_outbound_session(SessionConfig::version_1(), identity, key)
        .map_err(|_| CryptoError::BadInput)?;
    save_session(&session)
}

pub fn encrypt(session: &str, plaintext: &str) -> Result<Encrypted> {
    let mut session = load_session(session)?;
    let message = session
        .encrypt(b64::decode(plaintext)?)
        .map_err(|_| CryptoError::InvalidMessage)?;
    let (kind, bytes) = message.to_parts();
    Ok(Encrypted {
        session: save_session(&session)?,
        kind: if kind == 0 { PREKEY } else { MESSAGE },
        body: b64::encode(bytes),
    })
}

pub fn decrypt(session: &str, kind: &str, body: &str) -> Result<Decrypted> {
    let mut session = load_session(session)?;
    let plaintext = session
        .decrypt(&message(kind, body)?)
        .map_err(decryption_error)?;
    Ok(Decrypted {
        session: save_session(&session)?,
        plaintext: b64::encode(plaintext),
    })
}

/// Sesión nueva a partir del primer mensaje de otro dispositivo. Gasta la clave de un solo uso.
pub fn inbound(account: &str, body: &str) -> Result<Inbound> {
    let mut account = load_account(account)?;
    let OlmMessage::PreKey(prekey) = message(PREKEY, body)? else {
        return Err(CryptoError::InvalidMessage);
    };
    let identity = prekey.identity_key();
    let created = account
        .create_inbound_session(SessionConfig::version_1(), identity, &prekey)
        .map_err(|error| match error {
            vodozemac::olm::SessionCreationError::MissingOneTimeKey(_) => {
                CryptoError::DuplicateMessage
            }
            _ => CryptoError::InvalidMessage,
        })?;
    Ok(Inbound {
        account: save_account(&account)?,
        session: save_session(&created.session)?,
        plaintext: b64::encode(created.plaintext),
        identity_key: b64::encode(identity.as_bytes()),
    })
}

/// Si un mensaje inicial pertenece a una sesión que ya tenemos (el otro aún no ha recibido
/// respuesta y sigue mandando mensajes iniciales).
pub fn matches(session: &str, body: &str) -> Result<bool> {
    let session = load_session(session)?;
    let OlmMessage::PreKey(prekey) = message(PREKEY, body)? else {
        return Ok(false);
    };
    Ok(session.session_keys() == prekey.session_keys())
}

fn sign_key(account: &Account, key_id: String, key: &Curve25519PublicKey) -> SignedKey {
    SignedKey {
        key_id,
        public_key: b64::encode(key.as_bytes()),
        signature: b64::encode(account.sign(signed_bytes(key)).to_bytes()),
    }
}

fn signed_bytes(key: &Curve25519PublicKey) -> Vec<u8> {
    [KEY_SIGNING_CONTEXT, key.as_bytes()].concat()
}

fn message(kind: &str, body: &str) -> Result<OlmMessage> {
    let kind = match kind {
        PREKEY => 0,
        MESSAGE => 1,
        _ => return Err(CryptoError::BadInput),
    };
    OlmMessage::from_parts(kind, &b64::decode(body)?).map_err(|_| CryptoError::InvalidMessage)
}

fn decryption_error(error: DecryptionError) -> CryptoError {
    match error {
        DecryptionError::MissingMessageKey(_) => CryptoError::DuplicateMessage,
        _ => CryptoError::InvalidMessage,
    }
}

fn curve_key(value: &str) -> Result<Curve25519PublicKey> {
    Curve25519PublicKey::from_slice(&b64::decode(value)?).map_err(|_| CryptoError::BadInput)
}

fn load_account(pickle: &str) -> Result<Account> {
    let pickle: AccountPickle = serde_json::from_str(pickle).map_err(|_| CryptoError::BadInput)?;
    Ok(Account::from_pickle(pickle))
}

fn save_account(account: &Account) -> Result<String> {
    serde_json::to_string(&account.pickle()).map_err(|_| CryptoError::BadInput)
}

fn load_session(pickle: &str) -> Result<Session> {
    let pickle: SessionPickle = serde_json::from_str(pickle).map_err(|_| CryptoError::BadInput)?;
    Ok(Session::from_pickle(pickle))
}

fn save_session(session: &Session) -> Result<String> {
    serde_json::to_string(&session.pickle()).map_err(|_| CryptoError::BadInput)
}
