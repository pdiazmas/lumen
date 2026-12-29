import type { ExpoConfig } from 'expo/config';
import {
  withDangerousMod,
  withPodfile,
  withXcodeProject,
  type ConfigPlugin,
} from 'expo/config-plugins';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const NAME = 'Avisos';
/** Los mismos que los módulos `lumen-crypto` y `lumen-notices`. */
const IOS_VERSION = '16.4';
const SWIFT_VERSION = '5.9';
const SOURCES = [
  'modules/lumen-notices/extension/NotificationService.swift',
  'modules/lumen-notices/ios/NoticeVault.swift',
];
const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

const plist = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${body}
</dict>
</plist>
`;

const infoPlist = (group: string) =>
  plist(`  <key>CFBundleDisplayName</key><string>LUMEN</string>
  <key>CFBundleExecutable</key><string>$(EXECUTABLE_NAME)</string>
  <key>CFBundleIdentifier</key><string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleName</key><string>$(PRODUCT_NAME)</string>
  <key>CFBundlePackageType</key><string>XPC!</string>
  <key>CFBundleShortVersionString</key><string>$(MARKETING_VERSION)</string>
  <key>CFBundleVersion</key><string>$(CURRENT_PROJECT_VERSION)</string>
  <key>LumenAppGroup</key><string>${group}</string>
  <key>NSExtension</key>
  <dict>
    <key>NSExtensionPointIdentifier</key><string>com.apple.usernotifications.service</string>
    <key>NSExtensionPrincipalClass</key><string>$(PRODUCT_MODULE_NAME).NotificationService</string>
  </dict>`);

const entitlements = (group: string) =>
  plist(`  <key>com.apple.security.application-groups</key>
  <array><string>${group}</string></array>`);

const withFiles: ConfigPlugin<string> = (config, group) =>
  withDangerousMod(config, [
    'ios',
    (edited) => {
      const { platformProjectRoot, projectRoot } = edited.modRequest;
      const folder = join(platformProjectRoot, NAME);
      mkdirSync(folder, { recursive: true });
      for (const source of SOURCES)
        copyFileSync(join(projectRoot, source), join(folder, fileName(source)));
      writeFileSync(join(folder, 'Info.plist'), infoPlist(group));
      writeFileSync(join(folder, `${NAME}.entitlements`), entitlements(group));
      return edited;
    },
  ]);

const withTarget: ConfigPlugin<{ team: string; bundleId: string }> = (config, { team, bundleId }) =>
  withXcodeProject(config, (edited) => {
    const project = edited.modResults;
    // `prebuild` sin `--clean` pasa por aquí otra vez.
    if (project.pbxTargetByName(NAME)) return edited;
    const { objects } = project.hash.project;
    // `xcode` solo enlaza la app con la extensión si estas secciones ya existen.
    objects.PBXTargetDependency ??= {};
    objects.PBXContainerItemProxy ??= {};
    const target = project.addTarget(NAME, 'app_extension', NAME, bundleId);
    const files = SOURCES.map(fileName);
    const group = project.addPbxGroup([...files, 'Info.plist', `${NAME}.entitlements`], NAME, NAME);
    project.addToPbxGroup(group.uuid, project.getFirstProject().firstProject.mainGroup);
    project.addBuildPhase(files, 'PBXSourcesBuildPhase', 'Sources', target.uuid);
    project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid);
    const { buildConfigurationList } = target.pbxNativeTarget;
    const { buildConfigurations } = objects.XCConfigurationList[buildConfigurationList];
    for (const { value } of buildConfigurations)
      Object.assign(objects.XCBuildConfiguration[value].buildSettings, {
        APPLICATION_EXTENSION_API_ONLY: 'YES',
        CODE_SIGN_ENTITLEMENTS: `${NAME}/${NAME}.entitlements`,
        CODE_SIGN_STYLE: 'Automatic',
        CURRENT_PROJECT_VERSION: `"${edited.ios?.buildNumber ?? '1'}"`,
        DEVELOPMENT_TEAM: team,
        GENERATE_INFOPLIST_FILE: 'NO',
        INFOPLIST_FILE: `${NAME}/Info.plist`,
        IPHONEOS_DEPLOYMENT_TARGET: IOS_VERSION,
        MARKETING_VERSION: `"${edited.version ?? '1.0'}"`,
        PRODUCT_BUNDLE_IDENTIFIER: `"${bundleId}"`,
        SWIFT_VERSION,
        TARGETED_DEVICE_FAMILY: '1',
      });
    return edited;
  });

/** Solo el núcleo de cifrado: ni React Native ni Expo caben en la memoria de una extensión. */
const withCore: ConfigPlugin = (config) =>
  withPodfile(config, (edited) => {
    const block = `
target '${NAME}' do
  platform :ios, '${IOS_VERSION}'
  pod 'LumenCrypto/Core', :path => '../modules/lumen-crypto/ios'
end
`;
    if (!edited.modResults.contents.includes(block)) edited.modResults.contents += block;
    return edited;
  });

/**
 * Avisos que mandan quién escribe y qué (D-295): el permiso para recibirlos de Apple y la extensión que
 * los descifra. Pide la cuenta de desarrollador de Apple; con la firma gratuita no se podría instalar.
 */
export function withNoticeExtension(config: ExpoConfig, team: string): ExpoConfig {
  const app = config.ios?.bundleIdentifier;
  if (!app) throw new Error('Falta ios.bundleIdentifier');
  const group = `group.${app}`;
  const ios = {
    ...config.ios,
    appleTeamId: team,
    entitlements: {
      ...config.ios?.entitlements,
      // Xcode lo cambia a `production` al firmar para TestFlight o la tienda.
      'aps-environment': 'development',
      'com.apple.security.application-groups': [group],
    },
    infoPlist: { ...config.ios?.infoPlist, LumenAppGroup: group },
  };
  const bundleId = `${app}.${NAME.toLowerCase()}`;
  return withCore(withTarget(withFiles({ ...config, ios }, group), { team, bundleId }));
}
