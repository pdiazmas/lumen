require 'digest'
require 'fileutils'

# libsignal oficial se distribuye en dos piezas de la misma versión: el código Swift (paquete
# LibSignalClient) y la biblioteca Rust precompilada (LibSignalFfi.xcframework).
LIBSIGNAL_VERSION = '0.110.0'
LIBSIGNAL_FFI_SHA256 = '95ffe7dade92a6859e82f242765b682f388f40a37785d009bf98f31600ba66c8'
LIBSIGNAL_FFI_URL = "https://build-artifacts.signal.org/libraries/libsignal-client-ios-build-v#{LIBSIGNAL_VERSION}.xcframework.zip"

# CocoaPods evalúa el podspec dentro del módulo Pod: un `def` de nivel superior no se ve desde ahí,
# así que la descarga es un lambda.
fetch_libsignal_ffi = lambda do |dir|
  framework = File.join(dir, 'LibSignalFfi.xcframework')
  return if File.directory?(framework)

  zip = File.join(dir, 'LibSignalFfi.zip')
  begin
    system('curl', '-fsSL', '-o', zip, LIBSIGNAL_FFI_URL, exception: true)
    actual = Digest::SHA256.file(zip).hexdigest
    raise "LibSignalFfi: suma de comprobación inesperada (#{actual})" unless actual == LIBSIGNAL_FFI_SHA256

    system('unzip', '-q', '-o', zip, '-d', dir, exception: true)
  ensure
    FileUtils.rm_f(zip)
  end
end

fetch_libsignal_ffi.call(__dir__)

Pod::Spec.new do |s|
  s.name           = 'LumenSignal'
  s.version        = '0.1.0'
  s.summary        = 'Protocolo Signal de LUMEN sobre libsignal oficial'
  s.description    = 'Módulo nativo con la interfaz SignalEngine de @lumen/crypto/engine.'
  s.license        = 'AGPL-3.0-only'
  s.author         = 'LUMEN'
  s.homepage       = 'https://github.com/pdiazmas/lumen'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/pdiazmas/lumen.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  spm_dependency(s,
    url: 'https://github.com/signalapp/libsignal',
    requirement: { kind: 'exactVersion', version: LIBSIGNAL_VERSION },
    products: ['LibSignalClient'])
  s.vendored_frameworks = 'LibSignalFfi.xcframework'
  s.source_files = '*.swift'
end
