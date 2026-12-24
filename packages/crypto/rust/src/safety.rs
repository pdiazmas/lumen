//! Número de seguridad (SEC-17): una huella de la identidad de cada parte que los dos ven igual,
//! para compararla en persona o escaneando un código QR.
use serde::Serialize;
use sha2::{Digest, Sha512};
use subtle::ConstantTimeEq;

use crate::b64;
use crate::error::{CryptoError, Result};

/// Versión del formato: cambia si cambia cómo se calcula la huella.
const VERSION: u8 = 1;
/// Iteraciones de SHA-512: encarecen buscar una identidad con la misma huella.
pub const ITERATIONS: usize = 5200;
const FINGERPRINT_BYTES: usize = 32;
/// Identidad de un dispositivo: su clave Curve25519 de Olm, la que autentica cada sesión.
const IDENTITY_BYTES: usize = 32;

#[derive(Serialize)]
pub struct SafetyNumber {
    /// 60 cifras: las 30 de cada parte, la menor primero, para que los dos vean lo mismo.
    pub displayable: String,
    /// Contenido del código QR: versión, nuestra huella y la del contacto.
    pub scannable: String,
}

pub fn safety_number(
    local_name: &str,
    local_identity: &str,
    remote_name: &str,
    remote_identity: &str,
) -> Result<SafetyNumber> {
    let local = fingerprint(local_name, local_identity)?;
    let remote = fingerprint(remote_name, remote_identity)?;
    let (a, b) = (digits(&local), digits(&remote));
    let displayable = if a <= b { a + &b } else { b + &a };
    let scannable = [&[VERSION][..], &local, &remote].concat();
    Ok(SafetyNumber {
        displayable,
        scannable: b64::encode(scannable),
    })
}

/// El QR del contacto lleva sus huellas al revés que el nuestro: la suya primero.
pub fn matches_scanned(
    local_name: &str,
    local_identity: &str,
    remote_name: &str,
    remote_identity: &str,
    scanned: &str,
) -> Result<bool> {
    let Ok(scanned) = b64::decode(scanned) else {
        return Ok(false);
    };
    if scanned.len() != 1 + 2 * FINGERPRINT_BYTES || scanned[0] != VERSION {
        return Ok(false);
    }
    let expected = [
        &fingerprint(remote_name, remote_identity)?[..],
        &fingerprint(local_name, local_identity)?[..],
    ]
    .concat();
    Ok(bool::from(scanned[1..].ct_eq(&expected)))
}

fn fingerprint(name: &str, identity: &str) -> Result<[u8; FINGERPRINT_BYTES]> {
    let identity = b64::decode(identity)?;
    if identity.len() != IDENTITY_BYTES {
        return Err(CryptoError::BadInput);
    }
    let mut hash = Sha512::new()
        .chain_update([0, VERSION])
        .chain_update(&identity)
        .chain_update(name.as_bytes())
        .finalize();
    for _ in 0..ITERATIONS {
        hash = Sha512::new()
            .chain_update(hash)
            .chain_update(&identity)
            .finalize();
    }
    let mut out = [0u8; FINGERPRINT_BYTES];
    out.copy_from_slice(&hash[..FINGERPRINT_BYTES]);
    Ok(out)
}

/// 30 cifras: seis grupos de cinco, cada uno de cinco bytes de la huella.
fn digits(fingerprint: &[u8; FINGERPRINT_BYTES]) -> String {
    fingerprint[..30]
        .chunks(5)
        .map(|chunk| {
            let value = chunk
                .iter()
                .fold(0u64, |acc, byte| (acc << 8) | u64::from(*byte));
            format!("{:05}", value % 100_000)
        })
        .collect()
}
