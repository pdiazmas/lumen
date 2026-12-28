/// Errores que la app distingue por su código. Nunca llevan datos ni claves.
#[derive(Debug, thiserror::Error, PartialEq, Eq)]
#[cfg_attr(feature = "ffi", derive(uniffi::Error))]
pub enum CryptoError {
    /// Entrada mal formada: base64, JSON, longitudes o claves no válidas.
    #[error("BAD_INPUT")]
    BadInput,
    /// La firma de una clave publicada no es de la identidad que dice ser.
    #[error("INVALID_SIGNATURE")]
    InvalidSignature,
    /// Mensaje ya descifrado (su clave se gastó).
    #[error("DUPLICATE_MESSAGE")]
    DuplicateMessage,
    /// Mensaje que no se puede abrir: dañado, de otra sesión o falsificado.
    #[error("INVALID_MESSAGE")]
    InvalidMessage,
    /// Método desconocido en la llamada genérica.
    #[error("UNKNOWN_METHOD")]
    UnknownMethod,
}

impl CryptoError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::BadInput => "BAD_INPUT",
            Self::InvalidSignature => "INVALID_SIGNATURE",
            Self::DuplicateMessage => "DUPLICATE_MESSAGE",
            Self::InvalidMessage => "INVALID_MESSAGE",
            Self::UnknownMethod => "UNKNOWN_METHOD",
        }
    }
}

pub type Result<T> = std::result::Result<T, CryptoError>;
