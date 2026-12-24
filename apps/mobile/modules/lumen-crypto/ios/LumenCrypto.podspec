# El núcleo en Rust de @lumen/crypto (packages/crypto/rust) se compila aquí para iPhone y simulador,
# con sus enlaces Swift de UniFFI. Hace falta rustup; el script instala los targets que falten y
# solo vuelve a compilar si el núcleo ha cambiado.
build_core = lambda do |dir|
  script = File.expand_path('../../../../../packages/crypto/scripts/build-native.mjs', dir)
  system('node', script, 'ios', dir, exception: true)
end

build_core.call(__dir__)

Pod::Spec.new do |s|
  s.name           = 'LumenCrypto'
  s.version        = '0.1.0'
  s.summary        = 'Núcleo criptográfico de LUMEN (Olm de vodozemac y primitivas de libsodium)'
  s.description    = 'Módulo nativo que da a @lumen/crypto el núcleo en Rust donde no hay WebAssembly.'
  s.license        = 'UNLICENSED'
  s.author         = 'LUMEN'
  s.homepage       = 'https://github.com/pdiazmas/lumen'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/pdiazmas/lumen.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.vendored_frameworks = 'LumenCryptoFFI.xcframework'
  s.source_files = ['*.swift', 'generated/*.swift']
end
