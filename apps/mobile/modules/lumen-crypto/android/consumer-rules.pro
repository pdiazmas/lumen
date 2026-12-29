# UniFFI llega al núcleo en Rust con JNA, que busca clases y campos por su nombre: sin esto, al
# reducir el código dejan de encontrarse.
-keep class com.sun.jna.** { *; }
-keep class uniffi.** { *; }
# JNA nombra ventanas de escritorio que en Android no existen ni se usan.
-dontwarn java.awt.**
