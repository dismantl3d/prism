/**
 * Packaging for Prism (electron-builder). Signing, notarization and the update feed switch on
 * only when their settings are in the environment, so a plain `npm run dist` still builds an
 * unsigned installer for testing. Release builds run in .github/workflows/release.yml.
 *
 * Environment (all optional for local builds):
 *   PRISM_UPDATE_URL            https folder the installers and latest*.yml are uploaded to
 *   AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET   Azure Trusted Signing service principal
 *   AZURE_SIGN_ENDPOINT, AZURE_SIGN_ACCOUNT, AZURE_SIGN_PROFILE, AZURE_SIGN_PUBLISHER
 *   CSC_LINK, CSC_KEY_PASSWORD  macOS Developer ID Application certificate (.p12)
 *   APPLE_API_KEY, APPLE_API_KEY_ID, APPLE_API_ISSUER        notarization (App Store Connect API key)
 */
const env = process.env

const azure =
  env.AZURE_SIGN_ENDPOINT && env.AZURE_SIGN_ACCOUNT && env.AZURE_SIGN_PROFILE && env.AZURE_SIGN_PUBLISHER
    ? {
        endpoint: env.AZURE_SIGN_ENDPOINT,
        codeSigningAccountName: env.AZURE_SIGN_ACCOUNT,
        certificateProfileName: env.AZURE_SIGN_PROFILE,
        publisherName: env.AZURE_SIGN_PUBLISHER
      }
    : undefined

const notarize = Boolean((env.APPLE_API_KEY && env.APPLE_API_KEY_ID && env.APPLE_API_ISSUER) || (env.APPLE_ID && env.APPLE_APP_SPECIFIC_PASSWORD && env.APPLE_TEAM_ID))

/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: 'dev.prism.browser',
  productName: 'Prism',
  copyright: `Copyright © ${new Date().getFullYear()} Prism`,
  artifactName: '${productName}-${version}-${os}-${arch}.${ext}',
  directories: { buildResources: 'build', output: 'dist' },
  files: ['out/**', 'package.json'],
  extraResources: [{ from: 'resources/defaults', to: 'defaults' }],
  asarUnpack: [
    // The Agent SDK runs a bundled Claude Code binary, which can't execute from inside app.asar.
    'node_modules/@anthropic-ai/claude-agent-sdk-*/**',
    // Runnit's terminal (ConPTY / forkpty) is a native module.
    'node_modules/@lydell/**'
  ],

  // Electron fuses: switches compiled into the executable that can't be turned back on at runtime.
  electronFuses: {
    // Runnit runs scripts with Prism's own Node (ELECTRON_RUN_AS_NODE), so this stays on.
    runAsNode: true,
    enableCookieEncryption: true,
    // No NODE_OPTIONS or --inspect: nobody can attach a debugger or inject code at launch.
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    // The app must come from the signed app.asar, unchanged.
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true
  },

  publish: env.PRISM_UPDATE_URL ? [{ provider: 'generic', url: env.PRISM_UPDATE_URL }] : null,

  win: {
    target: [{ target: 'nsis', arch: ['x64'] }],
    icon: 'build/icon.ico',
    ...(azure ? { azureSignOptions: azure } : {})
  },
  nsis: {
    oneClick: false,
    allowToChangeInstallationDirectory: true,
    // Updates install over the same folder; keep settings and data when uninstalling.
    deleteAppDataOnUninstall: false
  },

  // Apple Silicon only: each Mac architecture needs its own Claude Code binary from npm.
  mac: {
    target: [
      { target: 'dmg', arch: ['arm64'] },
      // Auto-update on macOS downloads the zip.
      { target: 'zip', arch: ['arm64'] }
    ],
    icon: 'build/icon.png',
    category: 'public.app-category.productivity',
    hardenedRuntime: true,
    entitlements: 'build/entitlements.mac.plist',
    entitlementsInherit: 'build/entitlements.mac.plist',
    notarize,
    extendInfo: {
      NSCameraUsageDescription: 'Websites you allow can use your camera.',
      NSMicrophoneUsageDescription: 'Websites you allow can use your microphone, and Prism can listen when you dictate.'
    }
  }
}
