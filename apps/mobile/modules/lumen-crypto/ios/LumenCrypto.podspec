Pod::Spec.new do |s|
  s.name           = 'LumenCrypto'
  s.version        = '0.1.0'
  s.summary        = 'El núcleo criptográfico de LUMEN para la app'
  s.description    = 'Módulo nativo que da a @lumen/crypto el núcleo en Rust donde no hay WebAssembly.'
  s.license        = 'UNLICENSED'
  s.author         = 'LUMEN'
  s.homepage       = 'https://github.com/pdiazmas/lumen'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/pdiazmas/lumen.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.dependency 'LumenCryptoCore'
  s.source_files = '*.swift'
end
