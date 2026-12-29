Pod::Spec.new do |s|
  s.name           = 'LumenNotices'
  s.version        = '0.1.0'
  s.summary        = 'Avisos de LUMEN con la app cerrada, recogidos por el propio iPhone'
  s.description    = 'Pregunta al servidor en segundo plano y enseña un aviso local (NUC-16, D-293).'
  s.license        = 'UNLICENSED'
  s.author         = 'LUMEN'
  s.homepage       = 'https://github.com/pdiazmas/lumen'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/pdiazmas/lumen.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift'
end
